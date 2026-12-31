import type { Ctx } from '../types/ctx.ts';
import type { Book, Page } from '../types/model.ts';
import type { DocHandle, DocItem } from '../types/doc.ts';
import type { DocFacts, DocView } from './types.ts';
import { books } from '../core/books.ts';
import { LEADINGS, docLeft, encOf, leadingOf, markAt, scrollRatio, withEnc, zoomRange } from '../core/docreader.ts';
import type { DocLeading } from '../types/prefs.ts';
import { pageNumber } from '../core/pageindex.ts';
import { docKind, shownName } from '../core/model.ts';
import { t } from '../core/locale.ts';
import { clipRect, showCue } from '../ui/cue.ts';
import { make, openDialog, say, sayKey } from '../ui/dom.ts';
import { fileName, nameLines } from '../ui/names.ts';
import { tap } from '../ui/dragscroll.ts';
import { pullTurn, turnCue } from '../ui/turncue.ts';
import type { TurnCue } from '../ui/turncue.ts';
import { slopOf } from '../core/press.ts';
import { spinner } from '../ui/spinner.ts';
import { openPdf } from './pdf.ts';
import { openText } from './text.ts';
import { askPassword, grantAccess, readDoc, TooLarge } from './load.ts';
import { motion } from './autoscroll.ts';
import type { Motion } from './autoscroll.ts';
import { lastAt, progress } from './progress.ts';
import { isFrozen } from '../core/store.ts';

const TELL = 250,
  LANDED = 2000,
  PDF_KEEP = 30_000,
  NONE: DocFacts = { text: '', left: '', ratio: 0 };

export type LoadSource = 'restore' | 'open' | 'auto';

export interface StageHooks {
  changed(): void;
  sync(): void;
  moved(text: string, ratio: number): void;
  scrolled(): void;
  leaving(): void;
  shown(book: Book, page: Page, auto: boolean): void;
}
export interface Stage extends DocView {
  readonly el: HTMLElement;
  readonly content: HTMLElement;
  readonly motion: Motion;
  readonly selecting: boolean;
  readonly dark: boolean;
  setDark(on: boolean): void;
  setSelecting(on: boolean): void;
  toggleAuto(keyed?: boolean): void;
  turn(d: 1 | -1): void;
  toEdge(end: boolean): void;
  seek(ratio: number, drag?: boolean): void;
  land(ratio: number): void;
  setZoom(value: number): void;
  setLeading(value: DocLeading): void;
  setEncoding(value: string): void;
  load(book: Book, i: number, at: number | undefined, auto: boolean, source: LoadSource, back?: boolean): Promise<void>;
  clear(key?: string): void;
  check(): void;
  report(): void;
  relabel(): void;
  reclaim(): void;
  leave(): void;
  away(): void;
  back(): void;
}

export function stage(ctx: Ctx, layer: HTMLElement, hooks: StageHooks): Stage {
  const el = make('div', 'dr-view'),
    content = make('div', 'dr-stage'),
    state = make('div', 'dr-state');
  el.append(content, state);

  let book: Book | null = null,
    page: Page | null = null,
    handle: DocHandle | null = null,
    scroller = make('div', 'dr-scroll'),
    untap: (() => void) | null = null,
    selecting = false,
    opening: AbortController | null = null,
    extent = '',
    frame = 0,
    told = 0,
    late = 0,
    idle = 0,
    wanted: number | undefined,
    facts = NONE,
    waiting: ((h: DocHandle) => void)[] = [],
    note: { key: string; action?: [label: string, run: () => void] } | null = null;
  const known = new Map<string, DocFacts>(),
    passwords = new Map<string, string>();
  const docId = (): string => book!.id + '/' + page!.name;
  const usable = (): boolean => !!page && !note;
  const format = () => (page && docKind(page) === 'pdf' ? 'pdf' : 'text');
  const whenReady: DocView['whenReady'] = (run) => {
    if (handle) run(handle);
    else if (usable()) waiting.push(run);
  };

  const here = (): number => handle?.locate(scroller.scrollTop) ?? 0;
  function row(y?: number): number {
    const r = scroller.getBoundingClientRect(),
      inside = y == null ? r.height / 2 : Math.min(r.height, Math.max(0, y - r.top));
    return page && handle ? markAt(page, handle.rowAt(scroller.scrollTop + inside)) : 0;
  }
  const spot = (at: number): DOMRect | null => {
    const r = handle?.spot(at);
    return r ? clipRect(r, scroller.getBoundingClientRect()) : null;
  };
  function landed(at: number): void {
    const h = handle;
    showCue(() => (handle === h ? spot(at) : null), { flash: LANDED });
  }
  const middle = (h: DocHandle): number | undefined => (h.format === 'pdf' ? undefined : 0.5);
  const lift = (h: DocHandle, depth?: number): number =>
    depth == null ? 0 : depth * scroller.clientHeight - (h.line ?? 0) / 2;
  const range = (): number => scroller.scrollHeight - scroller.clientHeight;
  const rest = (h: DocHandle, top: number, depth?: number): number =>
    Math.max(0, Math.min(Math.ceil(top - lift(h, depth)), range()));
  function takeOver(): void {
    run.halt();
    run.yield();
  }
  function position(h: DocHandle, at: number, depth?: number): void {
    for (let k = depth == null ? 1 : 2; k > 0; k--) {
      scroller.scrollTop = Math.ceil(h.prepareJump(at) - lift(h, depth) - 1e-6);
      h.update();
    }
    saved.corrected();
  }
  const jump: DocView['jump'] = (at, how = 'page') =>
    whenReady((h) => go(at, how === 'restore' ? how : 'jump', how === 'mark' ? middle(h) : undefined));
  function go(at: number, source: 'jump' | 'seek' | 'restore', depth?: number): void {
    const h = handle;
    if (!h) return;
    let version = -1,
      top: number | null = null;
    const target = () => {
      if (version !== h.geometryVersion) {
        version = h.geometryVersion;
        top = h.jumpTop ? h.jumpTop(at) : h.projection()(at);
      }
      return top == null ? scroller.scrollTop : rest(h, top, depth);
    };
    run.locate(
      target,
      () => {
        position(h, at, depth);
        if (source !== 'restore') saved.record(source);
        report();
        hooks.scrolled();
        if (source === 'jump' && depth != null) landed(at);
      },
      source === 'restore',
    );
  }
  const land = (ratio: number): void =>
    whenReady((h) => {
      if (ratio > 0 && ratio < 1) go(h.rowAt(ratio * scroller.scrollHeight), 'seek', ratio);
      else seek(ratio);
    });
  function seek(ratio: number, drag = false, source: 'seek' | 'jump' = 'seek') {
    if (!handle) return;
    const to = () => ratio * range();
    run.locate(
      to,
      () => {
        scroller.scrollTop = to();
        handle?.update();
        if (ratio === 1) scroller.scrollTop = to();
        saved.record(source);
        report();
      },
      drag,
    );
  }
  function keepPlace(change: () => void): void {
    if (!handle) return;
    saved.sample();
    const at = here();
    if (run.goal == null) run.halt();
    change();
    position(handle, at);
  }
  const measure = (): string => scroller.clientWidth + getComputedStyle(scroller).getPropertyValue('--read-head');
  const focus = (): void => scroller.focus({ preventScroll: true });
  const reclaim = (): void => {
    if (!openDialog() && !document.activeElement?.closest('#docReader, .dr-menu')) focus();
  };
  function report(): void {
    if (handle) {
      const ratio = scrollRatio(scroller.scrollTop, range()),
        { size, encoding } = handle,
        count = handle.pages?.count,
        pdf = handle.format === 'pdf',
        at = ratio === 1 ? (pdf ? (count ?? 1) - 1 : (size ?? 0)) : here(),
        left = docLeft(at, (pdf ? count : size) ?? 0, pdf);
      facts = { text: handle.label(at), left, ratio, count, size, encoding: encoding?.value };
      known.set(docId(), facts);
    }
    hooks.moved(facts.text, facts.ratio);
  }

  function neighbor(d: 1 | -1): DocItem | null {
    if (!book || !page) return null;
    const { prev, next } = ctx.doc.list.neighbors(book, page);
    return d > 0 ? next : prev;
  }
  function advance(d: 1 | -1, source: 'open' | 'auto') {
    const candidate = neighbor(d),
      to = candidate && ctx.doc.list.live(candidate);
    if (!to) return false;
    const auto = source === 'auto';
    void load(to.book, to.i, auto ? 0 : undefined, auto, source, d < 0);
    return true;
  }

  const run = motion({
    scroller: () => scroller,
    ready: () => !!handle,
    prepare: (from, to) => handle?.prepareView?.(from, to) ?? true,
    update: () => handle?.update(),
    rate: () => ctx.transport.scrollRate,
    next: () => advance(1, 'auto'),
    changed(on) {
      ctx.host.system.keepAwake(on);
      if (late) {
        saved.sample();
        tell();
      }
      hooks.sync();
    },
    cue,
  });
  function cue(d: 1 | -1): TurnCue {
    const cur = page,
      to = neighbor(d);
    return turnCue(
      d,
      to && {
        cover: (el) => ctx.pic.show(el, to.book, to.page),
        name: (el) => el.replaceChildren(fileName(to.page, nameLines)),
      },
      t(d > 0 ? 'drNoNext' : 'drNoPrev'),
      () => advance(d, 'open'),
      () => cur === page && neighbor(d)?.book === to?.book && neighbor(d)?.page === to?.page,
    );
  }
  pullTurn(content, {
    start: (el) => (handle && scroller.contains(el) ? { top: scroller.scrollTop, max: range } : null),
    cue,
  });
  for (const type of ['pointerup', 'pointercancel'] as const) addEventListener(type, () => run.press(false));
  document.addEventListener('visibilitychange', () => document.hidden && run.release());

  const dark = (): boolean => ctx.get('docDark') !== false;
  function paint(): void {
    layer.dataset.theme = dark() ? 'dark' : 'light';
    handle?.invert?.set(dark());
    hooks.sync();
  }

  function message(key: string, action?: [label: string, run: () => void]): void {
    note = { key, action };
    const text = make('p', '', t(key));
    state.replaceChildren(text);
    if (action) {
      const b = make('button', 'primary', t(action[0]));
      b.onclick = () => action[1]();
      state.append(b);
    }
    state.hidden = false;
  }
  function drop(): void {
    layer.querySelector<HTMLInputElement>('input.dr-rename')?.blur();
    saved.flush();
    opening?.abort();
    opening = null;
    waiting = [];
    clearTimeout(idle);
    idle = 0;
    resized.disconnect();
    cancelAnimationFrame(frame);
    clearTimeout(late);
    frame = late = 0;
    run.release();
    run.halt();
    untap?.();
    untap = null;
    hooks.leaving();
    const h = handle;
    handle = null;
    h?.destroy();
    content.replaceChildren();
  }
  function park(): void {
    if (!usable() || !(handle || opening)) return;
    if (handle) wanted = here();
    drop();
    run.stop();
    hooks.changed();
  }
  const resized = new ResizeObserver(() => {
    if (!handle || !scroller.clientWidth) return;
    const now = measure();
    if (now === extent) {
      handle.update();
      saved.corrected();
      return report();
    }
    extent = now;
    keepPlace(() => handle!.layout());
    report();
  });
  function tell(): void {
    clearTimeout(late);
    late = 0;
    told = performance.now();
    if (!handle) return;
    if (run.on) saved.sample();
    saved.corrected();
    report();
    if (!run.on) hooks.scrolled();
  }
  function newScroller(): HTMLDivElement {
    const box = make('div', 'dr-scroll');
    box.tabIndex = 0;
    box.toggleAttribute('data-nodrag', selecting);
    box.addEventListener(
      'scroll',
      () => {
        if (box !== scroller || !handle) return;
        if (!run.on) saved.sample();
        frame ||= requestAnimationFrame(() => {
          frame = 0;
          if (!handle || box !== scroller) return;
          if (!run.on) saved.sample();
          handle.update();
          if (!run.on || performance.now() - told > TELL) tell();
          else late ||= window.setTimeout(tell, TELL);
        });
      },
      { passive: true },
    );
    box.addEventListener('wheel', takeOver, { passive: true });
    let x = 0,
      y = 0;
    box.addEventListener('pointerdown', (e) => {
      x = e.clientX;
      y = e.clientY;
      run.release();
      if (selecting || e.button !== 0 || (e.target instanceof Element && e.target.closest('a,button,input')))
        run.halt();
      run.press(true);
    });
    box.addEventListener('pointermove', (e) => {
      if (e.buttons && Math.max(Math.abs(e.clientX - x), Math.abs(e.clientY - y)) > slopOf(e.pointerType)) run.halt();
    });
    box.addEventListener('pointercancel', takeOver);
    untap = tap(box, (e, down) => {
      if (selecting || !handle || (e.target instanceof Element && e.target.closest('a,button,input'))) return;
      const r = box.getBoundingClientRect();
      run.screen(down.clientX < r.left + r.width / 2 ? -1 : 1);
    });
    return box;
  }

  const load: Stage['load'] = async (b, i, at, auto, source, back = false) => {
    const p = b.pages[i],
      kind = p && docKind(p);
    if (!kind) return;
    drop();
    wanted = at ?? (b === book && p === page ? wanted : undefined);
    if (source !== 'auto') run.stop();
    const ctl = (opening = new AbortController());
    book = b;
    page = p;
    facts = known.get(docId()) ?? NONE;
    layer.dataset.format = kind === 'pdf' ? 'pdf' : 'text';
    note = null;
    scroller = newScroller();
    const body = make('div', 'dr-content');
    scroller.append(body);
    content.append(scroller);
    state.replaceChildren(spinner({ text: t('drReader') }));
    state.hidden = false;
    hooks.changed();
    hooks.shown(b, p, auto);
    const retry = (): void => {
        const now = books.get(b.id) === b ? pageNumber(b, p.name) : -1;
        if (now < 0) clear('missing');
        else void load(b, now, at, auto, source, back);
      },
      fail = (key: string, action?: [string, () => void]): void => {
        run.stop();
        facts = NONE;
        message(key, action);
        hooks.sync();
      };
    const id = docId();
    try {
      const locked = ctx.packPass.pending(b) && !(await ctx.packPass.unlock(b, true));
      ctl.signal.throwIfAborted();
      if (locked) return fail('drLocked', ['mvRetry', retry]);
      const input = await readDoc(ctx, b, p, kind, ctl.signal);
      const name = shownName(p);
      const next = await (kind === 'pdf' ? openPdf : openText)(input, {
        scroller,
        content: body,
        invert: dark(),
        leading: kind === 'text' ? LEADINGS[leadingOf(ctx.get('docLeading'))] : undefined,
        onGeometry() {
          if (!ctl.signal.aborted && handle) {
            saved.corrected();
            report();
          }
        },
        decode: {
          encoding: encOf(b, p),
          lang: ctx.lang,
          locales: ctx.host.system.languages(),
        },
        async password(wrong) {
          const was = wrong ? undefined : passwords.get(id);
          if (was != null) return was;
          const typed = await askPassword(layer, name.slice(name.lastIndexOf('/') + 1), wrong, ctl.signal);
          if (typed != null) passwords.set(id, typed);
          return typed;
        },
        onError() {
          if (!ctl.signal.aborted) say(t('drReadFail'), 8000);
        },
      });
      if (ctl.signal.aborted) return next.destroy();
      handle = next;
      state.hidden = true;
      state.replaceChildren();
      const zoom = ctx.get('docZoom')?.[next.format];
      if (zoom && zoom !== 1) next.setZoom(zoom);
      const last = lastAt(b, p.name),
        top = source === 'open' && !back && (next.short || last.r === 1),
        start = wanted ?? (top ? 0 : last.at),
        depth = source === 'open' && at != null ? middle(next) : undefined;
      if (start > 0) position(next, start, depth);
      else next.update();
      saved.corrected();
      extent = measure();
      resized.observe(scroller);
      paint();
      hooks.changed();
      if (source !== 'restore') saved.record(source, at === undefined ? start : here());
      reclaim();
      if (depth != null) landed(start);
      for (const run of waiting.splice(0)) run(next);
    } catch (e) {
      if (ctl.signal.aborted) return;
      const err = (e as { name?: string } | null)?.name;
      if (e instanceof TooLarge) return fail('drTooLarge');
      if (err === 'AbortError') return fail('drNeedPass', ['mvRetry', retry]);
      console.warn(e);
      if (err === 'NotAllowedError') return fail('missing', ['allow', () => void grantAccess(b, p).then(retry)]);
      fail(err === 'NotFoundError' || err === 'NotReadableError' ? 'missing' : 'drBadFile', ['mvRetry', retry]);
    }
  };
  function clear(key = 'drNoDoc'): void {
    drop();
    run.stop();
    book = page = null;
    facts = NONE;
    message(key, ['viewShelf', () => ctx.actions.shelf()]);
    hooks.changed();
  }
  function select(on: boolean): void {
    selecting = on;
    layer.classList.toggle('selecting', on);
    scroller.toggleAttribute('data-nodrag', on);
    if (!on) getSelection()?.removeAllRanges();
  }

  const api: Stage = {
    el,
    content,
    motion: run,
    get book() {
      return book;
    },
    get page() {
      return page;
    },
    get handle() {
      return handle;
    },
    get usable() {
      return usable();
    },
    get format() {
      return format();
    },
    get zoom() {
      return handle?.zoom ?? ctx.get('docZoom')?.[format()] ?? 1;
    },
    get facts() {
      return facts;
    },
    whenReady,
    get scroller() {
      return scroller;
    },
    get selecting() {
      return selecting;
    },
    get dark() {
      return dark();
    },
    here,
    row,
    spot,
    markRatio: (at, top) => (handle ? scrollRatio(rest(handle, top, middle(handle)), range()) : 0),
    get goal() {
      return run.goal;
    },
    jump,
    focus,
    reclaim,
    open(b, i, at) {
      void load(b, i, at, false, 'open');
      reclaim();
    },
    load,
    clear,
    report,
    setDark(on) {
      ctx.put('docDark', on);
      paint();
    },
    setSelecting(on) {
      select(on);
      sayKey(on ? 'drSelectOn' : 'drSelectOff');
      hooks.sync();
    },
    toggleAuto(keyed = false) {
      if (run.on) {
        if (keyed) say('');
        return run.stop();
      }
      whenReady(() => {
        if (run.on) return run.stop();
        run.halt();
        run.start();
        if (keyed) sayKey('autoHint');
      });
    },
    turn(d) {
      if (!advance(d, 'open')) sayKey(d > 0 ? 'drNoNext' : 'drNoPrev');
    },
    toEdge: (end) => whenReady(() => seek(end ? 1 : 0, false, 'jump')),
    seek,
    land,
    setZoom(v) {
      if (!usable()) return;
      const [min, max] = zoomRange(format()),
        to = Math.min(max, Math.max(min, v));
      ctx.put('docZoom', { ...ctx.get('docZoom'), [format()]: to });
      whenReady((h) => keepPlace(() => h.setZoom(to)));
      hooks.sync();
    },
    setLeading(value) {
      ctx.put('docLeading', value);
      whenReady(({ leading }) => leading && keepPlace(() => leading.set(LEADINGS[value])));
      hooks.sync();
    },
    async setEncoding(value) {
      if (!handle) return whenReady(() => void api.setEncoding(value));
      if (!handle.encoding || !book || !page || isFrozen() || books.get(book.id) !== book) return;
      const target = book,
        h = handle,
        encoding = handle.encoding,
        previous = encoding.value,
        before = book.encPick;
      saved.sample();
      encoding.set(value);
      saved.corrected();
      const draft = (target.encPick = withEnc(before, page.name, encoding.value));
      focus();
      hooks.sync();
      const [result] = await ctx.persistFields([target], ['encPick']);
      if (result.ok || target.encPick !== draft || books.get(target.id) !== target) return;
      target.encPick = before;
      if (handle !== h) return;
      encoding.set(previous);
      saved.corrected();
      hooks.sync();
    },
    check() {
      if (!book || !page || ctx.expired(book)) return;
      if (books.get(book.id) !== book) return clear();
      const now = book.pages[pageNumber(book, page.name)];
      if (!now) return clear('missing');
      page = now;
      hooks.changed();
    },
    relabel() {
      if (note) message(note.key, note.action);
    },
    leave() {
      run.stop();
      run.release();
      saved.flush();
      select(false);
    },
    away() {
      if (!handle) park();
      else if (handle.format === 'pdf') idle ||= setTimeout(park, PDF_KEEP);
    },
    back() {
      clearTimeout(idle);
      idle = 0;
      if (book && page && usable() && !handle && !opening)
        void load(book, pageNumber(book, page.name), undefined, false, 'restore');
    },
  };
  const saved = progress(api, () => run.on);
  layer.dataset.theme = dark() ? 'dark' : 'light';
  return api;
}
