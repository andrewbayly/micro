// sw.js: Micro's service worker.
//
// Network first: every file under /micro/ is fetched fresh from GitHub
// (skipping the phone's 10-minute HTTP cache and GitHub's CDN copy), so a
// push shows up as soon as GitHub Pages publishes it. Each fresh copy is
// saved, and used when there's no signal (or the network is very slow).
// It also saves every applet listed in apps.json, so they all work offline.

const CACHE = 'micro-v1';
const NETWORK_TIMEOUT_MS = 4000;
const ROOT = new URL('./', self.location).href;   // .../micro/

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
    await self.clients.claim();
    warmAll();   // no waitUntil: don't hold up activation
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'warm') event.waitUntil(warmAll());
});

// Cache key: the URL without its query string, so cache-busting queries
// (like the launcher's apps.json?t=...) don't pile up copies.
function keyFor(url) {
  const u = new URL(url);
  u.search = '';
  u.hash = '';
  return u.href;
}

function freshUrl(url) {
  const u = new URL(url);
  u.searchParams.set('_sw', Date.now().toString(36));
  return u.href;
}

async function fromNetwork(request) {
  const res = await fetch(freshUrl(request.url), { cache: 'no-store', credentials: 'same-origin' });
  if (res.ok) {
    const cache = await caches.open(CACHE);
    await cache.put(keyFor(request.url), res.clone());
  }
  return res;
}

async function fromCache(request) {
  const cache = await caches.open(CACHE);
  return cache.match(keyFor(request.url));
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || !req.url.startsWith(ROOT)) return;   // leave everything else alone

  event.respondWith((async () => {
    const network = fromNetwork(req);
    // Use the network unless it fails or takes too long and we have a copy.
    const timeout = new Promise((resolve) => setTimeout(() => resolve('timeout'), NETWORK_TIMEOUT_MS));
    try {
      const first = await Promise.race([network, timeout]);
      if (first !== 'timeout') return first;
      const cached = await fromCache(req);
      if (cached) {
        event.waitUntil(network.catch(() => {}));   // still refresh the copy in the background
        return cached;
      }
      return await network;
    } catch (err) {
      const cached = await fromCache(req);
      if (cached) return cached;
      if (req.mode === 'navigate') {
        return new Response(
          '<meta name="viewport" content="width=device-width,initial-scale=1">' +
          '<body style="background:#111418;color:#fff;font:17px -apple-system,sans-serif;' +
          'display:flex;align-items:center;justify-content:center;height:90vh;text-align:center">' +
          '<p>No signal, and this page hasn\'t been saved for offline use yet.<br><br>' +
          '<a style="color:#ffd166" href="' + ROOT + '">Back to Micro</a></p>',
          { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      }
      return Response.error();
    }
  })());
});

// ---------- Saving every applet for offline use ----------

let warming = null, lastWarm = 0;

function warmAll() {
  if (warming) return warming;
  if (Date.now() - lastWarm < 10 * 60 * 1000) return Promise.resolve();   // at most every 10 minutes
  lastWarm = Date.now();
  warming = doWarm().finally(() => { warming = null; });
  return warming;
}

async function save(cache, url) {
  try {
    const res = await fetch(freshUrl(url), { cache: 'no-store' });
    if (res.ok) await cache.put(keyFor(url), res.clone());
    return res.ok ? res : null;
  } catch (e) {
    return null;
  }
}

// Same-folder files an HTML page refers to with src="..." or href="...".
function localRefs(html, pageUrl) {
  const out = new Set();
  const re = /\b(?:src|href)\s*=\s*["']([^"'#?]+)/gi;
  let m;
  while ((m = re.exec(html))) {
    const ref = m[1].trim();
    if (/^(?:[a-z]+:|\/\/|data:)/i.test(ref)) continue;
    const abs = new URL(ref, pageUrl).href;
    if (abs.startsWith(ROOT)) out.add(abs);
  }
  return out;
}

async function doWarm() {
  const cache = await caches.open(CACHE);
  const core = ['', 'index.html', 'home.js', 'apple-touch-icon.png'].map((p) => new URL(p, ROOT).href);
  for (const url of core) await save(cache, url);
  const listRes = await save(cache, new URL('apps.json', ROOT).href);
  if (!listRes) return;
  let apps = [];
  try { apps = await listRes.clone().json(); } catch (e) { return; }
  for (const app of apps) {
    const page = new URL(app.path, ROOT).href;
    const res = await save(cache, page);
    if (!res) continue;
    const html = await res.clone().text();
    const refs = localRefs(html, page);
    refs.add(new URL('apple-touch-icon.png', page).href);
    for (const url of refs) await save(cache, url);
  }
}
