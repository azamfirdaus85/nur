const crypto = require('crypto');
const { getDb, init, setupVapid, webpush } = require('./_lib');

const PR = ['Subuh', 'Dzuhur', 'Ashar', 'Maghrib', 'Isya'];
const PK = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];
const ICO = ['🌅', '☀️', '🌤️', '🌇', '🌙'];
const ARB = ['ٱلصَّلَاةُ خَيْرٌ مِّنَ ٱلنَّوْمِ', 'حَيَّ عَلَى ٱلصَّلَاةِ', 'حَيَّ عَلَى ٱلصَّلَاةِ', 'حَيَّ عَلَى ٱلصَّلَاةِ', 'حَيَّ عَلَى ٱلصَّلَاةِ'];
const REM = [
  // Subuh
  ['Dua rakaat sebelum Subuh lebih baik daripada dunia dan seisinya. (HR. Muslim) 🌿',
   'Siapa yang sholat Subuh berjamaah, seakan-akan ia sholat semalam suntuk. (HR. Muslim) ✨',
   'Sesungguhnya sholat Subuh itu disaksikan oleh para malaikat. (QS. Al-Isra: 78) 🕊️'],
  // Dzuhur
  ['Sempatkan sejenak rehat dari kesibukan, tunaikan sholat tepat waktu. ☀️',
   'Dengan mengingat Allah, hati menjadi tenteram. (QS. Ar-Ra\'d: 28) 💚',
   'Sibuk boleh, tapi sholat jangan ditunda. Yuk, ambil wudhu dulu. 🤍'],
  // Ashar
  ['Jagalah sholat-sholatmu, terutama sholat wustha. (QS. Al-Baqarah: 238) 🌤️',
   'Siapa yang menjaga dua sholat di waktu dingin (Subuh dan Ashar), ia masuk surga. (HR. Bukhari & Muslim) 🌿',
   'Sore hari, saat yang pas untuk menenangkan hati sejenak. 🤲'],
  // Maghrib
  ['Amalan yang paling dicintai Allah adalah sholat tepat pada waktunya. (HR. Bukhari & Muslim) 🌇',
   'Sesungguhnya sholat mencegah dari perbuatan keji dan mungkar. (QS. Al-Ankabut: 45) 💫',
   'Senja tiba, saatnya bersyukur atas hari ini dan bersujud kepada-Nya. 🤲'],
  // Isya
  ['Siapa yang sholat Isya berjamaah, seakan-akan ia sholat setengah malam. (HR. Muslim) 🌙',
   'Sholat itu kewajiban yang ditentukan waktunya bagi orang-orang beriman. (QS. An-Nisa: 103) ⭐',
   'Tutup hari dengan sujud, lalu istirahat dengan hati yang tenang. 🌙✨']
];
const JUMAT = [
  'Sebaik-baik hari yang matahari terbit padanya adalah hari Jumat. (HR. Muslim) 🕌',
  'Sholat lima waktu, Jumat ke Jumat, dan Ramadhan ke Ramadhan menghapus dosa di antaranya selama dosa besar dijauhi. (HR. Muslim) 💚'
];
const pickMsg = (arr, day) => arr[Math.abs(day || 0) % arr.length];
function nowMsg(i, friday, name, hm, day) {
  const jumat = friday && i === 1;
  const at = hm ? ' · ' + hm : '';
  return {
    title: jumat ? '🕌 Waktunya Sholat Jumat' + at : ICO[i] + ' Waktunya Sholat ' + PR[i] + at,
    body: (jumat ? 'جُمُعَةٌ مُبَارَكَةٌ' : ARB[i]) + '\n' + pickMsg(jumat ? JUMAT : REM[i], day) + (name ? `\n📍 ${name}` : '')
  };
}
function preMsg(i, pre, hm, name) {
  return {
    title: `⏳ ${pre % 60 === 0 ? (pre / 60) + ' jam' : pre + ' menit'} lagi ${PR[i]}`,
    body: 'Ambil wudhu dan siapkan diri 🤲' + (hm ? `\n🕌 Masuk pukul ${hm}` + (name ? ` · 📍 ${name}` : '') : '')
  };
}
const WINDOW = 8; // menit toleransi keterlambatan pemanggil cron

/* tanggal & menit-dalam-hari di zona waktu tertentu */
function localParts(tz, d) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  const p = Object.fromEntries(f.formatToParts(d).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, min: (+p.hour % 24) * 60 + +p.minute };
}

async function getTimes(db, lat, lon, date) {
  const k = `${lat}|${lon}|${date}`;
  const c = await db.execute({ sql: 'SELECT v FROM tcache WHERE k=?', args: [k] });
  if (c.rows.length) return JSON.parse(c.rows[0].v);
  const [y, m, d] = date.split('-');
  const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(`https://api.aladhan.com/v1/timings/${d}-${m}-${y}?latitude=${lat}&longitude=${lon}&method=20`, { signal: ctl.signal });
    const j = await r.json();
    if (!j || j.code !== 200) throw new Error('aladhan');
    const t = {};
    PK.forEach(x => { t[x] = j.data.timings[x].slice(0, 5); });
    await db.execute({ sql: 'INSERT OR REPLACE INTO tcache(k,d,v) VALUES(?,?,?)', args: [k, date, JSON.stringify(t)] });
    return t;
  } finally { clearTimeout(to); }
}

/* contoh notifikasi untuk tes: isi & tampilannya sama dengan notifikasi sholat sungguhan */
function sampleSholat(r, i, kind) {
  let hm = '';
  try {
    const lp = localParts(r.tz, new Date());
    hm = String(Math.floor(lp.min / 60)).padStart(2, '0') + ':' + String(lp.min % 60).padStart(2, '0');
  } catch (e) {}
  if (kind === 'pre') {
    const p = preMsg(i, r.pre || 10, hm, r.name);
    return { title: p.title, body: p.body, tag: `tes-${PK[i]}-pre`, adzan: false, t: Date.now() };
  }
  const m = nowMsg(i, false, r.name, hm, new Date().getUTCDate());
  return {
    title: m.title, body: m.body, tag: `tes-${PK[i]}-now`, sticky: true,
    image: `icons/notif-${PK[i].toLowerCase()}.jpg`,
    actions: r.adzan ? [{ action: 'adzan', title: '🔊 Putar adzan' }] : [],
    adzan: !!r.adzan, k: PK[i], t: Date.now()
  };
}

module.exports = async (req, res) => {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.authorization || '';
  const qkey = (req.query && req.query.key) || '';
  if (!secret || (auth !== `Bearer ${secret}` && qkey !== secret)) return res.status(401).json({ error: 'unauthorized' });

  try {
    await init();
    setupVapid();
    const db = getDb();
    const now = new Date();

    // bersih-bersih data lama
    const cutoff = new Date(now.getTime() - 3 * 864e5);
    await db.execute({ sql: 'DELETE FROM sent WHERE ts<?', args: [cutoff.getTime()] });
    await db.execute({ sql: 'DELETE FROM tcache WHERE d<?', args: [cutoff.toISOString().slice(0, 10)] });

    const { rows } = await db.execute('SELECT endpoint,sub,lat,lon,tz,pre,adzan,name,updated FROM subs');

    // tes cepat:
    //   /api/cron?key=SANDI&test=1                  -> notifikasi tes umum
    //   /api/cron?key=SANDI&test=1&p=Asr            -> tampilan notifikasi sholat Ashar yang sungguhan
    //   /api/cron?key=SANDI&test=1&p=Asr&kind=pre   -> tampilan pengingat sebelum sholat
    //   tambahkan &recent=10 agar hanya terkirim ke perangkat yang aplikasinya dibuka dalam 10 menit terakhir
    // (p = Subuh | Dzuhur | Ashar | Maghrib | Isya, atau Fajr | Dhuhr | Asr | Maghrib | Isha)
    if (req.query && req.query.test === '1') {
      const q = req.query, want = String(q.p || '').toLowerCase();
      let idx = want ? PK.findIndex(x => x.toLowerCase() === want) : -1;
      if (idx < 0 && want) idx = PR.findIndex(x => x.toLowerCase() === want);
      const kind = q.kind === 'pre' ? 'pre' : 'now';
      const mins = Math.max(0, +q.recent || 0);
      const target = mins ? rows.filter(r => Date.now() - Number(r.updated) < mins * 60000) : rows;
      const t = { subs: rows.length, target: target.length, sent: 0, gone: 0, err: 0, prayer: idx >= 0 ? PR[idx] : null };
      for (const r of target) {
        try {
          const payload = idx >= 0
            ? sampleSholat(r, idx, kind)
            : { title: '🕌 Tes notifikasi · Nur Harian', body: 'Notifikasi sudah aktif di perangkat ini. Beginilah tampilan notifikasi sholat Anda.\n📍 Contoh', tag: 'tes', sticky: true, image: 'icons/notif-maghrib.jpg', actions: [{ action: 'adzan', title: '🔊 Putar adzan' }], adzan: true, k: 'Maghrib', t: Date.now() };
          await webpush.sendNotification(JSON.parse(r.sub), JSON.stringify(payload), { TTL: 300, urgency: 'high' });
          t.sent++;
        } catch (e) {
          if (e.statusCode === 404 || e.statusCode === 410) { await db.execute({ sql: 'DELETE FROM subs WHERE endpoint=?', args: [r.endpoint] }); t.gone++; }
          else t.err++;
        }
      }
      return res.status(200).json({ test: true, ...t });
    }

    const cache = new Map(), jobs = [];

    for (const r of rows) {
      let lp;
      try { lp = localParts(r.tz, now); } catch (e) { continue; }
      const tk = `${r.lat}|${r.lon}|${lp.date}`;
      if (!cache.has(tk)) cache.set(tk, getTimes(db, r.lat, r.lon, lp.date).catch(() => null));
      const T = await cache.get(tk);
      if (!T) continue;
      for (let i = 0; i < 5; i++) {
        const [h, m] = T[PK[i]].split(':').map(Number);
        const tm = h * 60 + m;
        const kinds = [['now', tm]];
        if (r.pre > 0) kinds.push(['pre', tm - r.pre]);
        for (const [kind, target] of kinds) {
          const diff = lp.min - target;
          if (diff >= 0 && diff <= WINDOW) jobs.push({ r, i, kind, date: lp.date, hm: T[PK[i]] });
        }
      }
    }

    const stat = { subs: rows.length, due: jobs.length, sent: 0, dup: 0, gone: 0, err: 0 };

    async function run(j) {
      const { r, i, kind, date, hm } = j;
      const key = crypto.createHash('sha1').update(r.endpoint).digest('hex') + `|${date}|${PK[i]}|${kind}`;
      const ins = await db.execute({ sql: 'INSERT OR IGNORE INTO sent(k,ts) VALUES(?,?)', args: [key, Date.now()] });
      if (!ins.rowsAffected) return 'dup';
      const friday = new Date(date + 'T00:00:00Z').getUTCDay() === 5;
      const m = nowMsg(i, friday, r.name, hm, Number(date.slice(8, 10)));
      const p = preMsg(i, r.pre, hm, r.name);
      const payload = kind === 'now'
        ? { title: m.title, body: m.body, tag: `sholat-${date}-${PK[i]}-now`, sticky: true, image: `icons/notif-${PK[i].toLowerCase()}.jpg`, actions: r.adzan ? [{ action: 'adzan', title: '🔊 Putar adzan' }] : [], adzan: !!r.adzan, k: PK[i], t: Date.now() }
        : { title: p.title, body: p.body, tag: `sholat-${date}-${PK[i]}-pre`, adzan: false, t: Date.now() };
      try {
        await webpush.sendNotification(JSON.parse(r.sub), JSON.stringify(payload), { TTL: 900, urgency: 'high' });
        return 'sent';
      } catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) {
          await db.execute({ sql: 'DELETE FROM subs WHERE endpoint=?', args: [r.endpoint] });
          return 'gone';
        }
        await db.execute({ sql: 'DELETE FROM sent WHERE k=?', args: [key] }); // boleh dicoba lagi di panggilan berikutnya
        return 'err';
      }
    }

    for (let n = 0; n < jobs.length; n += 20) {
      const out = await Promise.allSettled(jobs.slice(n, n + 20).map(run));
      out.forEach(o => { stat[o.status === 'fulfilled' ? o.value : 'err']++; });
    }
    res.status(200).json(stat);
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) });
  }
};