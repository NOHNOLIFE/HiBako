import { avOf, pageKind } from '../core/model.ts';
import { prefix } from '../core/prefs.ts';
import { lastState, usableRect, nearRect, sameRect, smallStage, STAGES, videoStage } from '../core/deck.ts';
import { subsOf } from '../core/sidecars.ts';
import { lastTrack } from '../core/lastseen.ts';
import { isFrozen, storage } from '../core/store.ts';
import { originOf } from '../core/virtual.ts';
import { install as viewer } from './deckview.ts';
import type { Ctx } from '../types/ctx.ts';
import type { WindowHost } from '../types/platform.ts';
import type { Stage, WindowRect, WindowSize } from '../types/prefs.ts';
import type { Page } from '../types/model.ts';
import type { DeckEnterOptions, DeckFile, DeckFrame, DeckOpenOptions, DeckViewHandle, MediaFileRef } from './types.ts';
import { fitRect } from '../ui/cue.ts';
import { openPopovers } from '../ui/noticelayer.ts';
import { frameFor } from '../ui/winsize.ts';

const LAST = prefix + 'deckLast',
  SAVE_AFTER = 500,
  SETTLE = 300;

const realFrame = ({ can, rect, apply, chrome }: WindowHost['frame']): DeckFrame => ({ can, rect, apply, chrome });
function remembered() {
  try {
    return lastState(JSON.parse(storage().kv.get(LAST) ?? 'null'));
  } catch {
    return null;
  }
}
interface Waiting {
  page: Page;
  small: boolean;
  at: WindowRect | null;
}
export function install(ctx: Ctx): void {
  const mount = viewer(ctx);
  const P: {
    view: DeckViewHandle | null;
    frame: WindowRect | null;
    focus: Element | null;
    saving: number;
    waiting: Waiting | null;
  } = { view: null, frame: null, focus: null, saving: 0, waiting: null };
  const layer = ctx.make('div');
  layer.id = 'deckLayer';
  layer.hidden = true;
  document.body.append(layer);
  const Q = () => ctx.media.queue,
    stage = () => ctx.media.stage,
    frame = () => ctx.deck.frame;
  ctx.deck = {
    get on() {
      return !!P.view;
    },
    enter,
    exit,
    open,
    play,
    stage: stageOf,
    spot,
    frame: realFrame(ctx.host.windows.frame),
  };

  function videoSize({ book, page }: MediaFileRef): WindowSize | null {
    const el = ctx.player.list().find((p) => p.book === book && p.page === page)?.el;
    if (el instanceof HTMLVideoElement && el.videoWidth) return { width: el.videoWidth, height: el.videoHeight };
    return page.w && page.h ? { width: page.w, height: page.h } : null;
  }
  function spot(file: MediaFileRef): DOMRect | null {
    const p = ctx.media.track(),
      box = P.view?.screen.parentElement;
    if (!box || p?.book !== file.book || p.page !== file.page) return null;
    const r = box.getBoundingClientRect(),
      size = pageKind(file.page) === 'video' && videoSize(file);
    return size ? fitRect(r, size.width, size.height) : r;
  }
  const shownFile = (): MediaFileRef | null =>
    Q().track() ??
    Q()
      .items()
      .find((it) => !it.filtered) ??
    null;
  function stageOf(file: MediaFileRef | null = shownFile()): Stage {
    if (file && pageKind(file.page) === 'video') return videoStage(videoSize(file));
    return file && ctx.get('subs') !== false && subsOf(file.page).length ? STAGES.subs : STAGES.audio;
  }
  function fit(base: WindowRect, file: MediaFileRef | null, small: boolean): void {
    P.waiting = null;
    if (!P.view) return;
    const f = file ?? shownFile(),
      stage = stageOf(f),
      to = frameFor(ctx, 'player', small ? smallStage(stage) : stage, base);
    if (!sameRect(to, frame().rect())) frame().apply(to);
    if (!f || pageKind(f.page) !== 'video' || videoSize(f)) return;
    const wait: Waiting = { page: f.page, small, at: null };
    P.waiting = wait;
    setTimeout(() => (wait.at = frame().rect()), SETTLE);
  }
  layer.addEventListener(
    'loadedmetadata',
    (e) => {
      const w = P.waiting,
        tr = w && Q().track();
      if (!w || !tr || tr.page !== w.page || !(e.target instanceof HTMLVideoElement) || !frame().can()) return;
      const cur = frame().rect();
      P.waiting = null;
      if (!w.at || nearRect(w.at, cur)) fit(cur, tr, w.small);
    },
    true,
  );

  function open(file?: DeckFile | null, opts?: DeckOpenOptions): void {
    const kind = file?.page ? (file.kind ?? pageKind(file.page)) : null;
    if (file && (kind === 'video' || kind === 'audio')) {
      const tr = Q().track(),
        same = !!tr && tr.book === file.book && tr.page === file.page,
        p = ctx.player.list().find((x) => x.book === file.book && x.page === file.page) ?? null,
        curT = p ? ctx.player.api.time(p) : ctx.player.position(file.book, file.page)?.t;
      if (opts?.pause && same && Q().playing()) Q().toggle();
      ctx.openWindow({
        book: file.book.id,
        deck: {
          book: file.book.id,
          page: file.page.name,
          ...(typeof curT === 'number' && Number.isFinite(curT) && curT > 0 ? { t: curT } : {}),
          play: true,
        },
      });
      return;
    }
    ctx.openWindow({ deck: {} });
  }
  function startOn(file: MediaFileRef, time?: number): void {
    const tr = Q().track();
    if (!tr || tr.book !== file.book || tr.page !== file.page)
      Q().play({ book: file.book, page: file.page }, time != null ? { time } : undefined);
    else if (!Q().playing()) Q().toggle();
  }
  function play(file?: MediaFileRef | null): void {
    const kind = file?.page && pageKind(file.page);
    if (!file || (kind !== 'video' && kind !== 'audio')) return;
    if (P.view) startOn(file);
    else enter(file);
  }

  function enter(file: DeckFile | null = null, opts?: DeckEnterOptions): void {
    if (ctx.doc.on) return;
    if (P.view) {
      if (file) startOn(file, opts?.time);
      return;
    }
    const last = file || opts || Q().track() ? null : (lastTrack(ctx) ?? offered());
    ctx.media.run.handover();
    if (ctx.transport.running) ctx.transport.stop();
    ctx.flush();
    for (const el of openPopovers(document)) {
      try {
        el.hidePopover();
      } catch {}
    }
    P.focus = document.activeElement;
    const can = frame().can();
    layer.hidden = false;
    ctx.view.pause();
    try {
      P.view = mount(layer, can);
    } finally {
      layer.hidden = !P.view;
    }
    stage().take(P.view.screen);
    if (file) {
      if (opts?.paused) Q().resume(file, opts.time);
      else startOn(file, opts?.time);
    } else if (last) void recall(last);
    P.frame = opts?.cold ? (remembered()?.frame ?? null) : null;
    if (can && (opts?.newWindow || P.frame)) fit(P.frame ?? frame().rect(), file, !P.frame);
    window.addEventListener('resize', onResize);
    keepLast();
    changed();
  }

  function offered(): MediaFileRef | null {
    const book = ctx.current;
    if (!book || Q().items().length) return null;
    const i = avOf(book).find((i) => ctx.media.run.playable(book.pages[i]));
    return ctx.media.here() ?? (i == null ? null : { book, page: book.pages[i] });
  }
  async function recall(file: MediaFileRef): Promise<void> {
    const source = originOf(file.book, file.page)?.book;
    if (source && ctx.packPass.pending(source) && !(await ctx.packPass.unlock(source))) return;
    if (P.view && !Q().track()) Q().resume(file);
  }

  function exit(): void {
    const view = P.view;
    if (!view) return;
    P.view = null;
    window.removeEventListener('resize', onResize);
    clearTimeout(P.saving);
    P.saving = 0;
    P.frame = null;
    P.waiting = null;
    view.destroy();
    stage().drop();
    layer.hidden = true;
    ctx.route.sync();
    const back = P.focus;
    P.focus = null;
    if (back instanceof HTMLElement && back.isConnected && back !== document.body) back.focus({ preventScroll: true });
    else ctx.main.focus({ preventScroll: true });
    keepLast();
    changed();
  }

  function keepLast(leaving = false): void {
    if (isFrozen() || (!leaving && !document.hasFocus()) || ctx.doc.on) return;
    try {
      if (!P.view) {
        storage().kv.remove(LAST);
        return;
      }
      if (frame().can()) {
        const now = frame().rect();
        if (usableRect(now)) P.frame = now;
      }
      storage().kv.set(LAST, JSON.stringify({ frame: P.frame }));
    } catch {}
  }

  function onResize(): void {
    clearTimeout(P.saving);
    P.saving = setTimeout(save, SAVE_AFTER);
  }
  function save(): void {
    P.saving = 0;
    keepLast();
  }
  window.addEventListener('blur', () => {
    if (P.view) keepLast(true);
  });
  window.addEventListener('focus', () => {
    if (P.view) keepLast();
  });
  ctx.host.windows.onPageHide(save);

  function changed(): void {
    ctx.emit('media', 'deck');
    ctx.player.refresh();
  }
  ctx.route.on((page) => {
    if (page === 'player' || !P.view) return;
    P.waiting = null;
    for (const el of openPopovers(layer)) el.hidePopover();
  });
  ctx.on('media', (key) => {
    if (key === 'display') ctx.player.refresh();
  });
}
