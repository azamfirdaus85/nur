// Menyalin berkas web ke android-app/www, lalu (jika proyek Android sudah ada)
// menyalin suara adzan ke res/raw dan melengkapi izin di AndroidManifest.xml.
const fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, process.argv[2] || '..');
const www = path.join(__dirname, 'www');

fs.rmSync(www, { recursive: true, force: true });
fs.mkdirSync(www, { recursive: true });
for (const f of ['index.html', 'manifest.webmanifest', 'css', 'js', 'icons', 'audio']) {
  const s = path.join(root, f);
  if (fs.existsSync(s)) fs.cpSync(s, path.join(www, f), { recursive: true });
  else console.warn('Tidak ditemukan (dilewati):', s);
}
console.log('Berkas web disalin ke', www);

const androidDir = path.join(__dirname, 'android');
if (fs.existsSync(androidDir)) {
  const raw = path.join(androidDir, 'app', 'src', 'main', 'res', 'raw');
  fs.mkdirSync(raw, { recursive: true });
  const map = { 'adzan.mp3': 'adzan.mp3', 'adzan-subuh.mp3': 'adzan_subuh.mp3' };
  for (const [from, to] of Object.entries(map)) {
    const s = path.join(root, 'audio', from);
    if (fs.existsSync(s)) fs.copyFileSync(s, path.join(raw, to));
    else console.warn('File adzan tidak ditemukan:', s);
  }
  const mf = path.join(androidDir, 'app', 'src', 'main', 'AndroidManifest.xml');
  if (fs.existsSync(mf)) {
    let x = fs.readFileSync(mf, 'utf8');
    for (const p of ['POST_NOTIFICATIONS', 'SCHEDULE_EXACT_ALARM', 'RECEIVE_BOOT_COMPLETED', 'VIBRATE', 'WAKE_LOCK']) {
      if (!x.includes('android.permission.' + p))
        x = x.replace('</manifest>', `    <uses-permission android:name="android.permission.${p}" />\n</manifest>`);
    }
    fs.writeFileSync(mf, x);
  }
  console.log('Suara adzan dan izin Android sudah disiapkan.');
}