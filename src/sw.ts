export {};
declare const self: ServiceWorkerGlobalScope;
declare const __MV_VERSION__: string;
declare const __MV_BUILD__: string;
declare const __MV_PRECACHE__: string[];
declare const __MV_LAZY__: string[];
declare const __MV_PDF__: string[];

const prefix = 'hibako-shell:' + self.registration.scope + ':',
  cacheName = prefix + __MV_VERSION__ + ':' + __MV_BUILD__,
  lazyName = 'hibako-lazy:' + self.registration.scope,
  pdfName = 'hibako-pdf:' + self.registration.scope;
const shell = __MV_PRECACHE__.map((p) => new URL(p, self.registration.scope).href),
  lazy = __MV_LAZY__.map((p) => new URL(p, self.registration.scope).href),
  pdf = new Set(__MV_PDF__.map((p) => new URL(p, self.registration.scope).href)),
  index = new URL('index.html', self.registration.scope).href;
async function fillPdf() {
  const cache = await caches.open(pdfName),
    have = new Set((await cache.keys()).map((r) => r.url)),
    missing = [...pdf].filter((url) => !have.has(url));
  for (let i = 0; i < missing.length; i += 16)
    await cache.addAll(missing.slice(i, i + 16).map((url) => new Request(url, { cache: 'reload' })));
}
self.addEventListener('install', (e) =>
  e.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName);
      await cache.addAll(shell.map((url) => new Request(url, { cache: 'reload' })));
      const html = await (await cache.match(self.registration.scope))!.text();
      for (const [path] of html.matchAll(/\.\/assets\/[^"']+/g))
        if (!shell.includes(new URL(path, self.registration.scope).href)) throw new Error('Stale index: ' + path);
      await fillPdf();
    })(),
  ),
);
self.addEventListener('activate', (e) =>
  e.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key);
      const extra = await caches.open(lazyName);
      for (const req of await extra.keys()) if (!lazy.includes(req.url)) await extra.delete(req);
      const docs = await caches.open(pdfName);
      for (const req of await docs.keys()) if (!pdf.has(req.url)) await docs.delete(req);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener('message', (e) => {
  if (e.data === 'skipWaiting') self.skipWaiting();
});

const packBase = self.registration.scope + '__pack/',
  ASK_MS = 10000;
interface PackHead {
  ack?: 1;
  status?: number;
  headers?: Record<string, string>;
  chunk?: Uint8Array | null;
  done?: 1;
  error?: number;
}
function askPack(client: Client, token: string, range: string | null): Promise<Response | null> {
  const { port1: port, port2 } = new MessageChannel();
  return new Promise<Response | null>((resolve) => {
    const timer = setTimeout(() => {
      port.close();
      resolve(null);
    }, ASK_MS);
    let controller: ReadableStreamDefaultController<Uint8Array>,
      pending: (() => void) | null = null,
      first: Uint8Array | null = null,
      ended = false;
    const end = () => {
      ended = true;
      port.close();
    };
    port.onmessage = ({ data }: MessageEvent<PackHead>) => {
      if (data.ack) {
        clearTimeout(timer);
        return;
      }
      if (data.status) {
        clearTimeout(timer);
        if (data.status === 404) {
          end();
          return resolve(null);
        }
        if (data.status >= 300 || !data.chunk) {
          end();
          return resolve(new Response(null, { status: data.status, headers: data.headers }));
        }
        first = data.chunk;
        return resolve(
          new Response(
            new ReadableStream<Uint8Array>({
              start(ctl) {
                controller = ctl;
              },
              pull: (ctl) =>
                new Promise<void>((done) => {
                  if (first) {
                    ctl.enqueue(first);
                    first = null;
                    return done();
                  }
                  if (ended) {
                    ctl.close();
                    return done();
                  }
                  pending = done;
                  port.postMessage('pull');
                }),
              cancel: () => {
                if (!ended) port.postMessage('cancel');
                end();
              },
            }),
            { status: data.status, headers: data.headers },
          ),
        );
      }
      if (ended) return;
      if (data.chunk) controller.enqueue(data.chunk);
      else if (data.done) {
        end();
        controller.close();
      } else {
        end();
        controller.error(new Error('pack stream ' + (data.error ?? 500)));
      }
      pending?.();
      pending = null;
    };
    client.postMessage({ mvPack: token, range }, [port2]);
  });
}
async function packResponse(e: FetchEvent, path: string): Promise<Response> {
  const token = decodeURIComponent(path.split('/')[0]),
    range = e.request.headers.get('range'),
    own = e.clientId ? await self.clients.get(e.clientId) : undefined;
  if (own) {
    const res = await askPack(own, token, range);
    if (res) return res;
  }
  for (const c of await self.clients.matchAll({ type: 'window' })) {
    if (c.id === own?.id) continue;
    const res = await askPack(c, token, range);
    if (res) return res;
  }
  return new Response(null, { status: 404 });
}

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  url.hash = '';
  url.search = '';
  if (url.href.startsWith(packBase)) {
    e.respondWith(packResponse(e, url.href.slice(packBase.length)));
    return;
  }
  const key = url.href === index ? self.registration.scope : url.href;
  if (shell.includes(key))
    e.respondWith(caches.open(cacheName).then(async (cache) => (await cache.match(key)) || fetch(e.request)));
  else if (pdf.has(key))
    e.respondWith(caches.open(pdfName).then(async (cache) => (await cache.match(key)) || fetch(e.request)));
  else if (lazy.includes(key))
    e.respondWith(
      caches.open(lazyName).then(async (cache) => {
        const hit = await cache.match(key);
        if (hit) return hit;
        const res = await fetch(e.request);
        if (res.ok) e.waitUntil(cache.put(key, res.clone()));
        return res;
      }),
    );
});
