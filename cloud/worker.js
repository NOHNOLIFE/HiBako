const OS = [
  ['Android', /Android/],
  ['iOS', /iPhone|iPad/],
  ['Windows', /Windows/],
  ['ChromeOS', /CrOS/],
  ['macOS', /Mac OS/],
  ['Linux', /Linux/],
];
const BROWSER = [
  ['Edge', /Edg\w*\/(\d+)/],
  ['Opera', /OPR\/(\d+)/],
  ['Firefox', /Firefox\/(\d+)/],
  ['Chrome', /Chrome\/(\d+)/],
  ['Safari', /Version\/(\d+)/],
];
const empty = (status) => new Response(null, { status });
const text = (v, re) => (typeof v === 'string' && re.test(v) ? v : '');

export default {
  async fetch(request, env) {
    const { pathname, origin } = new URL(request.url);
    if (pathname !== '/visit' || request.method !== 'POST' || !env.DB) return empty(404);
    if (request.headers.get('Origin') !== origin) return empty(403);
    const ua = request.headers.get('User-Agent') ?? '';
    if (/bot|crawl|spider|headless/i.test(ua)) return empty(204);
    if (!(Number(request.headers.get('Content-Length')) <= 1000)) return empty(400);
    const b = await request.json().catch(() => null);
    const version = text(b?.version, /^\d+\.\d+\.\d+$/),
      since = text(b?.since, /^\d{4}-\d\d-\d\d$/);
    if (!version || !since) return empty(400);
    const [browser, re] = BROWSER.find(([, r]) => r.test(ua)) ?? ['Other', /$^/];
    await env.DB.prepare('INSERT INTO visits VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(
        new Date().toISOString().slice(0, 10),
        +!!b.first,
        +!!b.week,
        +!!b.month,
        since,
        version,
        text(b.lang, /^[\w-]{2,12}$/),
        +!!b.app,
        +!!b.touch,
        OS.find(([, r]) => r.test(ua))?.[0] ?? 'Other',
        (browser + ' ' + (ua.match(re)?.[1] ?? '')).trim(),
        request.cf?.country ?? '',
        text(b.ref, /^[\w.:-]{1,100}$/),
      )
      .run();
    return empty(204);
  },
};
