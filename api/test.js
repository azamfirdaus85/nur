const crypto = require('crypto');
const { getDb, init, setupVapid, webpush } = require('./_lib');

/* Tes notifikasi dari dalam aplikasi: hanya untuk perangkat si pemanggil (dicari dari alamat langganannya),
   tanpa sandi, dan dibatasi 1 kali per 20 detik per perangkat. */
module.exports = async (req, res) => {
  try {
    if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
    const b = req.body && typeof req.body === 'object' ? req.body : {};
    const ep = b.endpoint;
    if (typeof ep !== 'string' || !/^https:\/\//.test(ep) || ep.length > 1000) return res.status(400).json({ error: 'endpoint tidak valid' });

    await init();
    const db = getDb();
    const { rows } = await db.execute({ sql: 'SELECT sub,name FROM subs WHERE endpoint=?', args: [ep] });
    if (b.mode === 'status') return res.status(200).json({ registered: rows.length > 0 });
    if (!rows.length) return res.status(404).json({ error: 'belum terdaftar' });

    const key = 'tes|' + crypto.createHash('sha1').update(ep).digest('hex');
    const last = await db.execute({ sql: 'SELECT ts FROM sent WHERE k=?', args: [key] });
    if (last.rows.length && Date.now() - Number(last.rows[0].ts) < 20000) return res.status(429).json({ error: 'terlalu cepat' });
    await db.execute({ sql: 'INSERT OR REPLACE INTO sent(k,ts) VALUES(?,?)', args: [key, Date.now()] });

    setupVapid();
    const name = rows[0].name;
    const payload = {
      title: '🔔 Tes notifikasi · Nur Harian',
      body: 'Berhasil! Notifikasi sudah aktif di perangkat ini. 🤍' + (name ? `\n📍 ${name}` : ''),
      tag: 'tes-sendiri', image: 'icons/notif-maghrib.jpg', adzan: false, t: Date.now()
    };
    try {
      await webpush.sendNotification(JSON.parse(rows[0].sub), JSON.stringify(payload), { TTL: 120, urgency: 'high' });
      return res.status(200).json({ ok: true });
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) {
        await db.execute({ sql: 'DELETE FROM subs WHERE endpoint=?', args: [ep] });
        return res.status(410).json({ error: 'kedaluwarsa' });
      }
      return res.status(502).json({ error: 'gagal mengirim' });
    }
  } catch (e) {
    res.status(500).json({ error: 'server' });
  }
};