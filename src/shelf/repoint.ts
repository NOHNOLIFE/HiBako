import type { Ctx } from '../types/ctx.ts';
import type { Book, ReadingAnchor } from '../types/model.ts';
import { readingPositions } from '../core/readingPositions.ts';
import type { ScanGroup } from '../types/provider.ts';
import type { ExportOutcome } from '../core/exportrun.ts';
import type { RepointRoot } from '../core/repoint.ts';
import { frameMoves, placesOf, rebuildRecord, remapAnchor, repointCheck } from '../core/repoint.ts';
import { handleGroups, scan } from '../core/scan.ts';
import { books } from '../core/books.ts';
import { commitRepoint } from '../core/repointcommit.ts';
import { importSnapshot } from '../core/importcommit.ts';
import { pagesChanged } from '../reader/bookevents.ts';
import { emit } from '../core/events.ts';
import { settle } from '../core/sources.ts';
import { isVirtual } from '../core/virtual.ts';
import { vtKey } from '../core/hib.ts';
import { current, here } from '../reader/session.ts';
import { sortDraft, sortRequests } from '../reader/sort.ts';
import { forgetPages } from '../reader/thumbs.ts';
import { packTitle } from '../pack/volumes.ts';
import { enableBookHib } from './bookhib.ts';
import { repointing } from './sweep.ts';

export type RepointWhy = 'loose' | 'partial' | 'failed';
export interface RepointReport {
  done: Array<{ book: Book; was: string[]; virtual: boolean }>;
  kept: Array<{ book: Book; why: RepointWhy }>;
}

let ctx: Ctx;
const getPos = (b: Book): ReadingAnchor | null => readingPositions.get(b.id);
async function scanOut(o: ExportOutcome): Promise<{ groups: ScanGroup[]; root: RepointRoot } | null> {
  const f = o.folder!,
    groups: ScanGroup[] = [];
  if (!f.ref) return null;
  if (o.pack) {
    if (!f.fileRef) return null;
    const ref = await f.fileRef(o.pack);
    for await (const g of handleGroups([ref], null, undefined, { issues: [] })) groups.push(g);
    const root = groups[0]?.path?.split('/')[0] ?? packTitle(o.pack);
    return { groups, root: { at: 'pack', root, title: packTitle(o.pack), parent: f.ref() } };
  }
  const dir = f.ref();
  for await (const g of scan(dir, '', null, undefined, null)) groups.push(g);
  return { groups, root: { at: 'folder', root: dir.name, title: dir.name, dir } };
}

async function one(o: ExportOutcome): Promise<boolean> {
  const old = o.book;
  if (books.get(old.id) !== old || o.hib?.updatedAt !== old.updatedAt) return false;
  const snapshot = importSnapshot(old);
  const got = await scanOut(o).catch(() => null);
  if (!got?.groups.length || !snapshot.valid()) return false;
  const r = rebuildRecord(old, got.groups, got.root, o.plan!, o.hib!);
  if ([...r.table.values()].some((v) => v == null)) return false;
  settle(r.book);
  if (!(await sortDraft(r.book, () => books.get(old.id) === old))) return false;
  const anchor = remapAnchor(current === old ? (here() ?? getPos(old)) : getPos(old), r.table) ?? r.pos,
    moves = frameMoves(old, r.table, vtKey);
  if (!(await commitRepoint(snapshot, r, anchor, moves))) return false;
  sortRequests.delete(old);
  forgetPages(old.id + ':');
  ctx.media.queue.remap(old.id, r.table);
  emit('renamed', old, r.table);
  pagesChanged(old, ['sources', 'pages', 'bookmarks', 'sort'], anchor);
  emit('marks', old);
  return true;
}

export async function repoint(outs: readonly ExportOutcome[]): Promise<RepointReport> {
  const report: RepointReport = { done: [], kept: [] },
    todo: ExportOutcome[] = [];
  for (const o of outs) {
    const c = repointCheck(o);
    if (c === 'ok') todo.push(o);
    else if (c) report.kept.push({ book: o.book, why: c });
  }
  if (!todo.length) return report;
  await ctx.hold();
  try {
    for (const o of todo) {
      const was = placesOf(o.book),
        virtual = isVirtual(o.book);
      repointing.add(o.book);
      const ok = await one(o).catch((e) => {
        console.warn(e);
        return false;
      });
      repointing.delete(o.book);
      if (ok) report.done.push({ book: o.book, was, virtual });
      else report.kept.push({ book: o.book, why: 'failed' });
    }
    if (report.done.length) {
      emit('books');
      ctx.redrawShelf();
      await enableBookHib(report.done.map((d) => d.book)).catch(() => {});
    }
  } finally {
    ctx.reloadOthers('repoint');
  }
  return report;
}

export function install(c: Ctx): void {
  ctx = c;
}
