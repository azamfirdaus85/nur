const VER='nurharian-v15';
const AUDIO='nurharian-audio'; // unduhan adzan dari aplikasi; tidak ikut terhapus saat versi naik
const SHELL=['./','index.html','css/style.css','js/app.js','manifest.webmanifest','icons/icon-192.png','icons/icon-512.png'];
const OPTIONAL=['icons/badge-96.png','icons/notif-banner.png','icons/notif-fajr.jpg','icons/notif-dhuhr.jpg','icons/notif-asr.jpg','icons/notif-maghrib.jpg','icons/notif-isha.jpg'];

self.addEventListener('install',e=>{
  e.waitUntil((async()=>{
    const c=await caches.open(VER);
    await c.addAll(SHELL);
    await Promise.all(OPTIONAL.map(u=>c.add(u).catch(()=>{})));
    self.skipWaiting();
  })());
});

self.addEventListener('activate',e=>{
  e.waitUntil((async()=>{
    const ks=await caches.keys();
    await Promise.all(ks.filter(k=>k!==VER&&k!==AUDIO).map(k=>caches.delete(k)));
    await self.clients.claim();
  })());
});

// Safari/iPhone meminta audio per potongan (Range); jawab dengan 206 dari berkas yang sudah di-cache
async function rangeResponse(req,res){
  const range=req.headers.get('range');
  const m=range&&/bytes=(\d*)-(\d*)/.exec(range);
  if(!m)return res;
  const buf=await res.arrayBuffer(),size=buf.byteLength;
  let s=m[1]===''?size-(+m[2]):+m[1];
  let en=(m[1]!==''&&m[2]!=='')?+m[2]:size-1;
  s=Math.max(0,Math.min(s,size-1));en=Math.max(s,Math.min(en,size-1));
  return new Response(buf.slice(s,en+1),{status:206,statusText:'Partial Content',headers:{
    'Content-Type':res.headers.get('Content-Type')||'audio/mpeg',
    'Content-Range':`bytes ${s}-${en}/${size}`,
    'Content-Length':String(en-s+1),
    'Accept-Ranges':'bytes'
  }});
}

self.addEventListener('fetch',e=>{
  const req=e.request;
  if(req.method!=='GET')return;
  const url=new URL(req.url);
  if(url.origin!==location.origin)return; // API (aladhan, equran) ditangani aplikasi + localStorage/IndexedDB
  if(url.pathname.includes('/api/'))return; // endpoint server (push) jangan di-cache
  if(url.searchParams.has('dl'))return; // unduhan adzan dari aplikasi: langsung ke jaringan
  // audio: cache-first (dengan dukungan Range sederhana: simpan respons penuh)
  e.respondWith((async()=>{
    if(url.pathname.includes('/audio/')){ // adzan yang sudah diunduh: langsung dari cache, tanpa cek jaringan
      const ah=await caches.match(req,{ignoreSearch:true});
      if(ah)return req.headers.has('range')?rangeResponse(req,ah):ah;
    }
    const c=await caches.open(VER);
    const hit=await c.match(req,{ignoreSearch:true});
    const net=fetch(req).then(r=>{if(r&&r.ok&&r.status===200)c.put(req,r.clone());return r}).catch(()=>null);
    if(hit){e.waitUntil(net);return req.headers.has('range')?rangeResponse(req,hit):hit}
    const r=await net;
    if(r)return r;
    if(req.mode==='navigate')return (await c.match('index.html'))||Response.error();
    return Response.error();
  })());
});

/* Web Push dari server */
self.addEventListener('push',e=>{
  let d={};
  try{d=e.data?e.data.json():{}}catch(_){}
  e.waitUntil((async()=>{
    await self.registration.showNotification(d.title||'Nur Harian',{
      body:d.body||'',
      icon:'icons/icon-192.png',
      badge:'icons/badge-96.png',
      image:d.image||undefined,
      actions:Array.isArray(d.actions)?d.actions:[],
      lang:'id',
      tag:d.tag||'sholat',
      renotify:true,
      requireInteraction:!!d.sticky,
      timestamp:d.t||Date.now(),
      vibrate:[200,100,200],
      data:{adzan:!!d.adzan,t:d.t||Date.now(),k:d.k||''}
    });
    // jika aplikasi masih terbuka (walau di latar belakang/diminimalkan), langsung putar adzan bersamaan dengan notifikasi
    if(d.adzan){
      const all=await clients.matchAll({type:'window',includeUncontrolled:true});
      all.forEach(c=>c.postMessage({type:'play-adzan',t:d.t||Date.now(),k:d.k||''}));
    }
  })());
});

self.addEventListener('notificationclick',e=>{
  e.notification.close();
  const data=e.notification.data||{};
  e.waitUntil((async()=>{
    const all=await clients.matchAll({type:'window',includeUncontrolled:true});
    if(all.length){
      const c=all[0];
      try{await c.focus()}catch(_){}
      if(data.adzan)c.postMessage({type:'play-adzan',t:data.t,k:data.k});
      return;
    }
    return clients.openWindow(data.adzan?`./?adzan=1&t=${data.t}&k=${encodeURIComponent(data.k||'')}`:'./');
  })());
});