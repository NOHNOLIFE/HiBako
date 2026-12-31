import type { Book } from '../types/model.ts';
import type { MainPage, PageId, Route, RouteHost } from '../types/route.ts';

const MAIN: readonly PageId[] = ['library', 'reader', 'player', 'text'],
  OVERVIEW: readonly PageId[] = ['library', 'marks', 'thumbs'];

export function createRoute(host: RouteHost): Route {
  const listeners = new Set<(page: PageId) => void>(),
    watchers = new Set<(page?: MainPage, cover?: Book) => void>();
  let switching = false,
    last: PageId | null = null,
    grouped = false,
    source: MainPage | null = null;
  const base = (): MainPage => source ?? (host.current() as MainPage);
  const can = (p: PageId): boolean => host.can?.(p, base()) ?? true;
  function sync(): void {
    if (switching) return;
    const now = host.current();
    if (now !== 'library' && MAIN.includes(now)) source = null;
    if (now === last && grouped === !!source) return;
    last = now;
    grouped = !!source;
    for (const fn of [...listeners]) fn(now);
  }
  function quiet(run: () => void): void {
    const nested = switching;
    switching = true;
    try {
      run();
    } finally {
      switching = nested;
      sync();
    }
  }
  function go(page: PageId): void {
    if (page === host.current() || !can(page)) return;
    const from = base();
    if (!MAIN.includes(page)) source = from;
    quiet(() => host.go(page, from));
  }
  return {
    get pages() {
      return source ? OVERVIEW : MAIN;
    },
    current: () => host.current(),
    base,
    go,
    can,
    look: (page) => host.look(page, base()),
    cover: host.cover,
    draw: host.draw,
    drop: host.drop,
    turn(overview, d) {
      const ring = overview ? OVERVIEW : MAIN,
        now = host.current(),
        at = ring.indexOf(now);
      if (overview && now === 'text' && !can('thumbs')) return;
      const order =
        at >= 0
          ? ring.map((_, k) => ring[(at + d * (k + 1) + ring.length * 2) % ring.length])
          : overview
            ? [ring[d > 0 ? 2 : 1], ring[d > 0 ? 1 : 2]]
            : (['reader'] as const);
      const next = order.find(can);
      if (next) go(next);
    },
    back() {
      const to = base();
      source = null;
      if (to === host.current()) sync();
      else go(to);
    },
    restore(run, over, from) {
      quiet(() => {
        host.uncover();
        source = null;
        const ok = run();
        source = from;
        if (over && ok && can(over)) host.go(over, base());
      });
    },
    sync,
    on(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    touch(page, cover) {
      for (const fn of [...watchers]) fn(page, cover);
    },
    watch(fn) {
      watchers.add(fn);
      return () => watchers.delete(fn);
    },
  };
}
