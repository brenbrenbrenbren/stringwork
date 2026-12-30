/* The build prepends two exact lists of public files and their digests.
 * Install is opt-in. An update only takes over after every file is cached. */
const root = self.registration.scope;
const prefix = 'stringwork-offline:' + root;
const groups = offlineFiles.map(({ name, version, files }) => ({
  cache: prefix + name + '-' + version,
  entries: files.map(([path, digest]) => [new URL(path, root).href, digest]),
}));
const lookup = new Map(groups.flatMap(g => g.entries.map(([url]) => [url, g.cache])));
const home = new URL('index.html', root).href;

async function missing(selected = groups) {
  const files = [];
  for (const group of selected) {
    const cache = await caches.open(group.cache);
    const keys = new Set((await cache.keys()).map(r => r.url));
    for (const [url, digest] of group.entries) {
      if (!keys.has(url)) files.push({ cache, url, digest });
    }
  }
  return files;
}

async function notify(done) {
  const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const client of clients) {
    if (client.url.startsWith(root)) client.postMessage({ type: 'stringwork-progress', done, total: lookup.size });
  }
}

async function cacheFile({ cache, url, digest }) {
  const res = await fetch(url, { cache: 'reload', credentials: 'omit', redirect: 'error' });
  if (!res.ok) throw new Error('Missing offline file');
  const bytes = await res.clone().arrayBuffer();
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  if (btoa(String.fromCharCode(...hash)) !== digest) throw new Error('Offline file changed');
  await cache.put(url, res);
}

let saving;
async function fill(selected = groups) {
  const queue = await missing(selected);
  let done = lookup.size - queue.length;
  if (selected === groups) await notify(done);
  async function next() {
    while (queue.length) {
      const file = queue.shift();
      try {
        await cacheFile(file);
      } catch (err) {
        queue.length = 0;
        throw err;
      }
      if (++done % 8 === 0 && selected === groups) await notify(done);
    }
  }
  await Promise.allSettled(Array.from({ length: Math.min(6, queue.length) }, next));
  if ((await missing(selected)).length) throw new Error('Offline storage incomplete');
}

self.addEventListener('install', event => {
  // First install the small player. The Save button fills the guitar cache
  // through the active worker, so a dropped connection can resume in place.
  // For an update, keep the old worker live until the replacement is complete.
  const required = self.registration.active ? groups : groups.slice(0, 1);
  event.waitUntil(fill(required).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    await self.clients.claim();
    for (const name of await caches.keys()) {
      if (name.startsWith(prefix) && !groups.some(g => g.cache === name)) await caches.delete(name);
    }
  })());
});

self.addEventListener('message', event => {
  const type = event.data?.type;
  if (!event.ports[0] || !['stringwork-check', 'stringwork-repair'].includes(type)) return;
  event.waitUntil((async () => {
    try {
      if (type === 'stringwork-repair') {
        saving ??= fill().finally(() => { saving = undefined; });
        await saving;
      }
      event.ports[0].postMessage({ complete: !(await missing()).length });
    } catch {
      event.ports[0].postMessage({ complete: false });
    }
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(root)) return;
  const url = new URL(request.url);
  url.hash = '';
  if (request.mode === 'navigate') url.search = '';
  const key = url.href === root ? home : url.href;
  const cacheName = lookup.get(key);
  if (!cacheName) return; // Never intercept studio, microphone or other private data.
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    return await cache.match(key, { ignoreVary: true }) || fetch(request);
  })());
});
