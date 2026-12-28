import { make, icon, fade, floating, showing, setLabel, svg } from './dom.ts';
import { morePop } from './hoverpop.ts';
import { edgeReveal, leaveWatch } from './edge.ts';
import { edgeBar, edgeSwipe, still, summon } from './gesture.ts';
import { inUse } from './inuse.ts';
import { openPopovers } from './noticelayer.ts';
import type { Reveal, TopBar } from '../types/bars.ts';
import { extend } from '../core/lang.ts';
import { t } from '../core/locale.ts';
import { originOf } from '../core/virtual.ts';
import { loadPic } from './pic.ts';
import type { ReelSource } from './reel.ts';
import type { Book, Page } from '../types/model.ts';
import type { MainPage, PageId, PageLook, Route } from '../types/route.ts';

extend({
  rtLibrary: ['Library', '书库', 'ライブラリ', '서재'],
  rtReader: ['Reading', '阅读', '閲覧', '읽기'],
  rtPlayer: ['Player', '播放器', 'プレーヤー', '플레이어'],
  rtText: ['Text', '文本', 'テキスト', '텍스트'],
  rtLive: ['playing', '正在播放', '再生中', '재생 중'],
  rtFocus: ['Back to what you were on', '回到当前内容', '開いている内容へ戻る', '보던 내용으로 돌아가기'],
});

export const LEAVE = 450;
const REST = 300;

const EXIT = { edge: 3, clear: 140, stay: 3500 };

const LOOK: Record<PageId, { icon: string; label: string }> = {
  library: { icon: 'library', label: 'rtLibrary' },
  reader: { icon: 'book-open', label: 'rtReader' },
  player: { icon: 'deck', label: 'rtPlayer' },
  text: { icon: 'doc', label: 'rtText' },
  thumbs: { icon: 'overview', label: 'hkTipThumbs' },
  marks: { icon: 'bookmarks', label: 'hkTipMarks' },
};

function pageMark(page: PageId): HTMLElement {
  const mark = make('span', 'rt-mark');
  mark.append(icon(LOOK[page].icon));
  if (page === 'player') {
    const eq = make('span', 'rt-eq');
    eq.append(make('i'), make('i'), make('i'));
    mark.append(eq);
  }
  return mark;
}
function pageRing(): { ring: SVGSVGElement; set(ratio?: number | null): void } {
  const ring = svg('svg', { class: 'rt-ring', viewBox: '0 0 64 64', 'aria-hidden': 'true' }),
    fill = svg('circle', { cx: '32', cy: '32', r: '32.75', pathLength: '100' });
  ring.append(fill);
  return {
    ring,
    set: (ratio) => void (fill.style.strokeDasharray = Math.max(0, Math.min(1, ratio ?? 0)) * 100 + ' 200'),
  };
}
const LAPS = 99;
function pageReel(route: Route): ReelSource {
  const pages = route.pages.filter((page) => route.can(page)),
    now = route.current(),
    n = pages.length,
    start = pages.indexOf(now) + n * ((LAPS - 1) / 2),
    own = (page: PageId): page is MainPage => page !== 'thumbs' && page !== 'marks',
    at = (i: number): PageId => pages[i % n],
    look = (i: number): PageLook | null => {
      const page = at(i);
      return route.look(own(page) ? page : route.base());
    },
    face = (el: HTMLElement): HTMLElement => el.firstElementChild as HTMLElement;
  return {
    start,
    here: start,
    lap: n,
    count: n > 1 && pages.includes(now) ? n * LAPS : 0,
    view: 'fill',
    build(i) {
      const el = make('div', 'reel-page'),
        { ring, set } = pageRing(),
        it = look(i);
      el.classList.toggle('live', !!it?.live);
      el.classList.toggle('now', at(i) === now);
      set(it?.ratio);
      el.append(make('span', 'reel-face'), pageMark(at(i)), ring);
      return el;
    },
    load(el, i) {
      const it = own(at(i)) || at(i) === now ? look(i) : null;
      if (it?.book) route.draw(face(el), it.book, it.page);
    },
    drop: (el) => route.drop(face(el)),
    caption: (i) => t(LOOK[at(i)].label),
    mark: (i) => pageMark(at(i)),
    note: (i) => [look(i)?.name ?? '', look(i)?.place ?? ''],
    go: (i) => route.go(at(i)),
  };
}

interface PageKey {
  page: PageId;
  el: HTMLButtonElement;
  paint(look: PageLook | null, hint: string, calm: boolean): void;
  renew(book: Book): void;
}
function pageKey(page: PageId, press: (page: PageId) => void, cover: Route['cover']): PageKey {
  const el = make('button', 'rt-btn'),
    disc = make('span', 'rt-disc'),
    face = make('span', 'rt-face'),
    { ring, set } = pageRing();
  el.dataset.page = page;
  disc.append(face, ring, pageMark(page));
  el.append(disc);
  el.addEventListener('click', () => press(page));
  let book: Book | null = null,
    file: Page | null = null,
    turn = new AbortController(),
    wait = 0;
  function load(): void {
    clearTimeout(wait);
    wait = 0;
    turn.abort();
    const { signal } = (turn = new AbortController());
    void (book ? cover(book, file, signal) : Promise.resolve(null)).then((url) => {
      if (!signal.aborted) void loadPic(face, url);
    });
  }
  return {
    page,
    el,
    paint(look, hint, calm) {
      el.classList.toggle('live', !!look?.live);
      set(look?.ratio);
      const name = t(LOOK[page].label) + (look?.live ? ' · ' + t('rtLive') : '');
      setLabel(el, [name, [look?.name, look?.place].filter(Boolean).join(' · '), hint].filter(Boolean).join('\n'));
      const next = look?.book ?? null,
        shown = look?.page ?? null;
      if (next === book && shown === file && (calm || !wait)) return;
      const hold = calm && next === book && !!file;
      book = next;
      file = shown;
      if (!hold) return load();
      turn.abort();
      clearTimeout(wait);
      wait = window.setTimeout(load, REST);
    },
    renew(changed) {
      if (book && changed === (file ? originOf(book, file)?.book : book)) load();
    },
  };
}

const FILLET = 8;
function railPath(count: number, on: number, m: { slot: number; over: number; rail: number; y: number }): string {
  const joints = Array.from({ length: count }, (_, i) => {
      const r = i === on ? m.slot / 2 + m.over - 1 : m.rail,
        x = m.over + m.slot * (i + 0.5),
        dx = Math.sqrt((r + FILLET) ** 2 - (m.rail + FILLET) ** 2),
        k = r / (r + FILLET);
      return { r, x, dx, px: dx * k, py: (m.rail + FILLET) * k };
    }),
    p = (x: number, y: number): string => x.toFixed(2) + ' ' + (m.y + y).toFixed(2),
    arc = (r: number, large: 0 | 1, sweep: 0 | 1, to: string): string => `A${r} ${r} 0 ${large} ${sweep} ${to}`;
  const along = (side: 1 | -1): string =>
    (side > 0 ? joints.slice(1) : joints.slice(0, -1).reverse())
      .map((j, i, run) => {
        const end = i === run.length - 1,
          y = -side;
        return (
          'L' +
          p(j.x - side * j.dx, y * m.rail) +
          arc(FILLET, 0, 0, p(j.x - side * j.px, y * j.py)) +
          (end ? arc(j.r, 1, 1, p(j.x - side * j.px, -y * j.py)) : arc(j.r, 0, 1, p(j.x + side * j.px, y * j.py))) +
          arc(FILLET, 0, 0, p(j.x + (end ? -side : side) * j.dx, (end ? -y : y) * m.rail))
        );
      })
      .join('');
  const a = joints[0];
  return 'M' + p(a.x + a.dx, -m.rail) + along(1) + along(-1) + 'Z';
}

export interface TopBarOptions {
  root: HTMLElement;
  route: Route;
  globals: readonly HTMLElement[];
  opened?(): void;
  ids?: Partial<Record<'bar' | 'heading' | 'name' | 'meta', string>>;
}
export function toolButton(
  name: string | readonly [windowed: string, full: string],
  label: string,
  data: { act?: string; id?: string },
  pressed?: boolean,
): HTMLButtonElement {
  const b = make('button', 'tb'),
    text = make('span', '', t(label));
  b.type = 'button';
  Object.assign(b.dataset, data);
  setLabel(b, text.textContent ?? '');
  if (pressed !== undefined) b.setAttribute('aria-pressed', String(pressed));
  text.dataset.t = label;
  if (typeof name === 'string') b.append(icon(name), text);
  else {
    const icons = name.map((x) => icon(x));
    icons[0].classList.add('on-window');
    icons[1].classList.add('on-full');
    b.append(...icons, text);
  }
  return b;
}

export function topBar({ root, route, globals, opened, ids = {} }: TopBarOptions): TopBar {
  const bar = make('nav', 'mv-topbar edge-bar'),
    heading = make('div', 'tb-a mv-bartitle'),
    top = make('div', 'tb-a-name'),
    name = make('strong', 'mv-barname', 'HiBako'),
    meta = make('small', 'mv-barmeta'),
    mid = make('div', 'tb-b'),
    rail = make('span', 'rt-rail'),
    side = make('div', 'tb-c'),
    row = make('div', 'tb-c-row'),
    moreBtn = make('button', 'tb tb-c-more'),
    morePanel = make('div', 'tb-c-pop');
  const set = (el: Element, id: string | undefined) => {
    if (id) el.id = id;
  };
  set(bar, ids.bar);
  set(heading, ids.heading);
  set(name, ids.name);
  set(meta, ids.meta);
  root.classList.add('mv-toolbar');
  bar.hidden = true;
  bar.dataset.aria = 'tools';
  bar.setAttribute('aria-label', t('tools'));
  const info = make('span', 'tb-info');
  info.setAttribute('role', 'img');
  info.append(icon('info'));
  top.append(name);
  heading.append(info, top, meta);
  const describe = () =>
    setLabel(
      info,
      ['.mv-barname', '.mv-barmeta']
        .map((s) => heading.querySelector<HTMLElement>(s))
        .map((el) => el?.dataset.tip || el?.textContent)
        .filter(Boolean)
        .join(' · '),
    );
  describe();
  const identity = new MutationObserver(describe);
  identity.observe(heading, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-tip'] });
  const heads = new Map<PageId, readonly HTMLElement[]>(),
    common = [top, meta] as const;
  const dress = (): void => {
    const parts = heads.get(route.current()) ?? common;
    if (parts[0].parentElement === heading) return;
    heading.dataset.tip = parts === common ? (name.dataset.tip ?? '') : '';
    heading.replaceChildren(info, ...parts);
  };
  const outline = svg('svg', { 'aria-hidden': 'true' });
  outline.append(svg('path', {}));
  rail.append(outline);
  mid.setAttribute('role', 'group');
  const grouped = (): boolean => route.pages.includes('marks');
  function press(page: PageId): void {
    if (page === route.current() && grouped()) route.back();
    else route.go(page);
  }
  let keys: PageKey[] = [],
    from: PageId | null = null;
  const flow: HTMLElement[] = [...globals];
  row.append(...flow);
  moreBtn.dataset.id = 'more';
  moreBtn.append(icon('more'));
  moreBtn.hidden = true;
  side.append(row, moreBtn, morePanel);
  const moreH = morePop(moreBtn, morePanel);
  bar.append(heading, mid, side);
  root.append(bar);

  let metrics: { slot: number; over: number; rail: number; y: number } | null = null;
  function drawRail(): void {
    const on = keys.findIndex((k) => k.el.hasAttribute('aria-current'));
    if (metrics) rail.style.setProperty('--rail', `path("${railPath(keys.length, on, metrics)}")`);
  }
  function paintRoute(only?: MainPage): void {
    const { pages } = route,
      group = grouped();
    if (keys[1]?.page !== pages[1]) {
      keys = pages.map((page) => pageKey(page, press, route.cover));
      mid.replaceChildren(rail, ...keys.map((k) => k.el));
    }
    const now = from && pages.includes(from) ? from : route.current(),
      visible = showing(bar);
    for (const { page, el, paint } of keys) {
      const current = page === now,
        source = page !== 'thumbs' && page !== 'marks' ? page : current ? route.base() : null;
      if (only && source !== only) continue;
      if (current) el.setAttribute('aria-current', 'page');
      else el.removeAttribute('aria-current');
      if (route.can(page)) el.removeAttribute('aria-disabled');
      else el.setAttribute('aria-disabled', 'true');
      if (visible) paint(source && route.look(source), group && current ? t('rtFocus') : '', only === 'reader');
    }
    if (!only) drawRail();
  }
  function tips(): void {
    layout();
    setLabel(moreBtn, t('more'));
    for (const el of bar.querySelectorAll<HTMLElement>('.tb:not(.tb-c-more)'))
      if (el.querySelector('span')) setLabel(el, el.querySelector('span')?.textContent ?? '');
  }
  let placed = '';
  function layout(): void {
    if (bar.hidden || !bar.clientWidth) return;
    mid.classList.remove('compact');
    const px = (el: Element, name: string): number => parseFloat(getComputedStyle(el).getPropertyValue(name)),
      room = (): number => (bar.clientWidth - rail.offsetWidth) / 2 - px(bar, 'padding-left') - px(bar, 'column-gap'),
      need = flow.length * (px(bar, '--ctl') + px(row, 'column-gap')) + 2 * px(side, 'padding-left'),
      tight = room() < need;
    mid.classList.toggle('compact', tight);
    const want = tight && room() < need,
      sig = want + ':' + flow.length;
    heading.classList.toggle('info-only', room() < 90);
    const slot = keys[0]?.el.offsetWidth ?? 0;
    metrics = {
      slot,
      over: (rail.offsetWidth - slot * keys.length) / 2,
      rail: px(mid, '--rt-rail') / 2,
      y: rail.offsetHeight / 2,
    };
    drawRail();
    if (sig === placed) return;
    placed = sig;
    bar.classList.toggle('narrow', want);
    (want ? morePanel : row).replaceChildren(...flow);
    moreBtn.hidden = !want;
    if (!want) moreH.hide();
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sticky = false,
    pinned = false;
  function show(open: boolean): void {
    if (!open && pinned) return;
    sticky = false;
    clearTimeout(timer);
    fade(bar, open);
    if (!open) moreH.hide();
    root.classList.toggle('open', open);
    if (open) {
      opened?.();
      paintRoute();
      layout();
    }
  }
  return {
    root,
    bar,
    heading,
    head(page, parts) {
      heads.set(page, parts);
      dress();
    },
    name,
    meta,
    route: mid,
    globals: row,
    paintRoute: () => paintRoute(),
    layout,
    show,
    pin(on, keep = false) {
      if (on === pinned) return;
      pinned = on;
      root.classList.toggle('pinned', on);
      if (on) still(bar, () => show(true), keep);
      else if (!keep) show(false);
    },
    pinned: () => pinned,
    tips,
    hover() {
      root.onpointerenter = (e) => {
        clearTimeout(timer);
        if (e.pointerType === 'mouse' && !showing(bar)) show(true);
      };
      root.onpointerleave = (e) => {
        if (e.pointerType !== 'mouse') return;
        clearTimeout(timer);
        if (!sticky) timer = setTimeout(() => show(false), LEAVE);
      };
    },
    bind({ hover, signal }) {
      const resize = new ResizeObserver(layout);
      resize.observe(bar);
      resize.observe(mid);
      let auto = false;
      const ready = (): boolean => !document.querySelector('dialog:modal');
      const call = (open: boolean, how: Reveal): void => {
        if (open && !pinned && how !== 'auto' && !summon(false)) return;
        show(open);
        sticky = open && how !== 'hover';
        auto = open && how === 'hover';
      };
      edgeBar(
        {
          side: 'top',
          el: bar,
          shown: () => showing(bar),
          pinned: () => pinned,
          can: ready,
          hover: () => !!hover?.(),
          hold: () => openPopovers(bar).length > 0,
          show: call,
          label: () => t('tools'),
          from(page) {
            from = page;
            if (!page) paintRoute();
          },
        },
        signal,
      );
      edgeSwipe({ side: 'top', enabled: ready, reel: () => pageReel(route) }, signal);
      const leaving = leaveWatch({
        leave: LEAVE,
        inside: (e) => e.target instanceof Node && root.contains(e.target),
        idle: () => !inUse(root),
        close: () => show(false),
      });
      const visible = new MutationObserver(() => {
        if (bar.hidden) {
          auto = false;
          leaving.stay();
        } else layout();
      });
      visible.observe(bar, { attributes: true, attributeFilter: ['hidden'] });
      signal?.addEventListener('abort', () => {
        clearTimeout(timer);
        clearTimeout(exitTimer);
        leaving.stay();
        for (const o of [resize, visible, identity]) o.disconnect();
      });
      edgeReveal({
        side: 'top',
        allow: () => bar.hidden && !root.classList.contains('yield') && ready() && !!hover?.(),
        open: () => call(true, 'hover'),
        signal,
      });
      document.addEventListener(
        'pointermove',
        (e) => {
          if (auto && !sticky && !bar.hidden && e.pointerType === 'mouse') leaving.watch(e);
        },
        { signal },
      );
      const full = matchMedia('(display-mode: fullscreen)');
      let exit = false,
        exitTimer = 0;
      document.addEventListener(
        'pointermove',
        (e) => {
          if (e.pointerType !== 'mouse') return;
          const y = e.screenY - screenY;
          if (exit ? !full.matches || y >= EXIT.clear : full.matches && !e.buttons && y <= EXIT.edge) {
            exit = !exit;
            clearTimeout(exitTimer);
            root.classList.toggle('yield', exit);
            if (!exit) return;
            if (floating(bar)) show(false);
            exitTimer = setTimeout(() => root.classList.remove('yield'), EXIT.stay);
          }
        },
        { signal },
      );
      const offs = [
        route.on(() => (dress(), paintRoute())),
        route.watch((page, cover) => {
          if (cover) for (const key of keys) key.renew(cover);
          else if (!page || showing(bar)) paintRoute(page);
        }),
      ];
      signal?.addEventListener('abort', () => offs.forEach((off) => off()));
    },
  };
}
