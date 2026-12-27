import type { Book, BookId, DirRef, Page, PageName, ReadingAnchor, VirtualBook } from '../types/model.ts';
import type { VirtualEdit } from './sequence.ts';
import type { ScanGroup } from '../types/provider.ts';
import type { ExportOutcome } from './exportrun.ts';
import type { BookPlan } from './exportplan.ts';
import type { HibFile, HibPath } from './hib.ts';
import { applyHib, pathMap } from './hibapply.ts';
import { materializeShape, planBookShape } from './shape.ts';
import { allPages, isLoose, isMerged } from './sources.ts';
import { isVirtual } from './virtual.ts';
import { pageKind } from './model.ts';
import { hibDir, under } from './hibpath.ts';

export type PageTable = Map<PageName, PageName | null>;

export type RepointCheck = 'ok' | 'loose' | 'partial';
export function repointCheck(o: ExportOutcome): RepointCheck | null {
  if (!o.ok || !o.folder || !o.plan || !o.hib) return null;
  if (isLoose(o.book)) return 'loose';
  return o.skipped ? 'partial' : 'ok';
}

export interface RepointRoot {
  at: 'folder' | 'pack';
  root: string;
  title: string;
  dir?: DirRef;
  parent?: DirRef;
}

export function pageTable(
  names: Iterable<PageName>,
  pathOf: (page: PageName) => HibPath | null,
  pageOf: (file: HibPath) => PageName | null,
): PageTable {
  const out: PageTable = new Map();
  for (const n of names) {
    const file = pathOf(n);
    out.set(n, file == null ? null : pageOf(file));
  }
  return out;
}

export interface Rebuilt {
  book: Book;
  table: PageTable;
  pos: ReadingAnchor | null;
}
const KEEP = ['schemaVersion', 'added', 'updatedAt', 'archived', 'rank', 'hibSync', 'coverRatio'] as const;

export function rebuildRecord(
  old: Book,
  groups: readonly ScanGroup[],
  root: RepointRoot,
  plan: Pick<BookPlan, 'pathOf'>,
  hib: HibFile,
): Rebuilt {
  const book = materializeShape(planBookShape(groups, root, undefined, 'replace'));
  book.id = old.id;
  const at = book as unknown as Record<string, unknown>,
    was = old as unknown as Record<string, unknown>;
  for (const k of KEEP) if (was[k] !== undefined) at[k] = was[k];
  const paths = pathMap(book, (s) => hibDir(s, root)),
    pageOf = (f: HibPath): PageName | null => paths.get(f) ?? null,
    table = pageTable(
      allPages(old).map((p) => p.name),
      plan.pathOf,
      pageOf,
    );
  const fresh = new Map(book.pages.map((p) => [p.name, p]));
  for (const p of allPages(old)) {
    const q = fresh.get(table.get(p.name) ?? '');
    if (!q) continue;
    if (p.w != null) q.w = p.w;
    if (p.h != null) q.h = p.h;
  }
  if (old.fp) {
    const pic = old.fp.pic != null ? table.get(old.fp.pic) : undefined;
    if (old.fp.pic == null || pic != null) book.fp = { ...old.fp, ...(pic != null && { pic }) };
  }
  const pos = applyHib(book, hib, { pageOf, keepCover: true });
  if (!book.customCover && old.customCover && old.customCover.bm == null) book.customCover = { ...old.customCover };
  if (isVirtual(old) && book.sort == null) book.sort = 'nameAsc';
  return { book, table, pos };
}

export function remapAnchor(at: ReadingAnchor | null | undefined, table: PageTable): ReadingAnchor | null {
  const name = at ? table.get(at.name) : null;
  return at && name != null ? { ...at, name } : null;
}

export function remapRefs(list: readonly VirtualBook[], id: BookId, table: PageTable): Map<VirtualBook, VirtualEdit> {
  const edits = new Map<VirtualBook, VirtualEdit>();
  for (const book of list) {
    const edit: VirtualEdit = { kind: 'remap', refs: [] };
    for (const p of allPages(book)) {
      if (p.ref?.book !== id) continue;
      const name = table.get(p.ref.page);
      if (name != null && name !== p.ref.page) edit.refs.push([p.name, { book: id, page: name }]);
    }
    if (edit.refs.length) edits.set(book, edit);
  }
  return edits;
}

export function frameMoves(
  old: Book,
  table: PageTable,
  keyOf: (book: Book, page: Page) => string,
): Array<{ from: string; to: string; move: boolean }> {
  const out: Array<{ from: string; to: string; move: boolean }> = [];
  for (const p of allPages(old)) {
    if (pageKind(p) !== 'video') continue;
    const name = table.get(p.name);
    if (name == null) continue;
    const from = keyOf(old, p),
      to = old.id + ':vt:' + name;
    if (from !== to) out.push({ from, to, move: from.startsWith(old.id + ':') });
  }
  return out;
}

export function placesOf(book: Book): string[] {
  if (isVirtual(book) || isLoose(book)) return [];
  const out = new Set<string>(),
    merged = isMerged(book);
  for (const s of book.sources) {
    if (s.locator?.provider === 'pack') out.add(s.file?.[0]?.name ?? s.title ?? '');
    else out.add(merged && book.path && under(s.path ?? '', book.path) != null ? book.path : (s.path ?? s.title ?? ''));
  }
  out.delete('');
  return [...out];
}
