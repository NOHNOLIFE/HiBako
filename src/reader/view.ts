import type { Book, Page, ReadingAnchor } from '../types/model.ts';
import type {
  EdgeZoneElement,
  FoldResult,
  PageNodeElement,
  ViewTarget,
  PageTarget,
  ReaderPane,
  ReaderView,
  ViewHooks,
  ViewPosition,
} from './types.ts';
import {
  at,
  offsets,
  shownName,
  pageKind,
  cardWidth,
  CARD_H,
  videoSlot,
  imageSize,
  layoutKind as kind,
} from '../core/model.ts';
import { pageNumber } from '../core/pageindex.ts';
import { axisOf, beside, spreads, lengths } from '../core/readingLayout.ts';
import type { Axis, Placement } from '../core/readingLayout.ts';
import { pageTarget } from '../core/engine.ts';
import { runAt, unfolded } from '../core/fold.ts';
import { imageJob, release, reading } from './imagequeue.ts';
import { pageKey, pageThumb } from './thumbs.ts';
import { directions, hitEdge, stopPan } from './pan.ts';
import { clearEdge } from '../ui/turncue.ts';
import { limits } from './limits.ts';
import { fileName } from '../ui/names.ts';
import { stop as stopFling, dragging } from '../ui/dragscroll.ts';

interface HeldAnchor {
  anchor: ReadingAnchor | null;
  end: boolean;
}
interface HaltedState {
  anchor: ReadingAnchor | null;
}

const SHIFT_IDLE = 200;
const FOLD_MS = 200;

export class Reader implements ReaderView {
  main: HTMLElement;
  hooks: ViewHooks;
  fit: boolean | 'auto';
  multiImage = true;
  rtl = false;
  private from(axis: Axis): number {
    return axis === 'x' && this.rtl ? 1 : 0;
  }
  setRtl(on: boolean): void {
    const a = this.anchor();
    this.rtl = on;
    this.offsets.clear();
    this.keep = null;
    this.layout(a && { ...a, x: undefined });
    this.paint();
  }
  selected = -1;
  private boxes: (Placement | undefined)[] = [];
  weights: number[] = [0];
  groupEnd(i: number) {
    return this.boxes[i]?.last ?? i;
  }
  groupSize(i: number) {
    const box = this.boxes[i];
    if (!box) return 0;
    let count = 0;
    for (let j = box.first; j <= box.last; j++) if (this.boxes[j]) count++;
    return count;
  }
  private followed = -1;
  private width = 1;
  private readonly offsets = new Map<string, number>();
  hasPan(i: number) {
    const page = this.book?.pages[i];
    return !!page && this.offsets.has(page.name);
  }
  private weightTimer = 0;

  navigate(d: number, axis?: Axis): number {
    return beside(this.boxes, this.selected, d, axis);
  }
  local(i: number, preview = false) {
    const p = this.book?.pages[i];
    if (!p || (!this.single && this.fit !== 'auto') || kind(p) !== 'image') return null;
    const dims = p.w && p.h ? p : preview && this.book && pageThumb(pageKey(this.book, p));
    if (!dims) return null;
    const w = this.width,
      h = this.viewH || this.main.clientHeight;
    const size = imageSize(dims, w, h, this.single),
      axis = axisOf(size, w, h);
    if (!axis || (!this.single && axis === 'y')) return null;
    const box = this.boxes[i];
    const span = axis === 'x' ? w : h,
      ratio = axis === 'x' ? Math.min(1, (box?.h ?? size.h) / size.h) : Math.min(1, (box?.w ?? size.w) / size.w),
      max = (axis === 'x' ? size.w : size.h) * ratio - span;
    if (max <= 0.5) return null;
    const offset = (this.offsets.get(p.name) ?? this.from(axis)) * max,
      dir: 1 | -1 = this.from(axis) ? -1 : 1;
    return { axis, span, max, offset, dir, left: dir > 0 ? max - offset : offset };
  }
  pan(i: number, delta: number) {
    const l = this.local(i);
    if (!l) return false;
    const ratio = Math.max(0, Math.min(1, (l.offset + delta) / l.max));
    if (Math.abs(l.offset - ratio * l.max) < 0.0001) return false;
    this.offsets.set(this.book!.pages[i].name, ratio);
    if (!this.halted && (ratio === 0 || ratio === 1)) hitEdge(this, i, l.axis, ratio === 1 ? 1 : -1);
    this.keep = null;
    this.held = null;
    this.sample('jump');
    this.scrolled = true;
    this.hooks.progress();
    this.schedule();
    return true;
  }
  private frozen = false;
  private scaleDirty = false;
  freezeScale(on: boolean) {
    if (on === this.frozen) return;
    this.frozen = on;
    if (!on && this.scaleDirty) {
      this.updateLengths();
      this.hooks.laid?.();
    }
  }
  private updateLengths() {
    this.scaleDirty = this.frozen;
    if (this.frozen) return;
    clearTimeout(this.weightTimer);
    this.weights = lengths(this.book?.pages || [], this.width, this.viewH || 1, this.folded?.hide);
  }
  private range(i: number, l: ReturnType<Reader['local']>) {
    if (l?.axis === 'y') {
      const margin = l.span / 2 / (l.span + l.max);
      return [margin, 1 - margin];
    }
    if (this.single || l) return [0, 1];
    const s = this.panes[0].starts,
      h = s[i + 1] - s[i],
      mid = this.viewH! / 2;
    if (!h) return [0, 1];
    const lo = Math.max(0, (mid + this.head - s[i]) / h),
      hi = Math.min(1, (this.max + mid - this.tail - s[i]) / h);
    return hi > lo ? [lo, hi] : [0, 1];
  }
  progressAt(i: number, f: number, x?: number) {
    const s = this.weights,
      total = s.at(-1) ?? 0;
    if (!total || i < 0 || i >= s.length - 1) return 0;
    const l = this.local(i);
    const [lo, hi] = this.range(i, l);
    const fraction =
      l?.axis === 'x'
        ? Math.abs((x ?? this.from('x')) - this.from('x'))
        : Math.min(1, Math.max(0, (f - lo) / (hi - lo)));
    return (s[i] + (s[i + 1] - s[i]) * fraction) / total;
  }
  seekAt(r: number): PageTarget | null {
    const s = this.weights,
      total = s.at(-1) ?? 0;
    if (!total) return null;
    const { i, f: fraction } = at(s, Math.min(total - 0.000001, Math.max(0, r) * total));
    const f = r >= 1 ? 1 : fraction;
    const local = this.local(i, true);
    const [lo, hi] = this.range(i, local);
    return local?.axis === 'x' ? { i, f: 0.5, x: Math.abs(f - this.from('x')) } : { i, f: lo + f * (hi - lo) };
  }
  panes: [ReaderPane];
  folded: FoldResult | null;
  base: number;
  goal: number | null;
  go: ((pos: PageTarget, focus: number | null) => number | null) | null;
  span: number;
  scrollSubs: Set<() => void>;
  scrolled: boolean;
  zones: EdgeZoneElement[];
  book: Book | null = null;
  listed: Book['pages'] | null = null;
  previousTop: number | undefined;
  correctedTop = 0;
  up = false;
  held: HeldAnchor | null = null;
  heldTimer = 0;
  shiftTimer = 0;
  viewH: number | undefined;
  relaying = 0;
  frame = 0;

  single: boolean;
  keep: ReadingAnchor | null;
  halted: HaltedState | null;
  private generation = 0;
  get activity(): number | null {
    return this.halted ? null : this.generation;
  }

  private sampledTop = 0;
  private leap: number | null = null;
  private correcting = false;
  private readonly moved: (book: Book, anchor: ReadingAnchor | null, source: 'jump' | 'scroll') => void;
  sample(source: 'jump' | 'scroll' = 'scroll'): void {
    const top = this.top,
      book = this.book;
    if (
      this.halted ||
      this.correcting ||
      !book?.pages.length ||
      !this.main.clientHeight ||
      this.main.clientHeight !== this.viewH ||
      this.panes[0].starts.length !== book.pages.length + 1
    )
      return;
    if (source === 'scroll' && top === this.sampledTop) return;
    const far = 3 * this.main.clientHeight;
    if (top - this.sampledTop > far) this.leap = top;
    else if (this.leap !== null && Math.abs(top - this.leap) >= far) this.leap = null;
    if (this.listed !== book.pages) {
      const { i } = at(this.panes[0].starts, top + this.main.clientHeight / 2);
      if (this.listed?.[i]?.name !== book.pages[i]?.name) return;
    }
    this.sampledTop = top;
    this.moved(book, this.anchor(), source);
  }

  constructor(main: HTMLElement, hooks: ViewHooks, moved: Reader['moved']) {
    this.moved = moved;
    this.main = main;
    this.hooks = hooks;
    this.fit = true;
    this.panes = [{ el: main, strip: main.firstElementChild as HTMLElement, slots: new Map(), starts: [0] }];
    this.folded = null;
    this.base = 0;
    this.goal = null;
    this.go = null;
    this.span = 0;
    this.scrollSubs = new Set();
    this.scrolled = false;
    this.zones = (['top', 'end'] as const).map((which) => {
      const z = document.createElement('div') as EdgeZoneElement;
      z.className = 'edge-zone ' + which;
      z.mvWhich = which;
      z.hidden = true;
      return z;
    });
    main.addEventListener(
      'scroll',
      () => {
        const top = this.top;
        this.edges();
        if (!this.single && top !== this.correctedTop) this.keep = null;
        this.sample();
        if (top === this.previousTop) return this.schedule();
        if (top !== this.correctedTop) {
          this.up = top < (this.previousTop || 0);
        }
        if (this.held && Math.abs(top - this.correctedTop) >= 1 && !(this.correctedTop > top && top >= this.max - 1))
          this.held = null;
        this.previousTop = top;
        this.follow();
        this.scrolled = true;
        this.schedule();
        hooks.progress();
      },
      { passive: true },
    );
    new ResizeObserver(() => this.resized()).observe(main);

    this.single = false;
    this.keep = null;
    this.halted = null;
    main.style.setProperty('--vh', main.clientHeight + 'px');
  }
  get top(): number {
    return this.base + this.main.scrollTop;
  }
  set top(y: number) {
    const main = this.main;
    if (this.whole()) {
      main.scrollTop = y;
      return;
    }
    y = Math.min(Math.max(0, +y || 0), this.max);
    const dom = y - this.base,
      band = limits.strip / 8;
    if (dom < (this.base > 0 ? band : 0) || dom + main.clientHeight > this.span - (this.base < this.last() ? band : 0))
      this.rebase(y);
    else main.scrollTop = dom;
  }
  get height(): number {
    const T = this.total();
    return this.base + this.span < T - 0.5 ? Math.round(T) : this.base + this.main.scrollHeight;
  }
  get max(): number {
    return Math.max(0, this.height - this.main.clientHeight);
  }
  get atStart(): boolean {
    if (this.single && this.selected >= 0) {
      const l = this.local(this.selected);
      return !this.weights[this.selected] && (!l || l.left >= l.max);
    }
    return this.top < 1;
  }
  get atEnd(): boolean {
    if (this.single && this.selected >= 0) {
      const l = this.local(this.selected);
      return this.weights[this.selected + 1] === this.weights.at(-1) && (!l || l.left <= 0);
    }
    return this.max - this.top <= 1;
  }
  ending(at = false): boolean {
    const pages = this.book?.pages,
      last = pages?.at(-1);
    if (
      !last ||
      (!at && this.leap !== null) ||
      (kind(last) === 'image' && !last.w && !this.folded?.hide[pages!.length - 1])
    )
      return false;
    return this.single ? this.atEnd : this.max - this.tail - this.top <= this.main.clientHeight / 5;
  }
  scrollTo(y: number, smooth = false): void {
    const dom = y - this.base;
    if (smooth && dom >= 0 && dom + this.main.clientHeight <= this.span + 0.5)
      this.main.scrollTo({ top: dom, behavior: 'smooth' });
    else this.top = y;
  }
  whole(): boolean {
    return !this.base && this.span >= this.total() - 0.5;
  }
  last(): number {
    return Math.max(0, Math.ceil(this.total() - limits.strip));
  }
  private headH = 0;
  private tailH = 0;
  private zone(h: number): number {
    return this.single || !this.book?.pages.length ? 0 : h;
  }
  get head(): number {
    return this.zone(this.headH);
  }
  get tail(): number {
    return this.zone(this.tailH);
  }
  total(): number {
    return (this.panes[0].starts.at(-1) ?? 0) + this.tail;
  }
  rebase(y = this.top): void {
    const p = this.panes[0],
      T = this.total(),
      L = limits.strip,
      H = this.main.clientHeight,
      was = this.top,
      dom = this.main.scrollTop;
    clearTimeout(this.shiftTimer);
    this.shiftTimer = 0;
    this.base = Math.min(this.last(), Math.max(0, Math.round(y + H / 2 - L / 2)));
    this.span = Math.min(L, T - this.base);
    p.strip.style.height = this.span + 'px';
    this.main.scrollTop = y - this.base;
    if (this.main.scrollTop === dom && this.top !== was)
      requestAnimationFrame(() => this.main.dispatchEvent(new Event('scroll')));
    this.paint();
  }
  room(): number {
    const dom = this.main.scrollTop;
    return Math.min(
      this.base > 0 ? dom : Infinity,
      this.base < this.last() ? this.span - dom - this.main.clientHeight : Infinity,
    );
  }
  edges(): void {
    if (this.whole()) return;
    const room = this.room();
    if (room < limits.strip / 8) return this.rebase();
    clearTimeout(this.shiftTimer);
    this.shiftTimer = room < limits.strip / 4 ? setTimeout(() => this.idleShift(), SHIFT_IDLE) : 0;
  }
  idleShift(): void {
    this.shiftTimer = 0;
    if (this.whole() || this.room() >= limits.strip / 4) return;
    if (dragging()) this.shiftTimer = setTimeout(() => this.idleShift(), SHIFT_IDLE);
    else this.rebase();
  }
  sized(page: Page, w: number, h: number): void {
    if (page.w === w && page.h === h) return;
    const anchor = this.held ? this.held.anchor : this.anchor();
    page.w = w;
    page.h = h;
    this.layout(anchor, !this.single, true);
    this.hooks.measured();
  }
  pause(): void {
    if (this.halted) return;
    clearEdge();
    this.sample();
    this.discardPrepared();
    stopPan();
    this.generation++;
    this.halted = { anchor: this.held ? this.held.anchor : this.anchor() };
  }
  resume(): void {
    const h = this.halted;
    if (!h) return;
    this.halted = null;
    this.held = null;
    clearTimeout(this.heldTimer);
    this.main.style.setProperty('--vh', this.main.clientHeight + 'px');
    this.layout(h.anchor);
    this.paint();
  }
  resized(): void {
    if (this.halted) return;
    const main = this.main;
    this.held ??= { anchor: this.anchor(...this.before()), end: this.ended() };
    clearTimeout(this.heldTimer);
    this.heldTimer = setTimeout(() => {
      this.held = null;
    }, 500);
    main.style.setProperty('--vh', main.clientHeight + 'px');

    this.layout();
    this.paint();
  }
  clear(p: ReaderPane): void {
    for (const el of p.slots.values()) release(el);
    p.slots.clear();
    p.strip.replaceChildren();
  }
  refold(anchor?: ReadingAnchor | null, fix?: (() => void) | null): boolean {
    if (!this.book) return false;
    const next = this.hooks.fold?.(this.book) || null;
    if ((next?.sig ?? null) === (this.folded?.sig ?? null)) {
      this.folded = next;
      return false;
    }
    const p = this.panes[0],
      main = this.main,
      H = main.clientHeight,
      moving = H > 0 && !matchMedia('(prefers-reduced-motion: reduce)').matches,
      before = new Map<HTMLElement, number>();
    if (moving) for (const n of p.slots.values()) before.set(n, n.offsetTop - main.scrollTop);
    this.layout(anchor ?? undefined);
    if (fix) {
      this.correcting = true;
      try {
        fix();
      } finally {
        this.correcting = false;
      }
      this.sampledTop = this.correctedTop = this.top;
    }
    this.paint();
    if (moving)
      for (const n of p.slots.values()) {
        const y = n.offsetTop - main.scrollTop;
        if (y > H || y + n.offsetHeight < 0) continue;
        const prevY = before.get(n);
        if (prevY === undefined) {
          n.animate(
            [
              { opacity: 0, transform: 'translateY(8px)' },
              { opacity: 1, transform: 'none' },
            ],
            {
              duration: FOLD_MS,
              easing: 'ease-out',
            },
          );
          continue;
        }
        const d = prevY - y;
        if (Math.abs(d) > 0.5)
          n.animate([{ transform: 'translateY(' + d + 'px)' }, { transform: 'none' }], {
            duration: FOLD_MS,
            easing: 'cubic-bezier(.2,.7,.3,1)',
          });
      }
    return true;
  }
  busy(): boolean {
    return reading();
  }
  display(i: number): 'wait' | 'failed' | 'shown' {
    const node = this.panes[0].slots.get(i);
    if (!node || node.classList.contains('is-load')) return 'wait';
    return node.classList.contains('failed') ? 'failed' : 'shown';
  }
  loading(): Page | null {
    const book = this.book,
      p = this.panes[0],
      H = this.main.clientHeight;
    if (!book?.pages.length || this.halted || !H || p.starts.length !== book.pages.length + 1) return null;
    const top = this.top,
      first = this.boxes[this.selected]?.first ?? at(p.starts, top).i,
      last = this.boxes[this.selected]?.last ?? at(p.starts, top + H - 1).i;
    for (let i = first; i <= last; i++) {
      const page = book.pages[i];
      if (!page || this.folded?.hide[i] || pageKind(page) !== 'image') continue;
      const node = p.slots.get(i);
      if (!node || node.classList.contains('is-load')) return page;
    }
    return null;
  }
  show(book: Book | null, anchor?: ReadingAnchor | null): void {
    clearEdge(true);
    this.generation++;
    this.discardPrepared();
    for (const p of this.panes) this.clear(p);
    stopPan();
    if (book?.id !== this.book?.id) this.offsets.clear();
    this.book = book;
    this.listed = book?.pages ?? null;
    this.frozen = false;
    this.selected = this.followed = -1;
    this.held = null;
    this.keep = null;
    this.leap = null;
    stopFling();
    clearTimeout(this.shiftTimer);
    this.base = 0;
    this.main.scrollTop = 0;
    if (this.halted) this.halted.anchor = anchor ?? null;
    this.layout(anchor || null);
  }
  private before(): [h: number, top: number] {
    const now = this.main.clientHeight,
      h = this.viewH ?? now;
    return [h, now > h && this.top >= this.max - 1 ? Math.max(this.top, this.sampledTop) : this.top];
  }
  private ended(): boolean {
    const [h, top] = this.before();
    return top >= 1 && this.height - top - h <= 1;
  }
  anchor(h = this.main.clientHeight, top = this.top): ReadingAnchor | null {
    if (this.halted) return this.halted.anchor;
    if (!this.book?.pages.length) return null;
    if (this.single) return this.singleAnchor(h);
    const { i, f } = at(this.panes[0].starts, top + h / 2);
    const name = this.book.pages[i].name;
    const x = this.local(i)?.axis === 'x' ? this.offsets.get(name) : this.keep?.name === name ? this.keep.x : undefined;
    if (this.atStart && x == null) return null;
    return { name, f, ...(x != null && { x }) };
  }
  singleAnchor(h: number): ReadingAnchor | null {
    const page = this.book?.pages[this.selected];
    if (!page) return null;
    if (this.keep?.name === page.name) return this.keep;
    if (kind(page) === 'image' && (!page.w || !page.h)) return { name: page.name, f: 0 };
    const l = this.local(this.selected);
    if (l?.axis === 'x') return { name: page.name, f: 0.5, x: l.offset / l.max };
    return { name: page.name, f: l ? (l.offset + h / 2) / (l.max + l.span) : this.stripF(page) };
  }
  stripF(page: Page): number {
    const H = this.main.clientHeight,
      h = this.stripH(page);
    return h > H ? H / 2 / h : 0.5;
  }
  stripH(page: Page): number {
    return offsets([page], Math.max(1, this.main.clientWidth), this.fit, this.main.clientHeight)[1];
  }
  setSingle(on: boolean): void {
    on = !!on;
    if (this.single === on) return;
    const pages = this.book?.pages,
      starts = this.panes[0].starts;
    let anchor: ReadingAnchor | null = null;
    if (pages?.length && starts.length === pages.length + 1) anchor = this.anchor();
    stopFling();
    this.held = null;
    clearTimeout(this.heldTimer);
    this.generation++;
    stopPan();
    clearEdge();
    this.single = on;
    this.keep = null;
    this.layout(anchor, false);
    this.paint();
  }
  layout(
    anchor: ReadingAnchor | null = this.held ? this.held.anchor : this.anchor(...this.before()),
    stick = !this.single,
    measured = false,
  ): void {
    const main = this.main,
      body = this.panes[0],
      pages = this.book?.pages ?? [];
    main.classList.toggle('single-file', this.single);
    const H = Math.max(1, main.clientHeight),
      W = Math.max(1, main.clientWidth);
    const end = stick && (this.held ? this.held.end : this.ended());
    this.width = W;
    this.viewH = H;
    const fold = (this.book && this.hooks.fold?.(this.book)) || null;
    const refold = (fold?.sig ?? null) !== (this.folded?.sig ?? null);
    this.folded = fold;
    if (this.single) {
      const group = spreads(
        pages,
        W,
        H,
        this.multiImage,
        fold?.hide,
        measured && !refold ? this.boxes[this.selected] : undefined,
        this.rtl,
      );
      this.boxes = group.boxes;
      body.starts = group.starts;
    } else {
      this.boxes = [];
      body.starts = offsets(pages, W, this.fit, H, fold?.hide);
      const style = getComputedStyle(main);
      this.headH = parseFloat(style.getPropertyValue('--read-head')) || 0;
      this.tailH = parseFloat(style.getPropertyValue('--read-tail')) || 0;
      const { head } = this;
      if (head) for (let j = 0; j < body.starts.length; j++) body.starts[j] += head;
    }
    this.fitWindow(body);
    if (!this.held || refold || this.weights.length !== pages.length + 1) this.updateLengths();
    else {
      clearTimeout(this.weightTimer);
      this.weightTimer = setTimeout(() => {
        this.updateLengths();
        this.hooks.laid?.();
        this.hooks.progress();
      }, 180);
    }
    let i = anchor && this.book ? pageNumber(this.book, anchor.name) : -1;
    if (this.single && !this.boxes[i]) {
      i = this.boxes.findIndex((b, j) => !!b && j >= i);
      if (i < 0) i = this.boxes.findLastIndex((b) => !!b);
      anchor = null;
    }
    if (i >= 0) this.place({ i, f: anchor?.f, x: anchor?.x });
    else {
      this.top = 0;
      this.selected = -1;
    }
    if (end && i >= 0) this.top = this.height;
    if (this.leap !== null) this.leap += this.top - this.sampledTop;
    this.sampledTop = this.correctedTop = this.top;
    this.follow();
    this.schedule();
    this.hooks.laid?.();
  }
  private positionNode(node: HTMLElement, i: number, base: number) {
    const b = this.boxes[i],
      s = this.panes[0].starts;
    Object.assign(node.style, {
      top: s[i] + (b?.top ?? 0) - base + 'px',
      left: b ? b.left + 'px' : '',
      right: b ? 'auto' : '',
      width: b ? b.w + 'px' : '',
      height: (b ? b.h : s[i + 1] - s[i]) + 'px',
    });
  }
  fitWindow(p: ReaderPane): void {
    const T = this.total();
    this.base = T <= limits.strip ? 0 : Math.min(this.base, this.last());
    this.span = Math.min(T, T - this.base, limits.strip);
    p.strip.style.height = this.span + 'px';
  }
  remeasured(): void {
    if (this.halted || !this.book) return;
    this.layout(undefined, !this.single, true);
    this.paint();
  }
  relayout(): void {
    if (this.relaying) return;
    this.relaying = requestAnimationFrame(() => {
      this.relaying = 0;
      if (!this.book) return;
      this.layout(undefined, !this.single, true);
      this.paint();
      this.hooks.measured();
    });
  }
  position(): ViewPosition | null {
    const n = this.book?.pages.length || 0,
      starts = this.panes[0].starts;
    if (!n || starts.length !== n + 1) return null;
    const a = this.anchor();
    const i = this.single ? this.selected : at(starts, this.top + this.main.clientHeight / 2).i;
    if (i < 0) return null;
    const l = this.local(i);
    let ratio = this.progressAt(i, a?.f ?? 0, a?.x);
    if (!l) {
      if (this.atStart) ratio = 0;
      else if (this.atEnd) ratio = 1;
    }
    return { i, n, ratio };
  }

  resolve(pos: number | PageTarget, focus: number | null = null): ViewTarget {
    const starts = this.panes[0].starts,
      h = this.main.clientHeight,
      max = this.max;
    if (typeof pos === 'number') {
      const top = Math.min(max, Math.max(0, pos));
      if (this.single) {
        const j = at(starts, top + h / 2).i;
        const end = pos > 0 && pos >= max;
        const i = end ? this.boxes.findLastIndex(Boolean) : (this.boxes[j]?.first ?? j);
        return this.resolve(
          { i, f: end ? 1 : 0, ...(this.local(i)?.axis === 'x' && { x: Math.abs(+end - this.from('x')) }) },
          focus,
        );
      }
      return { top, goal: at(starts, top + h / 2), end: max > 0 && top >= max - 0.5, focus };
    }
    const i = this.folded ? unfolded(this.folded.runs, starts.length - 1, pos.i) : pos.i,
      hidden = i !== pos.i,
      goal = hidden ? { i, f: 0.5 } : pos,
      { top, keep } = pageTarget(starts, h, max, this.single, goal),
      page = this.book?.pages[i];
    return {
      goal,
      top,
      end: false,
      anchor:
        page && (keep != null || pos.x != null) && !hidden
          ? { name: page.name, f: keep ?? pos.f ?? 0.5, x: pos.x }
          : undefined,
      focus: hidden ? null : (focus ?? (this.single ? goal.i : null)),
    };
  }
  jump(pos: PageTarget): void {
    stopFling();
    this.commit(this.resolve(pos));
  }
  place(pos: PageTarget): void {
    const target = this.resolve(pos);
    this.remember(target);
    this.top = target.top;
    this.sampledTop = this.correctedTop = this.top;
  }
  private remember(target: ViewTarget) {
    const { i, f, x } = target.goal;
    this.keep = target.anchor ?? null;
    if (this.single) this.selected = i;
    const l = this.local(i);
    if (!l) return;
    const name = this.book!.pages[i].name;
    const ratio = l.axis === 'x' ? x : f == null ? undefined : (f * (l.max + l.span) - l.span / 2) / l.max;
    if (ratio != null) this.offsets.set(name, Math.max(0, Math.min(1, ratio)));
    else if (!this.offsets.has(name)) this.offsets.set(name, this.from(l.axis));
  }
  commit(target: ViewTarget): void {
    stopPan();
    this.held = null;
    this.remember(target);
    this.top = target.top;
    if (this.halted && this.single) this.halted.anchor = target.anchor ?? this.singleAnchor(this.main.clientHeight);
    this.sample('jump');
    this.scrolled = true;
    this.hooks.progress();
    this.follow();
    this.schedule();
  }
  fromPreview(i: number): void {
    if (!this.book?.pages[i]) return;
    const long = this.local(i) || this.stripH(this.book.pages[i]) > this.main.clientHeight;
    const pos = {
      i,
      f: long ? (this.single ? 0 : this.stripF(this.book.pages[i])) : 0.5,
      x: this.local(i)?.axis === 'x' ? this.from('x') : undefined,
    };
    if (this.go) this.go(pos, i);
    else this.jump(pos);
  }
  focused(): number {
    if (!this.book?.pages.length) return -1;
    return this.single ? this.selected : (this.hooks.focus?.() ?? this.position()?.i ?? -1);
  }
  follow(): void {
    const i = this.focused();
    if (i < 0 || i === this.followed) return;
    this.followed = i;
    this.hooks.follow?.();
  }
  schedule(): void {
    if (!this.frame && !this.halted)
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        this.paint();
        if (this.scrolled) {
          this.scrolled = false;
          for (const fn of this.scrollSubs) fn();
        }
      });
  }
  onScroll(fn: () => void): () => void {
    this.scrollSubs.add(fn);
    return () => {
      this.scrollSubs.delete(fn);
    };
  }
  edgeZones(): void {
    const p = this.panes[0];
    for (const z of this.zones) {
      const top = z.mvWhich === 'top',
        pad = top ? this.head : this.tail,
        y = top ? 0 : (p.starts.at(-1) ?? 0),
        dom = y - this.base,
        on = pad > 0 && dom >= -0.5 && dom + pad <= this.span + 0.5;
      if (!on) {
        z.hidden = true;
        continue;
      }
      if (z.parentNode !== p.strip) p.strip.append(z);
      z.hidden = false;
      z.style.top = dom + 'px';
      z.style.height = pad + 'px';
    }
  }
  private prepared = new Map<number, PageNodeElement>();
  discardPrepared(): void {
    for (const node of this.prepared.values()) release(node);
    this.prepared.clear();
  }
  prepare(from: number, to: number): boolean {
    const book = this.book,
      { starts, slots } = this.panes[0];
    if (!book || this.halted || this.single) return true;
    const first = at(starts, Math.min(from, to)).i,
      last = at(starts, Math.max(from, to) + this.main.clientHeight - 1).i;
    for (const [i, node] of this.prepared) {
      if (i >= first && i <= last && !this.folded?.hide[i] && node.dataset.name === book.pages[i]?.name) continue;
      release(node);
      this.prepared.delete(i);
    }
    let ready = true;
    for (let i = first; i <= last; i++) {
      if (this.folded?.hide[i]) {
        const run = runAt(this.folded.runs, i);
        if (run) i = run[1] - 1;
        continue;
      }
      const page = book.pages[i];
      if (pageKind(page) !== 'image') continue;
      let node = slots.get(i) ?? this.prepared.get(i);
      if (!node) {
        node = document.createElement('div') as PageNodeElement;
        node.dataset.name = page.name;
        node.className = 'page is-load';
        this.prepared.set(i, node);
        this.loadImage(node, book, page, i, -1);
      }
      if (node.classList.contains('is-load')) ready = false;
    }
    return ready && !this.relaying;
  }
  private loadImage(node: PageNodeElement, book: Book, page: Page, i: number, priority: number) {
    imageJob(
      node,
      (variant) => this.hooks.image(book, page, { variant }),
      priority,
      false,
      (w: number, h: number) => {
        node.classList.remove('is-load');
        if (this.local(i)) this.schedule();
        if (page.w === w && page.h === h) return;

        page.w = w;
        page.h = h;
        this.relayout();
        this.hooks.measured();
      },
      (e) => {
        node.classList.add('failed');
        node.classList.remove('is-load');
        node.dataset.tip = shownName(page);
        const [why, retry] = this.hooks.failed(e, () => {
          release(node);
          node.classList.replace('failed', 'is-load');
          this.paint();
        });
        node.replaceChildren(why, fileName(page), retry);
      },
      pageKey(book, page),
    );
  }
  paint(): void {
    if (this.halted) return;
    const book = this.book,
      p = this.panes[0];
    const { el, starts, slots } = p,
      H = el.clientHeight,
      base = this.base,
      top = base + el.scrollTop;
    if (!book?.pages.length || !H || (this.single && this.selected < 0)) {
      if (slots.size) this.clear(p);
      for (const z of this.zones) z.hidden = true;
      return;
    }
    this.edgeZones();
    const fold = this.folded,
      hide = fold?.hide,
      n = book.pages.length;
    const skip = (i: number, d: 1 | -1): number => {
      const run = fold && hide?.[i] ? runAt(fold.runs, i) : null;
      return !run ? i : d > 0 ? run[1] : run[0] - 1;
    };
    const paged = this.single;
    const begin = paged ? this.selected : at(starts, top).i,
      end = paged ? this.selected : at(starts, top + H - 1).i;
    const first = this.boxes[begin]?.first ?? begin,
      last = this.boxes[end]?.last ?? end;
    let lo = Math.max(0, skip(first - 1, -1)),
      hi = Math.min(n - 1, skip(last + 1, 1));
    if (paged && this.multiImage) {
      const preload = (d: number, fallback: number) => {
        const near = this.navigate(d);
        if (near < 0) return fallback;
        const pair = beside(this.boxes, near, d),
          next = book.pages[pair];
        const { first, last, axis, w, h } = this.boxes[near]!,
          size = last - first + 2;
        if (
          next &&
          kind(next) === 'image' &&
          !next.w &&
          (size === 2 || size * (axis === 'x' ? w / this.width : h / H) <= 1)
        )
          return pair;
        return d > 0 ? last : first;
      };
      lo = preload(-1, lo);
      hi = preload(1, hi);
    }
    for (const [i, node] of slots)
      if (i < lo || i > hi || hide?.[i]) {
        release(node);
        node.remove();
        slots.delete(i);
      }
    for (let i = lo; i <= hi; i++) {
      if (hide?.[i]) {
        i = skip(i, 1) - 1;
        continue;
      }
      const page = book.pages[i];
      let node = slots.get(i);
      if (!node && this.prepared.has(i)) {
        node = this.prepared.get(i)!;
        this.prepared.delete(i);
        node.dataset.n = String(i + 1);
        p.strip.append(node);
        slots.set(i, node);
      }
      if (!node) {
        node = document.createElement('div') as PageNodeElement;
        node.className = 'page';
        node.dataset.name = page.name;
        node.dataset.n = String(i + 1);
        if (pageKind(page) === 'doc') node.classList.add('doc');
        else if (pageKind(page) === 'image') {
          node.classList.add('is-load');
          const spin = this.hooks.spin?.();
          if (spin) node.append(spin);
        }
        p.strip.append(node);
        slots.set(i, node);
      }
      this.positionNode(node, i, base);
      const kind = pageKind(page);
      if (kind !== 'image') {
        const W = el.clientWidth,
          slot = kind === 'video' ? videoSlot(page, W, H, !!this.fit) : { w: cardWidth(W, H), h: CARD_H };
        node.style.maxWidth = this.single ? '' : slot.w + 'px';
        node.classList.toggle('flush', !this.single && starts[i + 1] - starts[i] < slot.h - 1);
      }
      if (kind === 'doc') {
        this.hooks.doc?.(node, book, page, i >= first && i <= last);
        continue;
      }
      if (kind !== 'image') {
        this.hooks.media?.(node, book, page, kind, i >= first && i <= last);
        continue;
      }
      const size = imageSize(page, this.width, H, this.single);
      const local = this.local(i);
      node.style.maxWidth = this.single
        ? ''
        : this.fit === 'auto'
          ? Math.min(size.w, this.width) + 'px'
          : !this.fit && page.w
            ? page.w + 'px'
            : '';
      if (local || node.classList.contains('pannable')) {
        node.classList.toggle('pannable', !!local);
        directions(node, local && i >= first && i <= last && this.display(i) === 'shown' ? local : null);
      }
      if (local) {
        node.style.setProperty('--image-w', local.axis === 'x' ? local.span + local.max + 'px' : '100%');
        node.style.setProperty('--image-h', local.axis === 'y' ? local.span + local.max + 'px' : '100%');
        node.style.setProperty('--pan-x', (local.axis === 'x' ? -local.offset : 0) + 'px');
        node.style.setProperty('--pan-y', (local.axis === 'y' ? -local.offset : 0) + 'px');
      }
      const ahead = this.up ? i < first : i > last;
      const priority = ahead ? 2 : i < first || i > last ? 4 : 0;
      this.loadImage(node, book, page, i, priority);
    }
  }
}
