import type { Ctx } from '../types/ctx.ts';
import type { Book, Page } from '../types/model.ts';
import type { FileRef } from '../types/panes.ts';
import type { RowView } from '../types/prefs.ts';
import { isLong } from '../core/imagecrop.ts';
import { kindIcon, pageKind, shownName, stem } from '../core/model.ts';
import { fileChip } from '../media/art.ts';
import { icon, make } from '../ui/dom.ts';
import { itemRow, rowText } from '../ui/itemrow.ts';
import { chip, layer, nameBar, setBad, setLoad, slot, tileRoot } from '../ui/tilekit.ts';

export interface FileItem {
  book: Book;
  page: Page;
}
type FileEl = HTMLElement & { _bk?: HTMLElement | null; _mk?: string };
export interface FileTiles {
  build(it: FileItem, row: RowView | null): HTMLElement;
  sync(el: HTMLElement, it: FileItem, o: { i: number; n?: number; sub?: string; tag?: string }): void;
  load(el: HTMLElement, it: FileItem, away: number, resized: () => void): void;
  drop(el: HTMLElement): void;
  ratio(it: FileItem): number;
  measure(items: readonly FileItem[]): Promise<boolean>;
  pending(it: FileItem): boolean;
  detail(it: FileItem): FileRef | null;
}
const KIND_LABEL = { video: 'kindVideo', audio: 'kindAudio', doc: 'kindDoc' } as const;
export const baseName = (page: Page): string => shownName(page).split('/').pop()!;

function longMark(el: HTMLElement, { w = 0, h = 0 }: Page): void {
  const iconId = isLong(w, h) ? (h > w ? 'long-y' : 'long-x') : '',
    ui = layer(el),
    old = ui.querySelector<HTMLElement>(':scope > .t-long');
  if ((old?.dataset.id ?? '') === iconId) return;
  old?.remove();
  if (!iconId) return;
  const mark = chip(iconId, null);
  mark.classList.add('t-long');
  mark.dataset.id = iconId;
  ui.append(mark);
}

export function fileTiles(ctx: Ctx): FileTiles {
  let measured = 0;
  function relay(book: Book): void {
    if (book !== ctx.current) return;
    measured ||= requestAnimationFrame(() => {
      measured = 0;
      ctx.view.relayout();
      ctx.view.hooks.measured?.();
    });
  }
  return {
    build({ page }, row) {
      const kind = pageKind(page),
        el = make('div', 'fi') as FileEl;
      el.dataset.name = page.name;
      if (row) el._bk = itemRow(el, row, kindIcon(kind));
      else {
        tileRoot(el, { kind: 'page', av: kind === 'image' ? undefined : kind, profile: 'lite' });
        el._bk = slot(el, 'bk');
        if (kind !== 'image') nameBar(el, { main: stem(shownName(page)), when: 'hot' });
      }
      if (kind === 'image' || row) el.dataset.tip = shownName(page);
      else el.setAttribute('aria-label', ctx.t(KIND_LABEL[kind]) + ' · ' + shownName(page));
      return el;
    },
    sync(el: FileEl, { book, page }, { i, n, sub, tag }) {
      const row = el.classList.contains('li'),
        marks = ctx.marks.pages(book).get(i),
        front = ctx.range?.front(),
        f = front && front.book === book && front.page === page ? (front.f ?? 0) : null;
      if (row) rowText(el, { name: page, sub, tag });
      if (!row && pageKind(page) === 'image') longMark(el, page);
      const key = [n, marks?.n ?? 0, f, page.d].join('|');
      if (el._mk === key) return;
      el._mk = key;
      if (row) {
        el.querySelector(':scope > .mk')?.remove();
        if (marks?.n) {
          const mk = make('span', 'mk');
          mk.setAttribute('aria-hidden', 'true');
          mk.append(icon('bookmark'), ...(marks.n > 1 ? [make('b', '', String(marks.n))] : []));
          el.append(mk);
        }
        return;
      }
      if (pageKind(page) !== 'image') slot(el, 'br').replaceChildren(fileChip(page));
      const has = !!marks?.n || n !== undefined,
        bl = has ? slot(el, 'bl') : el.querySelector('.t-bl');
      if (has)
        bl!.replaceChildren(
          ...(marks?.n
            ? [chip('bookmark', String(marks.n), { tone: 'mark', fill: true, keep: 'text', hotOnly: true })]
            : []),
          ...(n === undefined ? [] : [chip(null, String(n), { hotOnly: true })]),
        );
      else bl?.remove();
      if (f == null) el.querySelector('.t-el')?.remove();
      else slot(el, 'el').style.setProperty('--f', f * 100 + '%');
    },
    load(el: FileEl, { book, page }, away, resized) {
      const bk = el._bk;
      if (!bk) return;
      if (pageKind(page) !== 'image') return ctx.pic.show(bk, book, page, { away, ready: resized });
      const has = (): boolean => bk.classList.contains('has-pic');
      if (away > 0.5) {
        if (!has()) {
          ctx.pic.drop(bk);
          setLoad(el, false);
        }
        return;
      }
      setLoad(el, !has() && !el.matches('.li, .is-bad'));
      ctx.pic.show(bk, book, page, {
        away,
        ready(w, h) {
          setLoad(el, false);
          if (page.w === w && page.h === h) return;
          page.w = w;
          page.h = h;
          if (!el.matches('.li')) longMark(el, page);
          resized();
          relay(book);
        },
        fail() {
          setLoad(el, false);
          setBad(el, true);
          resized();
        },
      });
      if (has()) setLoad(el, false);
    },
    drop(el: FileEl) {
      if (el._bk) ctx.pic.drop(el._bk);
    },
    ratio: ({ book, page }) => ctx.pic.ratio(book, page),
    pending: ({ book, page }) => ctx.pic.pending(book, page),
    async measure(items) {
      const found = await ctx.pic.measure(items);
      for (const { book, page } of found) if (pageKind(page) === 'image') relay(book);
      return found.length > 0;
    },
    detail: ({ book, page }) => (pageKind(page) === 'image' ? null : { book, page }),
  };
}
