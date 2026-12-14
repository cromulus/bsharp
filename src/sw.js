// Cache a complete release, including every instrument, before offering offline use.
const PREFIX = `bsharp-${self.registration.scope}-`;
const CACHE = PREFIX + '__VERSION__';
const ASSETS = __ASSETS__;
async function admitted() {
  const response = await fetch('/api/access/session', { credentials: 'same-origin', cache: 'no-store' });
  if (response.ok) return true;
  if (response.status === 401 || response.status === 403) return false;
  throw new Error('Admission service unavailable');
}
async function prepareCache() {
  const cache = await caches.open(CACHE);
  if ((await cache.keys()).length >= ASSETS.length) return;
  if (!await admitted()) throw new Error('Approval required');
  // Redirected approval HTML must never be cached in place of JS/audio assets.
  const responses = await Promise.all(ASSETS.map(async asset => {
    const response = await fetch(new URL(asset, self.registration.scope), { credentials: 'same-origin' });
    if (!response.ok || response.redirected) throw new Error('Offline asset unavailable');
    return [asset, response];
  }));
  for (const [asset, response] of responses) await cache.put(asset, response);
}
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    if (!await admitted()) { await self.skipWaiting(); return; }
    await prepareCache();
    // Approved updates still wait for old windows to close.
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(PREFIX) && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
    // Existing pages refresh (or close/reopen) to use the new navigation handler.
    // Do not navigate clients during activation: WebKit can deadlock that fetch.
  })());
});
self.addEventListener('message', event => {
  if (event.data !== 'CACHE_APPROVED') return;
  event.waitUntil(prepareCache().then(() => event.ports[0]?.postMessage(true), () => event.ports[0]?.postMessage(false)));
});
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (!url.href.startsWith(self.registration.scope)) return;
  if (url.pathname === '/access.html' || url.pathname === '/access.js' || url.pathname.startsWith('/api/')) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const response = event.request.mode === 'navigate'
      ? await cache.match('index.html')
      : await cache.match(event.request, { ignoreSearch: true });
    if (!response) return fetch(event.request);
    const range = event.request.headers.get('range');
    if (!range) return response;
    // Safari requests partial MP3 content, including while offline.
    const data = await response.arrayBuffer();
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match || (!match[1] && !match[2])) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${data.byteLength}` } });
    const start = match[1] ? Number(match[1]) : Math.max(0, data.byteLength - Number(match[2]));
    const end = match[1] && match[2] ? Math.min(Number(match[2]), data.byteLength - 1) : data.byteLength - 1;
    if (start > end || start >= data.byteLength) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${data.byteLength}` } });
    const headers = new Headers(response.headers);
    headers.set('Content-Range', `bytes ${start}-${end}/${data.byteLength}`);
    headers.set('Content-Length', String(end - start + 1));
    headers.set('Accept-Ranges', 'bytes');
    return new Response(data.slice(start, end + 1), { status: 206, headers });
  })());
});
