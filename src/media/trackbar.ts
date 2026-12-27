import { isAv, pageKind } from '../core/model.ts';
import { icon, make, setIcon, setLabel, say } from '../ui/dom.ts';
import { onNewWindow } from '../ui/newwin.ts';
import { length, sig, has } from '../core/timeline.ts';
import type { Timeline } from '../core/timeline.ts';
import { collectPop, lit } from '../marks/collect.ts';
import type { Book, Page, PageKind } from '../types/model.ts';
import type { Ctx } from '../types/ctx.ts';
import type { MediaHud, MediaPlayer, PlayerControl, PlayerControlState } from './types.ts';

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
const LOOK = {
  bookmark: { icon: 'bookmark-add', label: 'bmAdd' },
  section: { icon: 'bm-section', label: 'rangeMark' },
  origin: { icon: 'book-origin', label: 'originShowAny' },
} as const;
const MARKS = ['bookmark', 'section'] as const;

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
  const P = () => ctx.player;
  const setKey = (b: HTMLElement, key: string): void => {
    if (b.dataset.label != null) b.dataset.label = key;
    setLabel(b, t(key));
  };
  const control = (id: string): PlayerControl | undefined =>
    P()
      ?.controls()
      .find((c) => c.id === id);
  const cell = (id: string, name: string, action: () => void): HTMLButtonElement => {
    const b = make('button', 'cb-btn more-act');
    b.dataset.id = id;
    b.append(icon(name));
    b.addEventListener('click', action);
    return b;
  };
  const makeMark = (id: (typeof MARKS)[number]): HTMLButtonElement => {
    const run = (): void => {
      control(id)?.click?.(file()?.player ?? undefined, P().api, b);
      after?.();
    };
    const b = id === 'bookmark' ? button(id, LOOK[id].icon, LOOK[id].label, run) : cell(id, LOOK[id].icon, run);
    b.dataset.slot = id;
    return b;
  };
  const bookmark = makeMark('bookmark'),
    section = makeMark('section');
  function states(): void {
    const tg = file(),
      p = tg?.player ?? null,
      failed = p?.state === 'failed';
    lit(ctx, buttons.section, tg?.book ?? null);
    originStates(tg);
    for (const id of MARKS) {
      const b = buttons[id],
        c = control(id),
        s: PlayerControlState = (p && c?.state?.(p, P().api, b)) || {};
      b.disabled = !tg || failed || !c || !!s.disabled;
      setIcon(b, s.icon ?? c?.icon ?? LOOK[id].icon);
      setKey(b, s.label ?? LOOK[id].label);
    }
  }
  collectPop(ctx, section, {
    file,
    range: () => ctx.marks.markRange(file()?.player ?? undefined),
    after: () => after?.(),
  });
  const origin = cell('origin', LOOK.origin.icon, () => {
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
      : { shown: false, why: '', label: t(LOOK.origin.label) };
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
  const time = P.timeBox(player, 'deck-time', hud);
  time.size(null);

  function merged(p: MediaPlayer | null): Timeline | null {
    if (!p || player() !== p) return null;
    const tl = M.merge.timelineOf(p);
    return tl?.spans?.length && has(tl, p.book, p.page) ? tl : null;
  }

  let drawn: { p: MediaPlayer | null; tl: Timeline | null; key: string } = { p: null, tl: null, key: '' };
  function progress(): boolean {
    const p = player(),
      text = P.paintBar(seek, p);
    time.text.textContent = text;
    const tl = p ? (seek.axis ?? null) : null;
    if (drawn.p === p && drawn.tl === tl) return false;
    const key = tl ? sig(tl) : '';
    if (drawn.p === p && drawn.key === key) {
      drawn.tl = tl;
      return false;
    }
    drawn = { p, tl, key };
    time.size(tl ? length(tl) : null);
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
