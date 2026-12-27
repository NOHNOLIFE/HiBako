import type { Ctx } from '../types/ctx.ts';
import type { DocBookmark, Page } from '../types/model.ts';
import type { DocHandle } from '../types/doc.ts';
import type { DocView } from './types.ts';
import { docMarks, markAt, markSlack, stepMark } from '../core/docreader.ts';
import { docKind } from '../core/model.ts';
import { t, fmt } from '../core/locale.ts';
import { hideCue, showCue } from '../ui/cue.ts';
import type { CueWhere } from '../ui/cue.ts';
import { say, sayKey } from '../ui/dom.ts';
import { rename } from '../ui/rename.ts';
import { addMark, renameMark, dropMark } from '../marks/commands.ts';
import { markTarget, resolveMark } from '../core/markcommands.ts';
import type { MarkTarget } from '../core/markcommands.ts';
import { pageNumber } from '../core/pageindex.ts';

export interface DocMarks {
  add(at?: number): Promise<boolean>;
  spot(): CueWhere | null;
  step(d: 1 | -1): void;
  rename(target: MarkTarget, item: HTMLElement): void;
  remove(target: MarkTarget): Promise<void>;
  open(target: MarkTarget): void;
}

export function markPlace(page: Page, handle: DocHandle | null, at: number): string {
  if (handle?.format === 'text') return handle.label(at);
  return handle || docKind(page) === 'pdf' ? fmt('bmPage', { n: Math.floor(at) + 1 }) : '';
}

export function docMarker(ctx: Ctx, host: DocView): DocMarks {
  let last: { target: MarkTarget; top: number } | null = null;
  const marks = (): readonly DocBookmark[] => (host.book && host.page ? docMarks(host.book, host.page.name) : []);

  const spot = (): CueWhere | null => (host.handle ? () => host.spot(host.row()) : null);
  async function add(at = host.row()): Promise<boolean> {
    const { book, page, handle } = host;
    hideCue();
    if (!book || !page || !handle || book.pages[pageNumber(book, page.name)] !== page) return false;
    const mine = handle.spot(at),
      old = marks().find((m) => {
        const r = m.at === at ? mine : handle.spot(m.at);
        return m.at === at || (r && mine && Math.abs(r.top - mine.top) < Math.min(r.height, mine.height) / 2);
      });
    if (old) {
      showCue(() => host.spot(old.at), { flash: true });
      sayKey('bmExists');
      return false;
    }
    const bm: DocBookmark = {
      id: crypto.randomUUID(),
      page: page.name,
      at,
      name: handle.excerpt?.(at) ?? '',
      created: Date.now(),
    };
    if (!(await addMark(ctx, book, bm))) return false;
    showCue(() => host.spot(at), { flash: true });
    sayKey('bmAdded');
    return true;
  }
  function open(target: MarkTarget): void {
    const { book, page } = target;
    const bm = resolveMark(ctx.books, target),
      i = pageNumber(book, page);
    if (bm?.at == null || i < 0) return;
    const at = markAt(book.pages[i], bm.at);
    if (host.book !== book || host.page?.name !== page) return host.open(book, i, at);
    host.jump(at, 'mark');
    last = { target, top: host.goal ?? host.scroller.scrollTop };
    ctx.lists.changed('left', 'jump');
  }
  function step(d: 1 | -1): void {
    const { handle } = host,
      all = marks();
    if (!handle) return;
    const from =
        last &&
        last.target.book === host.book &&
        last.target.page === host.page?.name &&
        Math.abs((host.goal ?? host.scroller.scrollTop) - last.top) < 2
          ? all.findIndex((m) => m.id === last!.target.id)
          : -1,
      to = stepMark(
        all.map((m) => markAt(host.page!, m.at)),
        d > 0 && host.scroller.scrollTop <= 1 ? -1 : host.row(),
        d,
        markSlack(handle.format),
        from,
      );
    if (!to) return sayKey('bmNone');
    if (host.book) open(markTarget(host.book, all[to.k]));
    say(to.wrap ? t(d > 0 ? 'bmWrap' : 'bmWrapBack') : fmt('bmN', { n: to.k + 1, m: all.length }));
  }
  function edit(target: MarkTarget, item: HTMLElement): void {
    const bm = resolveMark(ctx.books, target);
    if (bm?.at == null) return;
    const value = bm.name,
      { page } = host;
    rename(item, {
      value,
      placeholder: page?.name === target.page ? markPlace(page, host.handle, bm.at) : '',
      label: t('bmRename'),
      home: host.scroller,
      save: (next) => renameMark(ctx, target, value, next),
    });
  }
  async function remove(target: MarkTarget): Promise<void> {
    if ((await dropMark(ctx, target, 'single')) && last?.target.book === target.book && last.target.id === target.id)
      last = null;
  }
  return { add, spot, step, rename: edit, remove, open };
}
