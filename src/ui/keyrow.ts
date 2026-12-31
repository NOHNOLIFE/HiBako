import { make, icon, setLabel } from './dom.ts';
import { morePop } from './hoverpop.ts';
import { edgeKey } from './edgepins.ts';
import { windowKey } from './winsize.ts';
import { overflow } from '../core/overflow.ts';
import { extend } from '../core/lang.ts';
import { t } from '../core/locale.ts';
import type { Ctx } from '../types/ctx.ts';
import type { PageId } from '../types/route.ts';

extend({
  kmEmpty: [
    'Everything is already on the bar',
    '功能都已在栏上，没有更多',
    'すべてバーに表示されています',
    '모든 기능이 이미 바에 있습니다',
  ],
});

export interface Key {
  id: string;
  el: HTMLElement;
  pop?: HTMLElement;
  tier?: 1 | 2;
  wide?: boolean;
  mid?: boolean;
  sync?(): void;
  label?(): string;
  lead?: boolean;
}
export interface KeySep {
  sep: true;
}
export type KeyItem = Key | KeySep;
export interface KeyRowOptions {
  ctx: Pick<Ctx, 'host'>;
  page: PageId;
  signal?: AbortSignal;
  collapse: readonly string[];
  cls?: string;
  groups?: readonly (readonly string[])[];
}
export interface KeyRow {
  readonly el: HTMLElement;
  readonly more: HTMLButtonElement;
  readonly drawer: HTMLElement;
  add(key: KeyItem, ref?: string, before?: boolean): void;
  arrange(spec: readonly string[]): void;
  setCollapse(ids: readonly string[]): void;
  get(id: string): Key | undefined;
  layout(): void;
  hide(): void;
  syncRows(): void;
  folded(): string[];
  observe(): void;
}

const GAP = 2,
  SEP_W = 9 + GAP;
const isKey = (x: KeyItem): x is Key => !('sep' in x);
const rowable = (el: HTMLElement): boolean => el.matches('button, a') && !el.classList.contains('f');
type Made = Map<HTMLElement, { name: HTMLElement; text(): string }>;
function rowOn(k: Key, made: Made): void {
  const el = k.el;
  if (el.classList.contains('f-fold') || !rowable(el)) return;
  el.classList.add('f', 'f-act', 'f-fold');
  const text = (): string => k.label?.() ?? el.getAttribute('aria-label') ?? '',
    name = make('span', 'f-name', text());
  let at: Element | null = el.firstElementChild;
  while (at?.classList.contains('i')) at = at.nextElementSibling;
  el.insertBefore(name, at);
  made.set(el, { name, text });
}
function rowOff(el: HTMLElement, made: Made): void {
  if (!el.classList.contains('f-fold')) return;
  el.classList.remove('f', 'f-act', 'f-fold');
  made.get(el)?.name.remove();
  made.delete(el);
}
const nodes0 = (k: Key): HTMLElement[] => (k.pop ? [k.el, k.pop] : [k.el]);
function place(parent: HTMLElement, nodes: readonly HTMLElement[]): void {
  for (const x of [...parent.children]) if (!nodes.includes(x as HTMLElement)) x.remove();
  nodes.forEach((x, i) => parent.children[i] !== x && parent.insertBefore(x, parent.children[i] ?? null));
}
const keySep = (): KeySep => ({ sep: true });

export function keyRow(
  items: readonly KeyItem[],
  { ctx, page: at, signal, collapse, cls = '', groups = [] }: KeyRowOptions,
): KeyRow {
  const el = make('div', 'mv-keys keys-grouped ' + cls),
    inner = make('div', 'mv-keys-in'),
    flow: KeyItem[] = [...items],
    seps: KeySep[] = [],
    arranged: string[] = [],
    order0 = { ids: collapse },
    sepEls = new Map<KeySep, HTMLElement>(),
    measured = new WeakMap<HTMLElement, number>(),
    made: Made = new Map();
  const more = make('button', 'tb keys-more'),
    pop = make('div', 'keys-more-pop keys-drawer' + (groups.length ? '' : ' keys-strip')),
    spare = make('div', 'keys-spare'),
    win = windowKey(ctx, signal),
    edges = edgeKey(at, { signal }),
    end = [...win, edges.button, edges.pop, more, pop];
  win[0].classList.add('keys-end');
  more.type = 'button';
  more.dataset.id = 'more';
  more.append(icon('more'));
  spare.hidden = true;
  el.append(inner);
  inner.append(...flow.filter(isKey).flatMap(nodes0), ...end);
  const handle = morePop(more, pop);
  const paintNames = (): void => {
    for (const { name, text } of made.values()) {
      const s = text();
      if (name.textContent !== s) name.textContent = s;
    }
  };
  function fit(): void {
    const box = pop.querySelector<HTMLElement>('.keys-rows');
    if (!box?.clientWidth) return;
    for (const level of ['', 'lean', 'bare']) {
      box.dataset.fit = level;
      if (box.lastElementChild!.getBoundingClientRect().right <= box.getBoundingClientRect().right + 0.5) break;
    }
  }
  const syncRows = (): void => {
    paintNames();
    for (const x of flow) if (isKey(x)) x.sync?.();
    fit();
  };
  pop.addEventListener('toggle', (e) => {
    if ((e as ToggleEvent).newState === 'open') syncRows();
  });
  function strip(inside: Key[]): HTMLElement[] {
    const box = make('div', 'more-keys');
    let group: HTMLElement | null = null;
    for (const x of flow) {
      if (!isKey(x)) group = null;
      else if (inside.includes(x) && !x.lead) {
        if (!group) box.append((group = make('div', 'more-group')));
        if (!x.el.dataset.act) x.el.dataset.id ??= x.id;
        group.append(...nodes0(x));
      }
    }
    return [...inside.filter((k) => k.lead).map((k) => k.el), box];
  }
  function drawer(inside: Key[]): HTMLElement[] {
    if (!groups.length) return strip(inside);
    const box = make('div', 'keys-rows'),
      listed = groups.flat();
    groups.forEach((ids, i) => {
      const keys = ids.flatMap((id) => inside.find((k) => k.id === id) ?? []);
      if (i === groups.length - 1) keys.push(...inside.filter((k) => !listed.includes(k.id)));
      if (!keys.length) return;
      const group = make('div', 'keys-group');
      group.append(...keys.flatMap(nodes0));
      box.append(group);
    });
    return [box];
  }
  const sepOf = (s: KeySep): HTMLElement => {
    let e = sepEls.get(s);
    if (!e) sepEls.set(s, (e = make('hr', 'sep')));
    return e;
  };
  const widthOf = (k: Key, unit: number): number => {
    const now = k.el.parentElement === inner ? k.el.offsetWidth : 0;
    if (!k.wide) return now || unit;
    if (now) measured.set(k.el, now);
    return measured.get(k.el) ?? unit;
  };
  let placed = '',
    inside: Key[] = [];
  function paintMore(): void {
    setLabel(more, t('more'));
    more.setAttribute('aria-disabled', String(!inside.length));
    if (!inside.length) more.dataset.tip = t('kmEmpty');
  }
  const seen = (): boolean => el.isConnected && !el.closest('[hidden]') && !!el.clientWidth;
  function layout(): void {
    if (!seen()) return;
    const cs = getComputedStyle(inner),
      chrome = ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth'].reduce(
        (n, p) => n + (parseFloat(cs[p as 'paddingLeft']) || 0),
        0,
      );
    const live = flow.filter((x): x is Key => isKey(x) && !x.el.hidden),
      always = new Set(live.filter((k) => k.tier === 2)),
      fixed = live.filter((k) => !always.has(k)),
      order = order0.ids.map((id) => fixed.findIndex((k) => k.id === id)).filter((i) => i >= 0);
    const dividers = (out: Set<number>): number => {
      let g = 0,
        open = false;
      for (const x of flow) {
        if (!isKey(x)) open = false;
        else if (!x.mid && !x.el.hidden && x.tier !== 2 && !out.has(fixed.indexOf(x)) && !open) ((open = true), g++);
      }
      return Math.max(0, g - 1);
    };
    const unit = more.offsetWidth || parseFloat(cs.getPropertyValue('--ctl')),
      endWidth = 3 * (unit + GAP),
      widths = fixed.map((k) => widthOf(k, unit));
    let out = new Set<number>();
    for (let n = 0; n < 5; n++) {
      const next = overflow({
        widths,
        order,
        avail: el.clientWidth - chrome - dividers(out) * SEP_W - endWidth,
        gap: GAP,
      });
      if (next.size === out.size && [...next].every((i) => out.has(i))) break;
      out = next;
    }
    const folded = (k: Key): boolean => always.has(k) || out.has(fixed.indexOf(k));
    const sig = flow.map((x) => (!isKey(x) ? '|' : x.el.hidden ? 'h' : folded(x) ? 'c' : 'v')).join('');
    if (sig === placed) return paintMore();
    placed = sig;
    const row: HTMLElement[] = [];
    let pendingSep: KeySep | null = null,
      mid: Key | undefined,
      lead = 0;
    for (const x of flow) {
      if (!isKey(x)) {
        if (row.length) pendingSep = x;
        sepOf(x).hidden = true;
      } else if (!x.el.hidden && !folded(x)) {
        if (pendingSep && !x.mid) {
          sepOf(pendingSep).hidden = false;
          row.push(sepOf(pendingSep));
          lead += SEP_W;
        }
        pendingSep = null;
        if (x.mid) mid ??= x;
        else lead += widths[fixed.indexOf(x)] + GAP;
        row.push(...nodes0(x));
      }
    }
    inside = live.filter(folded);
    const focus =
      inner.contains(document.activeElement) && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const reopen = handle.open();
    for (const k of flow) if (isKey(k)) groups.length && inside.includes(k) ? rowOn(k, made) : rowOff(k.el, made);
    place(inner, [...row, ...end]);
    for (const k of flow) if (isKey(k)) k.el.classList.toggle('keys-mid', k === mid);
    inner.style.setProperty('--mid-pad', Math.abs(endWidth - lead) + 'px');
    inner.style.setProperty('--mid-at', lead < endWidth ? '0' : '1');
    spare.replaceChildren(...flow.filter((x): x is Key => isKey(x) && !!x.el.hidden).flatMap(nodes0));
    pop.replaceChildren(...drawer(inside), spare);
    paintMore();
    if (reopen && inside.length) {
      handle.show();
      syncRows();
    }
    for (const s of sepEls.values()) if (!s.isConnected) s.hidden = true;
    if (!inside.length) handle.hide();
    if (focus?.isConnected) focus.focus({ preventScroll: true });
  }
  function dry(): void {
    if (!seen()) {
      for (const k of flow) if (isKey(k)) rowOff(k.el, made);
      inner.replaceChildren(...flow.filter(isKey).flatMap(nodes0), ...end);
    }
  }
  function reorder(): void {
    const keys = flow.filter(isKey),
      byId = new Map(keys.map((k) => [k.id, k])),
      next: KeyItem[] = [],
      used = new Set<Key>();
    let s = 0;
    for (const id of arranged) {
      if (id === '|') (next.push((seps[s] ??= keySep())), s++);
      else {
        const k = byId.get(id);
        if (k && !used.has(k)) (next.push(k), used.add(k));
      }
    }
    flow.splice(0, flow.length, ...next, ...keys.filter((k) => !used.has(k)));
  }
  return {
    el,
    more,
    drawer: pop,
    add(key, ref, before = false) {
      const at = ref ? flow.findIndex((x) => isKey(x) && x.id === ref) : -1;
      if (at < 0) flow.push(key);
      else flow.splice(at + (before ? 0 : 1), 0, key);
      if (arranged.length) reorder();
      placed = '';
      if (isKey(key)) inner.append(...nodes0(key));
      layout();
      dry();
    },
    arrange(spec) {
      arranged.splice(0, arranged.length, ...spec);
      reorder();
      placed = '';
      layout();
      dry();
    },
    setCollapse(ids) {
      order0.ids = ids;
      placed = '';
      layout();
    },
    get: (id) => flow.find((x): x is Key => isKey(x) && x.id === id),
    layout() {
      layout();
    },
    hide() {
      handle.hide();
      edges.hide();
    },
    syncRows,
    folded: () => inside.map((x) => x.el.dataset.act ?? x.id),
    observe() {
      const resize = new ResizeObserver(() => (layout(), fit()));
      resize.observe(el);
      resize.observe(pop);
      const hidden = new MutationObserver((list) => {
        if (list.some((m) => m.target instanceof HTMLElement && flow.some((x) => isKey(x) && x.el === m.target)))
          layout();
      });
      hidden.observe(inner, { attributes: true, attributeFilter: ['hidden'], subtree: true });
      hidden.observe(pop, { attributes: true, attributeFilter: ['hidden'], subtree: true });
      const named = new MutationObserver(() => (paintNames(), fit()));
      named.observe(pop, { attributes: true, attributeFilter: ['aria-label'], subtree: true });
      signal?.addEventListener('abort', () => {
        resize.disconnect();
        hidden.disconnect();
        named.disconnect();
      });
    },
  };
}
