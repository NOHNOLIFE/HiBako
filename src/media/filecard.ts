import { rawMarks } from '../core/markindex.ts';
import { leavePopover } from '../ui/dom.ts';
import { hoverGate } from '../ui/hoverintent.ts';
import type { Book, Page } from '../types/model.ts';
import type { Ctx } from '../types/ctx.ts';
import type { FileCardInfo, FileCardInstance, FileCardResolved, SeekBarParts } from './types.ts';
import { shownName, pageKind, isAvPage, clock } from '../core/model.ts';
import { nameLines } from '../ui/names.ts';
import { EMPTY, ownLine, length, toAxis } from '../core/timeline.ts';

interface MarksLayerElement extends HTMLElement {
  _sig?: string | null;
}
interface CardState {
  el: HTMLElement;
  book: Book;
  page: Page;
  mark: { id: string } | null;
  box: HTMLElement | null;
}
interface LiveCard extends FileCardInstance {
  lang(): void;
  marks(book: Book): void;
}

const $ = <T extends Element>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T | null;

const GAP = 8,
  EDGE = 4,
  TICK = 250;
const isAv = (page: Page | null | undefined): page is Page => !!page && isAvPage(page);

export function install(ctx: Ctx): void {
  const { t, make, icon } = ctx;
  const live = new Set<LiveCard>();
  function instance(): LiveCard {
    let card: HTMLDivElement | null = null,
      head: HTMLDivElement | null = null,
      parts: SeekBarParts | null = null,
      pin: HTMLElement | null = null,
      note: HTMLDivElement | null = null,
      cur: CardState | null = null,
      timer = 0,
      frame = 0;
    function build(): void {
      card = make('div', 'fc surf');
      card.popover = 'manual';
      card.setAttribute('data-float', '');
      card.inert = true;
      card.setAttribute('aria-hidden', 'true');
      head = make('div', 'fc-name');
      parts = ctx.player?.seekBar(() => null) ?? null;
      note = make('div', 'fc-mark');
      card.append(head);
      if (parts) {
        pin = make('i', 'fc-pin');
        parts.bar.append(pin);
        card.append(parts.bar);
      }
      card.append(note);
      document.body.append(card);
    }
    const same = (a: CardState, b: CardState): boolean =>
      a.el === b.el && a.book === b.book && a.page === b.page && (a.mark?.id ?? null) === (b.mark?.id ?? null);
    function show(
      el: HTMLElement | null | undefined,
      info: FileCardInfo | null | undefined,
      box: HTMLElement | null = null,
    ): void {
      if (!el?.isConnected || !info?.book || !isAv(info.page)) return hide();
      const next: CardState = { el, book: info.book, page: info.page, mark: info.mark ?? null, box };
      if (cur && same(cur, next) && card?.matches(':popover-open')) {
        cur.box = box;
        return;
      }
      if (!card) build();
      const c = card!;
      cur = next;
      render(true);
      if (c.matches(':popover-open')) c.hidePopover();
      c.classList.remove('leaving');
      c.showPopover();
      place();
      clearInterval(timer);
      timer = setInterval(tick, TICK);
    }
    function hide(): void {
      cur = null;
      clearInterval(timer);
      timer = 0;
      if (card) leavePopover(card);
    }
    function tick(): void {
      if (!cur) return;
      if (!cur.el.isConnected) return hide();
      render(false);
    }
    function render(full: boolean): void {
      if (!cur || !card || !head || !note) return;
      const { book, page, mark } = cur,
        kind = pageKind(page),
        pos = ctx.player?.position?.(book, page) ?? { t: 0, d: page.d ?? null, playing: false },
        d = pos.d != null && Number.isFinite(pos.d) && pos.d > 0 ? pos.d : null,
        now = Math.max(0, pos.t || 0),
        tl = d ? ownLine(book, page, d) : EMPTY;
      if (full) {
        const name = shownName(page);
        head.replaceChildren(
          nameLines(name.slice(name.lastIndexOf('/') + 1), icon(kind === 'audio' ? 'music' : 'film')),
        );
      }
      card.classList.toggle('playing', !!pos.playing);
      if (parts) {
        parts.bar.hidden = !d;
        if (d) {
          ctx.player.paintLine(parts, tl, book, page, Math.min(d, now));
          if (full || !$<MarksLayerElement>('.mv-marks', parts.bar)?._sig)
            ctx.marks.drawBar(parts.bar, book, page, d, null);
        }
      }
      const bm = mark ? (rawMarks(book).byId.get(mark.id) ?? null) : null,
        at = bm && bm.page === page.name && bm.t != null && Number.isFinite(bm.t) ? bm.t : null;
      if (pin && parts) {
        pin.hidden = at == null || !d;
        if (at != null && d) {
          const L = length(tl);
          pin.style.left = Math.min(100, Math.max(0, L ? ((toAxis(tl, book, page, at) ?? 0) / L) * 100 : 0)) + '%';
        }
        const layer = $<MarksLayerElement>('.mv-marks', parts.bar);
        for (const el of layer?.children ?? [])
          el.classList.toggle(
            'hot',
            !!bm && el.classList.contains('mark') && el instanceof HTMLElement && Number(el.dataset.t) === bm.t,
          );
      }
      note.hidden = at == null;
      if (full && at != null) {
        const name: string = ctx.marks?.name(book, bm) ?? '';
        note.replaceChildren(
          icon('bookmark'),
          make('span', '', t('bmWord') + ' ' + clock(at) + (name ? ' · ' + name : '')),
        );
      }
    }
    function place(): void {
      if (!cur || !card) return;
      const r = cur.el.getBoundingClientRect(),
        W = window.innerWidth,
        H = window.innerHeight;
      if (!cur.el.isConnected || !r.width || r.bottom < 0 || r.top > H || r.right < 0 || r.left > W) {
        return hide();
      }
      const { left, right } = cur.el.closest('.mv-side')?.getBoundingClientRect() ?? r,
        w = card.offsetWidth,
        h = card.offsetHeight,
        midY = r.top + r.height / 2 - h / 2,
        midX = r.left + r.width / 2 - w / 2;
      let x: number, y: number;
      if (right + GAP + w <= W - EDGE) [x, y] = [right + GAP, midY];
      else if (left - GAP - w >= EDGE) [x, y] = [left - GAP - w, midY];
      else if (r.bottom + GAP + h <= H - EDGE) [x, y] = [midX, r.bottom + GAP];
      else [x, y] = [midX, r.top - GAP - h];
      card.style.left = Math.round(Math.min(W - w - EDGE, Math.max(EDGE, x))) + 'px';
      card.style.top = Math.round(Math.min(H - h - EDGE, Math.max(EDGE, y))) + 'px';
    }
    function attach(box: HTMLElement, resolve: (target: Element) => FileCardResolved | null): void {
      let aim: FileCardResolved | null = null;
      const gate = hoverGate(() => show(aim?.el, aim, box)),
        away = (): void => {
          gate.stop();
          if (cur?.box === box) hide();
        };
      box.addEventListener('pointerover', (e) => {
        if (e.pointerType === 'touch') return;
        aim = e.target instanceof Element ? resolve(e.target) : null;
        if (!aim?.el || !isAv(aim.page)) away();
        else if (cur?.box === box) show(aim.el, aim, box);
        else gate.arm(aim.el);
      });
      box.addEventListener('pointerleave', (e) => e.pointerType !== 'touch' && away());
      box.addEventListener('presshold', (e) => {
        const to = e.pointerType === 'touch' && e.target instanceof Element ? resolve(e.target) : null;
        if (to) show(to.el, to, box);
      });
    }
    document.addEventListener('pointerdown', hide, true);
    document.addEventListener(
      'scroll',
      (e) => {
        if (cur?.box && (e.target as Node).contains(cur.el)) hide();
        if (cur && !frame)
          frame = requestAnimationFrame(() => {
            frame = 0;
            place();
          });
      },
      { capture: true, passive: true },
    );
    addEventListener('blur', hide);
    addEventListener('resize', hide);
    const it: LiveCard = {
      attach,
      show: (el, info) => show(el, info),
      hide,
      current: () => cur?.el ?? null,
      lang() {
        if (cur) render(true);
      },
      marks(book) {
        if (cur?.book === book) {
          const l = parts ? $<MarksLayerElement>('.mv-marks', parts.bar) : null;
          if (l) l._sig = null;
          render(true);
        }
      },
    };
    live.add(it);
    return it;
  }
  ctx.on('lang', () => {
    for (const it of live) it.lang();
  });
  ctx.on('marks', (book) => {
    for (const it of live) it.marks(book);
  });
  const main = instance();
  ctx.fileCard = {
    attach: main.attach,
    show: main.show,
    hide: main.hide,
    current: main.current,
  };
}
