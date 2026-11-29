// Rise service worker: keeps a full copy of the app on the phone so it opens and works with no internet,
// and shows push notifications
const CACHE = 'rise-v25';      // the app itself (changes with every version)
const EXT = 'rise-ext';        // Supabase library + fonts (kept across versions)
const KEEP = [CACHE, EXT, 'rise-shots', 'rise-audio'];
const SHELL = ['./', 'index.html', 'app.css', 'app.js', 'praycalc.js', 'morphdom.js', 'azkar-data.js', 'audio.js', 'manifest.webmanifest'];
// every picture the app uses, including all du'a pages, so the Azkar section is complete offline
const ASSETS = [
  'assets/cd-blue.webp', 'assets/cd-green.webp', 'assets/cd-sand.webp', 'assets/header-day.webp', 'assets/header-night.webp',
  'assets/prayer-day.webp', 'assets/prayer-night.webp', 'assets/prayer-screen.webp', 'assets/score.webp', 'assets/icon-180.png',
  'assets/icon-192.png', 'assets/dragon-icon.png', 'assets/duas/azkar-sheet.webp', 'assets/duas/d001.webp', 'assets/duas/d002.webp',
  'assets/duas/d003.webp', 'assets/duas/d004.webp', 'assets/duas/d005.webp', 'assets/duas/d006.webp', 'assets/duas/d007.webp',
  'assets/duas/d008.webp', 'assets/duas/d009.webp', 'assets/duas/d010.webp', 'assets/duas/d011.webp', 'assets/duas/d012.webp',
  'assets/duas/d013.webp', 'assets/duas/d014.webp', 'assets/duas/d015.webp', 'assets/duas/d016.webp', 'assets/duas/d017.webp',
  'assets/duas/d018.webp', 'assets/duas/d019.webp', 'assets/duas/d020.webp', 'assets/duas/d021.webp', 'assets/duas/d022.webp',
  'assets/duas/d023.webp', 'assets/duas/d024.webp', 'assets/duas/d025.webp', 'assets/duas/d026.webp', 'assets/duas/d027.webp',
  'assets/duas/d028.webp', 'assets/duas/d029.webp', 'assets/duas/d030.webp', 'assets/duas/d031.webp', 'assets/duas/d032.webp',
  'assets/duas/d033.webp', 'assets/duas/d034.webp', 'assets/duas/d035.webp', 'assets/duas/d036.webp', 'assets/duas/d037.webp',
  'assets/duas/d038.webp', 'assets/duas/d039.webp', 'assets/duas/d040.webp', 'assets/duas/d041.webp', 'assets/duas/d042.webp',
  'assets/duas/d043.webp', 'assets/duas/d044.webp', 'assets/duas/d045.webp', 'assets/duas/d046.webp', 'assets/duas/d047.webp',
  'assets/duas/d048.webp', 'assets/duas/d049.webp', 'assets/duas/d050.webp', 'assets/duas/d051.webp', 'assets/duas/d052.webp',
  'assets/duas/d053.webp', 'assets/duas/d054.webp', 'assets/duas/d055.webp', 'assets/duas/d056.webp', 'assets/duas/d057.webp',
  'assets/duas/d058.webp', 'assets/duas/d059.webp', 'assets/duas/d060.webp', 'assets/duas/d061.webp', 'assets/duas/d062.webp',
  'assets/duas/d063.webp', 'assets/duas/d064.webp', 'assets/duas/d065.webp', 'assets/duas/d066.webp', 'assets/duas/d067.webp',
  'assets/duas/d068.webp', 'assets/duas/d069.webp', 'assets/duas/d070.webp'
];
const SB_MOD = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
const FONTS = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Lora:wght@500&family=Amiri:wght@400;700&display=swap';

// Save the Supabase library (and every file it pulls in) and the fonts, so sign-in and Arabic text work offline
let extRun = null;
function cacheExt() {
  if (extRun) return extRun;
  extRun = (async () => {
    const c = await caches.open(EXT), seen = new Set();
    async function grab(u, kind) {
      if (seen.has(u) || seen.size > 80) return; seen.add(u);
      try {
        let r = await c.match(u, { ignoreVary: true });
        if (!r) { r = await fetch(u, { mode: 'cors', credentials: 'omit' }); if (!r.ok) return; await c.put(u, r.clone()); }
        if (kind === 'bin') return;
        const txt = await r.text(), subs = [];
        if (kind === 'js') for (const m of txt.matchAll(/["'](\/npm\/[^"'\s]+)["']/g)) subs.push(grab(new URL(m[1], u).href, 'js'));
        else for (const m of txt.matchAll(/url\((https:\/\/fonts\.gstatic\.com\/[^)'"]+)\)/g)) subs.push(grab(m[1], 'bin'));
        await Promise.all(subs);
      } catch { }
    }
    await Promise.all([grab(SB_MOD, 'js'), grab(FONTS, 'css')]);
  })().finally(() => { extRun = null; });
  return extRun;
}

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })));
    await Promise.allSettled(ASSETS.map(u => c.match(u).then(hit => hit || caches.match(u).then(old => old ? c.put(u, old) : c.add(u)))));
    await cacheExt();
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('rise-') && !KEEP.includes(k)).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('message', e => { if (e.data === 'cache-ext') e.waitUntil(cacheExt()); });

// Try the internet first (so updates arrive), but if there is no answer within 4 seconds use the saved copy
function netFirst(req) {
  const key = new URL(req.url); key.search = '';
  const fromCache = () => caches.match(key.href).then(r => r || caches.match(req, { ignoreSearch: true }));
  return new Promise(resolve => {
    let done = false;
    const finish = r => { if (!done && r) { done = true; resolve(r); } };
    const t = setTimeout(() => fromCache().then(finish), 4000);
    fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(key.href, copy)); }
      clearTimeout(t); finish(res);
    }).catch(() => fromCache().then(r => { clearTimeout(t); finish(r || Response.error()); }));
  });
}

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET') return;
  if (url.origin !== location.origin) {
    if (/cdn\.jsdelivr\.net|fonts\.(googleapis|gstatic)\.com/.test(url.host)) e.respondWith(caches.open(EXT).then(c => c.match(req, { ignoreVary: true }).then(hit => {
      const net = fetch(req).then(r => { if (r.ok || r.type === 'opaque') c.put(req, r.clone()); return r; }).catch(() => hit || Response.error());
      return hit || net;
    })));
    return; // Supabase requests go straight to the internet
  }
  if (url.pathname.endsWith('/version.json')) return; // update check: never saved
  if (url.pathname.includes('/assets/')) {
    e.respondWith(caches.match(req, { ignoreSearch: true }).then(r => r || fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); } return res;
    })));
    return;
  }
  e.respondWith(netFirst(req));
});

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: 'Rise', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Rise', {
    body: d.body || '', icon: 'assets/icon-192.png', badge: 'assets/icon-192.png',
    tag: d.tag || undefined, data: { url: d.url || './' }
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const target = (e.notification.data && e.notification.data.url) || './';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    for (const c of cs) { if ('focus' in c) { c.navigate(target).catch(() => {}); return c.focus(); } }
    return self.clients.openWindow(target);
  }));
});
