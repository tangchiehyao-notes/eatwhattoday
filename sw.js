const PREFIX = 'jinri-shell-';
const CACHE = PREFIX + 'v18-swipe-compatible';
const LEGACY = PREFIX + 'v15-deal-blackout-dates';
const ENTRY = './';
const ENTRY_ALIAS = './index.html';
const DATA = './deals.json';
const SHELL = ["./pool.mjs", "./icons/apple-touch-icon.png", "./icons/icon-192.png", "./icons/icon-512.png", "./", "./style.css?v=245", "./manifest.webmanifest", "./deals.json", "./app.js?v=245", "./pwa-update.mjs?v=243"];

async function valid(response, path) {
  if (!response.ok) return false;
  const type = (response.headers.get('content-type') || '').split(';')[0].trim();
  if (path === ENTRY || path === ENTRY_ALIAS) {
    return type === 'text/html' && (await response.clone().text()).includes('id="view-draw"');
  }
  if (response.redirected) return false;
  const filename = path.split('?')[0];
  if (filename.endsWith('.json') || filename.endsWith('.webmanifest')) {
    if (type !== 'application/json' && !(filename.endsWith('.webmanifest') && type === 'application/manifest+json')) return false;
    try {
      const doc = await response.clone().json();
      if (path === DATA) return Number.isFinite(Date.parse(doc.generatedAt)) &&
        Array.isArray(doc.deals) && doc.deals.length > 0 &&
        doc.deals.every(row => row && typeof row.id === 'string' && typeof row.shop === 'string' && typeof row.expiresAt === 'string');
      if (filename === './release.json') return typeof doc.version === 'string';
      return true;
    } catch { return false; }
  }
  if (filename.endsWith('.css')) return type === 'text/css';
  if (filename.endsWith('.png')) return type === 'image/png';
  return /\.m?js$/.test(filename) && ['text/javascript', 'application/javascript'].includes(type);
}

self.addEventListener('install', (event) => event.waitUntil((async () => {
  const entries = await Promise.all(SHELL.map(async (path) => {
    const result = await fetch(path, { cache: 'reload' });
    if (result.redirected || !await valid(result, path)) throw new Error('Invalid shell file: ' + path);
    if (path === ENTRY && !(await result.clone().text()).includes('data-build="245"')) {
      throw new Error('Waiting for matching frontend HTML');
    }
    if (path === './app.js?v=245' && !(await result.clone().text()).startsWith('// Frontend build 245')) {
      throw new Error('Waiting for matching frontend script');
    }
    return [path, result];
  }));
  const entry = entries.find(([path]) => path === ENTRY)[1];
  entries.push([ENTRY_ALIAS, entry.clone()]);
  const cache = await caches.open(CACHE);
  await Promise.all(entries.map(([path, result]) => cache.put(path, result)));
  // The previous production worker has no UI to approve an update. Migrate once
  // when that exact cache is present; later releases use the waiting handshake.
  if (await caches.has(LEGACY)) await self.skipWaiting();
})()));

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => event.waitUntil((async () => {
  for (const name of await caches.keys()) {
    if (name.startsWith(PREFIX) && name !== CACHE) await caches.delete(name);
  }
  await self.clients.claim();
})()));

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const scope = new URL(self.registration.scope);
  const url = new URL(event.request.url);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  const path = './' + url.pathname.slice(scope.pathname.length);
  const versionedPath = path + url.search;
  const entry = event.request.mode === 'navigate' && (path === ENTRY || path === ENTRY_ALIAS);
  if (!entry && path !== DATA && !SHELL.includes(versionedPath)) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (!entry && path !== DATA) return (await cache.match(versionedPath)) || fetch(event.request);
    try {
      const result = await fetch(event.request, { cache: event.request.cache === 'reload' ? 'reload' : 'no-cache' });
      if (entry && result.redirected && new URL(result.url).pathname !== scope.pathname) throw new Error('Unexpected navigation target');
      if (!await valid(result, entry ? ENTRY : DATA)) throw new Error('Invalid network response');
      if (entry) {
        // Keep the installed HTML and asset bundle intact for offline startup.
        return result;
      }
      await cache.put(DATA, result.clone());
      return result;
    } catch {
      const saved = await cache.match(entry ? ENTRY_ALIAS : DATA);
      if (!saved) return new Response('', { status: 503 });
      if (entry) return saved;
      const headers = new Headers(saved.headers);
      headers.set('X-PWA-Cache', 'stale');
      
      return new Response(saved.body, { status: saved.status, headers });
    }
  })());
});
