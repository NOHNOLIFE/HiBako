import { isAv, pageKind } from '../core/model.ts';
import { icon, make, safe, setIcon, setLabel, say } from '../ui/dom.ts';
import { onNewWindow } from '../ui/newwin.ts';
import { sig, has } from '../core/timeline.ts';
import type { Timeline } from '../core/timeline.ts';
import { collect, collectLook, collectPop, lit } from '../marks/collect.ts';
import type { Book, Page, PageKind } from '../types/model.ts';
import type { Ctx } from '../types/ctx.ts';
import type { MediaHud, MediaPlayer } from './types.ts';

export interface TrackFile {
  book: Book;
  page: Page;
  kind: PageKind;
  player: MediaPlayer | null;
}
export interface MarkKitOptions {
  button(id: string, icon: string, label: string, action: () => void): HTMLButtonElement;
  file(): TrackFile | null;
  after?: (() => void) | null;
}
export interface MarkKitButtons {
  bookmark: HTMLButtonElement;
  section: HTMLButtonElement;
  origin: HTMLButtonElement;
}
export interface MarkKitHandle {
  buttons: MarkKitButtons;
  states(): void;
}

const originOpen = new WeakMap<Element, () => void>();
let originHooked = false;
function wireOriginNewWindow(): void {
  if (originHooked) return;
  originHooked = true;
  onNewWindow((target) => {
    const b = target.closest<HTMLElement>('.tb-origin');
    if (!b || b.dataset.why) return null;
    const run = originOpen.get(b);
    return run ? { el: b, kind: 'window', run } : null;
  });
}

export function markKit(ctx: Ctx, { button, file, after = null }: MarkKitOptions): MarkKitHandle {
  const { t } = ctx;
  const setKey = (b: HTMLElement, key: string): void => {
    if (b.dataset.label != null) b.dataset.label = key;
    setLabel(b, t(key));
  };
  const cell = (id: string, name: string, action: () => void): HTMLButtonElement => {
    const b = make('button', 'cb-btn more-act');
    b.dataset.id = id;
    b.append(icon(name));
    b.addEventListener('click', action);
    return b;
  };
  const player = (): MediaPlayer | undefined => file()?.player ?? undefined,
    pick = { file, range: () => ctx.marks.markRange(player()), after: () => after?.() };
  const makeMark = (id: string, look: { icon: string; label: string }, act: () => unknown): HTMLButtonElement => {
    const b = button(id, look.icon, look.label, () => {
      void safe(act)();
      after?.();
    });
    b.dataset.slot = id;
    return b;
  };
  const bookmark = makeMark('bookmark', { icon: 'bookmark-add', label: 'bmAdd' }, () => ctx.marks.add(player())),
    section = makeMark('section', collectLook(ctx, pick), () => collect(ctx, pick));
  function states(): void {
    const tg = file(),
      look = collectLook(ctx, pick);
    lit(ctx, section, tg?.book ?? null);
    originStates(tg);
    bookmark.disabled = section.disabled = !tg || tg.player?.state === 'failed';
    setIcon(section, look.icon);
    setKey(section, look.label);
    setKey(bookmark, 'bmAdd');
  }
  collectPop(ctx, section, pick);
  const origin = cell('origin', 'book-origin', () => {
    if (origin.dataset.why) return say(origin.dataset.why);
    const f = file();
    if (f) ctx.marks.showOrigin(f.book, f.page, f.player ?? undefined);
    after?.();
  });
  origin.classList.add('tb-origin');
  origin.dataset.slot = 'origin';
  origin.hidden = true;
  wireOriginNewWindow();
  originOpen.set(origin, () => {
    if (origin.dataset.why) return;
    const f = file();
    if (!f) return;
    const o = ctx.virtual.is(f.book) ? ctx.virtual.originOf(f.book, f.page) : null;
    if (!o) return;
    const t = isAv(pageKind(f.page))
      ? f.player
        ? ctx.player.api.time(f.player) || 0
        : (ctx.player.position(f.book, f.page)?.t ?? 0)
      : undefined;
    ctx.openWindow({
      book: o.book.id,
      page: t != null ? { name: o.page.name, t } : { name: o.page.name, f: 0.5 },
      shelve: true,
    });
  });
  const buttons: MarkKitButtons = { bookmark, section, origin };
  function originStates(tg: TrackFile | null): void {
    const look: { shown: boolean; why: string; label: string } = tg
      ? ctx.marks.originLook(tg.book, tg.page)
      : { shown: false, why: '', label: t('originShowAny') };
    origin.hidden = !look.shown;
    if (look.why) {
      origin.dataset.why = look.why;
      origin.setAttribute('aria-disabled', 'true');
    } else {
      delete origin.dataset.why;
      origin.removeAttribute('aria-disabled');
    }
    setLabel(origin, look.label);
  }
  return { buttons, states };
}

export function trackBar(ctx: Ctx, hud: MediaHud) {
  const { t, player: P, media: M } = ctx;
  const player = () => M.track();
  const seek = P.seekBar(player);
  seek.line = merged;
  seek.jump = (span, s) => M.merge.seek(span, s);
  const time = P.timeBox(player, hud);

  function merged(p: MediaPlayer | null): Timeline | null {
    if (!p || player() !== p) return null;
    const tl = M.merge.timelineOf(p);
    return tl?.spans?.length && has(tl, p.book, p.page) ? tl : null;
  }

  let drawn: { p: MediaPlayer | null; tl: Timeline | null; key: string } = { p: null, tl: null, key: '' };
  function progress(): boolean {
    const p = player();
    P.paintBar(seek, p);
    time.paint(seek.left);
    const tl = p ? (seek.axis ?? null) : null;
    if (drawn.p === p && drawn.tl === tl) return false;
    const key = tl ? sig(tl) : '';
    if (drawn.p === p && drawn.key === key) {
      drawn.tl = tl;
      return false;
    }
    drawn = { p, tl, key };
    marks();
    return true;
  }
  function marks(book: Book | null = null): void {
    const p = player();
    if (book && p?.book !== book && !seek.axis?.spans?.some((s) => s.book === book)) return;
    P.drawMarks!(seek.bar, p, merged(p), (s, f) => {
      if (!p) return;
      if (!f || (f.page === p.page && f.book === p.book)) return P.api.seek(p, s);
      const span = seek.axis?.spans?.find((x) => x.page === f.page && x.book === f.book && s >= x.a && s <= x.b);
      if (span) M.merge.seek(span, s);
    });
  }
  function lang(): void {
    seek.bar.setAttribute('aria-label', t('mvSeek'));
    time.labels();
  }
  return { seek, time, progress, marks, lang };
}
