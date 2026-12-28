import type { Book, BookId, DirRef, FileRef, PageName, Source } from '../types/model.ts';
import type { HibFile } from './hib.ts';
import type { HibPlan } from './exportrun.ts';
import type { AutoLevel } from './autobackup.ts';
import type { HibAt } from './hibpath.ts';
import { HIB_NAME, hibBeside } from './hib.ts';
import { pathMap } from './hibapply.ts';
import { hibDir, isPackPlaced, joinDir, packFile, packHome, packPath, shallow, under } from './hibpath.ts';
import { isLoose, isMerged } from './sources.ts';
import { isVirtual } from './virtual.ts';
import { packIdentity, samePack } from './match.ts';
import { QUIET, SOON, LATE } from './autobackup.ts';
import type { SourceState } from './status.ts';
import { sourceState } from './status.ts';

export type HibLevel = AutoLevel;

export type HibRoot =
  | { at: 'folder'; dir: DirRef; root: string }
  | {
      at: 'pack';
      files: FileRef[];
      name: string;
      pack: string;
      parent?: DirRef;
    };
export type HibShape = { at: 'folder'; root: string } | { at: 'pack'; pack: string };

const isPackSource = (s: Source): boolean => isPackPlaced(s) && !!s.locator?.fingerprint;

export function hibShape(book: Book): HibShape | null {
  if (isVirtual(book) || isLoose(book)) return null;
  const list = book.sources;
  if (list.every(isPackSource)) {
    const pack = packIdentity(list[0].locator!.fingerprint!);
    const first = list[0].locator!;
    if (
      list.length === 1 ||
      (first.group &&
        list.every(
          ({ locator: l }) =>
            l?.group === first.group && l?.generation === first.generation && samePack(l?.fingerprint, pack),
        ))
    )
      return { at: 'pack', pack };
  }
  if (!isMerged(book) && list.length === 1)
    return isPackPlaced(list[0]) ? null : { at: 'folder', root: list[0].path ?? '' };
  const root = book.path;
  if (!root) return null;
  return list.every((s) =>
    shallow(isPackPlaced(s) ? (isPackSource(s) ? under(packHome(s), root) : null) : under(s.path ?? '', root)),
  )
    ? { at: 'folder', root }
    : null;
}

export function hibRoot(book: Book): HibRoot | null {
  const shape = hibShape(book);
  if (!shape) return null;
  const list = book.sources;
  if (shape.at === 'pack') {
    const first = list[0];
    if (!first?.file?.length) return null;
    const parent = list.find((s) => s.parent)?.parent;
    return {
      at: 'pack',
      files: [...first.file],
      name: packFile(first),
      pack: shape.pack,
      ...(parent && { parent }),
    };
  }
  const dir = isMerged(book) ? ('roots' in book && book.roots?.length === 1 ? book.roots[0] : null) : list[0]?.dir;
  return dir ? { at: 'folder', dir, root: shape.root } : null;
}
export const canHib = (book: Book): boolean => hibRoot(book) !== null;

export interface SourceRow {
  path: string;
  pack: boolean;
  state?: SourceState;
  sources: Source[];
}
export function sourceRows(book: Book): SourceRow[] {
  const rows = new Map<string, SourceRow>();
  for (const s of book.sources) {
    const pack = isPackPlaced(s),
      path = pack ? joinDir(packHome(s), packFile(s)) : (s.path ?? s.title ?? s.key),
      state = sourceState(book, s),
      id = JSON.stringify([pack ? (s.locator?.group ?? path) : s.key, pack, state]),
      row = rows.get(id);
    if (row) row.sources.push(s);
    else rows.set(id, { path, pack, state, sources: [s] });
  }
  const list = [...rows.values()],
    alive = new Set(list.filter((r) => r.pack && !r.state).map((r) => r.path));
  for (const r of list)
    if (r.pack && r.state && alive.has(r.path)) r.path = joinDir(r.path, r.sources.map((s) => s.title).join(' · '));
  return list;
}
const rootPath = (book: Book): string | null => {
  const shape = hibShape(book);
  return shape?.at === 'folder' ? shape.root || book.title || '' : null;
};
export function shownSources(book: Book): SourceRow[] {
  const rows = sourceRows(book),
    path = rootPath(book);
  if (path === null) return rows;
  const down = rows.filter((r) => r.state),
    all = down.length === rows.length;
  return [{ path, pack: false, sources: book.sources, state: all ? rows[0].state : undefined }, ...(all ? [] : down)];
}
export function fileSources(book: Book): string[] {
  if (isVirtual(book) || isLoose(book)) return [];
  const path = rootPath(book);
  return path === null ? [...new Set(sourceRows(book).map((r) => r.path))] : [path];
}
export function rootDir(book: Book): { dir: DirRef; path: string } | undefined {
  const s = book.sources[0];
  if (isMerged(book)) {
    const roots = 'roots' in book ? book.roots : undefined;
    return book.path && roots?.length === 1 ? { dir: roots[0], path: book.path } : undefined;
  }
  return s?.dir && s.path ? { dir: s.dir, path: s.path } : undefined;
}

export function hibTarget(root: HibRoot): { dir: DirRef | null; name: string } {
  return root.at === 'folder'
    ? { dir: root.dir, name: HIB_NAME }
    : { dir: root.parent ?? null, name: hibBeside(root.name) };
}

const atOf = (root: HibRoot): HibAt =>
  root.at === 'folder' ? { at: 'folder', root: root.root } : { at: 'pack', root: '' };
export function hibPlan(book: Book, root: HibRoot): HibPlan {
  const at = atOf(root),
    paths = new Map<PageName, string>(),
    packs: Record<string, string> = {};
  for (const [path, name] of pathMap(book, (s) => hibDir(s, at))) paths.set(name, path);
  if (root.at === 'folder')
    for (const s of book.sources) {
      const p = isPackSource(s) ? packPath(s, root.root) : null;
      if (p != null) packs[p] = packIdentity(s.locator!.fingerprint!);
    }
  return {
    pathOf: (page) => paths.get(page) ?? null,
    subOf: (_page, sub) => sub,
    ...(Object.keys(packs).length && { packs }),
  };
}

export interface HibSigs {
  user: string;
  pos: string;
}
export function hibSigs(hib: HibFile): HibSigs {
  const { mediaPos, docPos, seen, ...rest } = hib.book;
  return {
    user: JSON.stringify([hib.id ?? null, rest, hib.pack ?? null, hib.packs ?? null]),
    pos: JSON.stringify([hib.pos ?? null, mediaPos ?? null, docPos ?? null, seen ?? null]),
  };
}
export function levelOf(prev: HibSigs | null | undefined, next: HibSigs): HibLevel | null {
  if (!prev || prev.user !== next.user) return 'soon';
  return prev.pos !== next.pos ? 'late' : null;
}

export type HibWrite = 'done' | 'wait' | 'newer' | 'skip';
export interface HibSyncDeps {
  write(id: BookId): Promise<HibWrite>;
  unsaved?(ids: BookId[], failed: BookId[]): void;
  now?: () => number;
}
export interface HibSync {
  touch(id: BookId, level: HibLevel): void;
  now(id: BookId): Promise<HibWrite>;
  flush(): Promise<void>;
  retry(): Promise<void>;
  waiting(): BookId[];
  restore(ids: readonly BookId[], failed?: readonly BookId[]): void;
  drop(id: BookId): void;
  pending(): boolean;
}
interface Dirty {
  level: HibLevel;
  first: number;
  last: number;
}
export function createHibSync(deps: HibSyncDeps): HibSync {
  const now = deps.now ?? Date.now,
    dirty = new Map<BookId, Dirty>(),
    wait = new Set<BookId>(),
    failed = new Set<BookId>();
  let timer: ReturnType<typeof setTimeout> | undefined,
    chain: Promise<unknown> = Promise.resolve(),
    told = '[[],[]]';
  const due = (d: Dirty): number => (d.level === 'soon' ? Math.min(d.last + QUIET, d.first + SOON) : d.first + LATE);
  function report(): void {
    const ids = [...new Set([...dirty.keys(), ...wait])].sort(),
      bad = [...failed].sort(),
      s = JSON.stringify([ids, bad]);
    if (s === told) return;
    told = s;
    deps.unsaved?.(ids, bad);
  }
  function schedule(): void {
    clearTimeout(timer);
    timer = undefined;
    if (!dirty.size) return;
    const at = Math.min(...[...dirty.values()].map(due));
    timer = setTimeout(() => void run(false), Math.max(0, at - now()));
  }
  function write(id: BookId): Promise<HibWrite> {
    const p = chain.then(async (): Promise<HibWrite> => {
      let r: HibWrite;
      try {
        r = await deps.write(id);
      } catch {
        r = 'wait';
      }
      if (r === 'wait' || r === 'newer') {
        wait.add(id);
        failed.add(id);
      } else {
        wait.delete(id);
        failed.delete(id);
      }
      report();
      return r;
    });
    chain = p.catch(() => {});
    return p;
  }
  async function run(all: boolean): Promise<void> {
    const t = now(),
      ids = [...dirty].filter(([, d]) => all || due(d) <= t).map(([id]) => id);
    for (const id of ids) {
      dirty.delete(id);
      wait.add(id);
    }
    schedule();
    await Promise.all(ids.map(write));
  }
  return {
    touch(id, level) {
      const t = now(),
        d = dirty.get(id);
      if (d) {
        d.last = t;
        if (level === 'soon') d.level = 'soon';
      } else dirty.set(id, { level, first: t, last: t });
      schedule();
      report();
    },
    now(id) {
      if (dirty.delete(id)) schedule();
      return write(id);
    },
    flush: () => run(true),
    async retry() {
      const ids = [...wait];
      for (const id of ids) dirty.delete(id);
      schedule();
      await Promise.all(ids.map(write));
    },
    waiting: () => [...failed],
    restore(ids, bad = []) {
      for (const id of ids) wait.add(id);
      for (const id of bad) {
        wait.add(id);
        failed.add(id);
      }
      report();
    },
    drop(id) {
      if (dirty.delete(id)) schedule();
      wait.delete(id);
      failed.delete(id);
      report();
    },
    pending: () => dirty.size > 0,
  };
}
