import type { DirRef, FileRef, FolderPage, LoosePage, Page, Source } from '../types/model.ts';
import type {
  DirListing,
  FsDriver,
  PackIssue,
  RefPermission,
  ScanGroup,
  ScanOptions,
  ScanSub,
  SkippedCounter,
} from '../types/provider.ts';
import { isContent, unsupported, extOf, nameOrder, isPbf, isSub } from './model.ts';
import { timed, errName, fsOf } from './handles.ts';
import { live, pbfLive } from './live.ts';
import { attachPbf, attachSubs, setSubs, addSubs, liveSubs, subOf, bindPbf } from './sidecars.ts';
import type { ImportJob } from './importqueue.ts';
import { isStopped } from './importqueue.ts';
import type { OpenPack } from '../types/pack.ts';
import type { HibFile } from './hib.ts';
import { HIB_NAME, isHib, openHib } from './hib.ts';
import { samePack } from './match.ts';
import { packFile } from './hibpath.ts';

export interface PackScanner {
  scanEntries(entries: ReadonlyArray<DirRef | FileRef>, opts?: ScanOptions): AsyncGenerator<ScanGroup>;
  listSource(src: Source, force?: boolean): Promise<DirListing | 'retry' | 'broken'>;
}
let packer: PackScanner | null = null,
  packName: (name: string) => boolean = () => false;
export function usePacks(p: PackScanner | null, isPack: (name: string) => boolean = () => false): void {
  packer = p;
  packName = p ? isPack : () => false;
}
let hibOpen: OpenPack | null = null;
export function useHibOpen(open: OpenPack | null): void {
  hibOpen = open;
}
export const packScanner = (): PackScanner | null => packer;
export const isPackFile = (name: string): boolean => packName(name);
export interface PackScan {
  signal?: AbortSignal;
  issues: PackIssue[] | null;
}
export interface ScanRoot {
  at: 'folder' | 'pack';
  root: string;
  name: string;
  dir?: DirRef;
}
export interface ScanHib extends ScanRoot {
  hib: HibFile;
  image(path: string): Promise<Blob | null>;
}
const units = new WeakMap<ScanGroup, ScanRoot>();
export const isScanHib = (u: ScanRoot | null | undefined): u is ScanHib => !!u && 'hib' in u;
export const unitOf = (g: ScanGroup): ScanRoot | undefined => units.get(g);
export const hibOf = (g: ScanGroup): ScanHib | undefined => {
  const u = units.get(g);
  return isScanHib(u) ? u : undefined;
};
type HibRead = Pick<ScanHib, 'hib' | 'image'>;
async function readHibRef(ref: FileRef, io?: FsDriver, issues?: PackIssue[] | null): Promise<HibRead | null> {
  const open = hibOpen;
  if (!open) return null;
  try {
    const f = inputParts.get(ref) ?? (await timed(ref, () => fsOf(io).getFile(ref)));
    const box = await timed(ref, () => openHib(open, f));
    if (!box?.hib.newer) return box;
    issues?.push({ name: ref.name, newer: true });
    return null;
  } catch (e) {
    if (isStopped(e)) throw e;
    return null;
  }
}
async function* packGroups(
  files: readonly FileRef[],
  prefix: string,
  odd: SkippedCounter | null,
  packs: PackScan,
  sides: readonly FileRef[] = [],
  io?: FsDriver,
  owner: ScanHib | null = null,
  parent?: DirRef,
): AsyncGenerator<ScanGroup> {
  if (!files.length || !packer) return;
  const pending = new Map<ScanRoot, ScanGroup[]>(),
    low = (s: string) => s.toLowerCase();
  let unit: ScanRoot | undefined, parts: FileRef[] | undefined;
  for await (const g of packer.scanEntries(files, { odd, packIssues: packs.issues, signal: packs.signal })) {
    packs.signal?.throwIfAborted();
    const out = { ...g, ...(parent && { parent }), ...(prefix && g.path && { path: prefix + '/' + g.path }) };
    if (!unit || parts !== g.file) {
      parts = g.file;
      unit = owner ?? {
        at: 'pack',
        root: (prefix ? prefix + '/' : '') + (g.path ?? '').split('/')[0],
        name: packFile(g),
      };
    }
    if (!sides.length) {
      units.set(out, unit);
      yield out;
    } else {
      let batch = pending.get(unit);
      if (!batch) pending.set(unit, (batch = []));
      batch.push(out);
    }
    if (g.packEnd) unit = undefined;
  }
  if (!pending.size) return;
  const all = [...pending.keys()],
    matches = new Map<ScanRoot, HibRead>(),
    orphans: HibRead[] = [];
  for (const ref of sides) {
    packs.signal?.throwIfAborted();
    const name = low(ref.name.slice(0, -4)),
      named = all.filter((u) => low(u.name) === name);
    if (named.length) {
      if (named.length !== 1 || sides.filter((h) => low(h.name) === low(ref.name)).length !== 1) continue;
      const box = await readHibRef(ref, io, packs.issues);
      if (box) matches.set(named[0], box);
    } else if (!files.some((x) => low(x.name) === name)) {
      const box = await readHibRef(ref, io, packs.issues);
      if (box?.hib.pack) orphans.push(box);
    }
  }
  const free = all.filter((u) => !matches.has(u));
  for (const box of orphans) {
    const hits = free.filter((u) => samePack(box.hib.pack, pending.get(u)![0].locator?.fingerprint));
    if (hits.length === 1 && orphans.filter((x) => samePack(x.hib.pack, box.hib.pack)).length === 1)
      matches.set(hits[0], box);
  }
  for (const [root, batch] of pending) {
    const found = { ...root, ...matches.get(root) };
    for (const g of batch) {
      units.set(g, found);
      yield g;
    }
  }
}
export const inputParts = new WeakMap<FileRef, File>();
export async function* inputPacks(
  files: readonly File[],
  odd: SkippedCounter,
  packs: PackScan,
): AsyncGenerator<ScanGroup> {
  const dirs = new Map<string, { volumes: FileRef[]; sides: FileRef[] }>();
  for (const f of files) {
    if (!packName(f.name) && !isHib(f.name)) continue;
    const path = f.webkitRelativePath?.split('/').slice(0, -1).join('/') ?? '';
    let d = dirs.get(path);
    if (!d) dirs.set(path, (d = { volumes: [], sides: [] }));
    const ref: FileRef = { kind: 'file', name: f.name, temporary: true };
    inputParts.set(ref, f);
    (isHib(f.name) ? d.sides : d.volumes).push(ref);
  }
  for (const [path, d] of dirs) yield* packGroups(d.volumes, path, odd, packs, d.sides);
}
function pageFor(file: File): FolderPage {
  const p: FolderPage = { name: file.name, lastModified: file.lastModified };
  live.set(p, file);
  return p;
}
const ordered = <P extends Page>(pages: P[]): P[] => pages.sort(nameOrder());
const loosePage = (path: string, file: string, extra?: Partial<LoosePage>): LoosePage =>
  path ? { name: path + '/' + file, path, file, ...extra } : { name: file, ...extra };
export const skipped = (): SkippedCounter => ({ n: 0, exts: new Set<string>(), all: {} });
type Odd = Record<string, number>;
const count = (to: Odd, name: string): void => {
  const ext = extOf(name);
  if (/^[a-z0-9]{1,10}$/.test(ext) && !/^(\.|thumbs\.db$|desktop\.ini$)/i.test(name)) to[ext] = (to[ext] ?? 0) + 1;
};
const skip = (odd: SkippedCounter | null | undefined, name: string, here?: Odd): void => {
  if (here) count(here, name);
  if (!odd) return;
  count(odd.all, name);
  if (unsupported(name)) {
    odd.n++;
    odd.exts.add(extOf(name));
  }
};
const mostOdd = (odd: Odd): { odd?: Odd } => {
  const list = Object.entries(odd).sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1));
  return list.length ? { odd: Object.fromEntries(list.slice(0, 20)) } : {};
};
interface EndFolder {
  end: ScanRoot;
  failed: boolean;
}
type ScanEvent = ScanGroup | EndFolder;
export type ScanUnit = { status: 'complete' | 'empty' | 'failed'; root?: ScanRoot; groups: ScanGroup[] };
export const complete = (groups: ScanGroup[], root?: ScanRoot): ScanUnit => ({
  groups,
  root,
  status: groups.length ? 'complete' : 'empty',
});
export function failedPack(x: PackIssue) {
  return !!(x.error || x.missing?.length);
}

export async function* scanUnits(events: AsyncIterable<ScanEvent>, job: ImportJob): AsyncGenerator<ScanUnit> {
  const it = events[Symbol.asyncIterator]();
  let groups: ScanGroup[] = [],
    root: ScanRoot | undefined;
  try {
    for (;;) {
      job.check();
      const item = await job.wait(it.next());
      job.check();
      if (item.done) break;
      const g = item.value;
      if ('end' in g) {
        yield g.failed ? { status: 'failed', groups: [], root: g.end } : complete(groups, g.end);
        groups = [];
        root = undefined;
        continue;
      }
      const u = unitOf(g);
      if (root && root !== u) throw new Error('unclosed scan unit');
      if (!u) {
        yield complete([g]);
        continue;
      }
      groups.push(g);
      root = u;
      if (u.at === 'pack' && g.packEnd) {
        yield complete(groups, u);
        groups = [];
        root = undefined;
      }
    }
    if (groups.length) throw new Error('incomplete scan unit');
  } finally {
    void it.return?.().catch(() => {});
  }
}
export async function* scan(
  dir: DirRef,
  base = '',
  odd: SkippedCounter | null = null,
  io?: FsDriver,
  packs?: PackScan | null,
): AsyncGenerator<ScanGroup> {
  for await (const g of walk(dir, base, odd, io, packs, null, null)) if (!('end' in g)) yield g;
}
async function* walk(
  dir: DirRef,
  base: string,
  odd: SkippedCounter | null,
  io: FsDriver | undefined,
  packs: PackScan | null | undefined,
  within: ScanHib | null,
  later: Array<[DirRef, string]> | null,
): AsyncGenerator<ScanEvent> {
  const initial = packs?.issues?.length ?? 0;
  const path = base ? base + '/' + dir.name : dir.name;
  const pages: FolderPage[] = [],
    children: DirRef[] = [],
    pbfs: string[] = [],
    subs: string[] = [],
    zips: FileRef[] = [],
    sides: FileRef[] = [],
    rest: Odd = {};
  let mine: FileRef | null = null;
  for await (const h of fsOf(io).values(dir)) {
    if (h.kind === 'directory') children.push(h);
    else if (isHib(h.name)) {
      if (h.name.toLowerCase() === HIB_NAME) mine = h;
      else sides.push(h);
    } else if (isContent(h.name)) pages.push({ name: h.name });
    else if (packs && packName(h.name)) zips.push(h);
    else if (isPbf(h.name)) pbfs.push(h.name);
    else if (isSub(h.name)) subs.push(h.name);
    else skip(odd, h.name, rest);
  }
  attachPbf(pages, pbfs, (p, f) => {
    p.pbf = { file: f };
  });
  attachSubs(pages, subs, setSubs);
  let found = within,
    own = false;
  if (!found && mine) {
    const box = await readHibRef(mine, io, packs?.issues);
    if (box) ((found = { ...box, at: 'folder', root: path, name: dir.name, dir }), (own = true));
  }
  if (pages.length) {
    const g: ScanGroup = { title: dir.name, dir, path, pages: ordered(pages), ...mostOdd(rest) };
    if (found) units.set(g, found);
    yield g;
  }
  if (packs) yield* packGroups(zips, path, odd, packs, found ? [] : sides, io, found, dir);
  if (within && later) {
    for (const child of children) later.push([child, path]);
    return;
  }
  const after: Array<[DirRef, string]> = [];
  for (const child of children) yield* walk(child, path, odd, io, packs, own ? found : null, own ? after : null);
  if (own && found) yield { end: found, failed: packs?.issues?.slice(initial).some(failedPack) ?? false };
  for (const [child, at] of after) yield* walk(child, at, odd, io, packs, null, null);
}
export async function shellRoot(dir: DirRef, io?: FsDriver): Promise<{ dir: DirRef; path: string }> {
  let cur = dir,
    path = dir.name;
  for (;;) {
    let only: DirRef | null = null,
      dirs = 0,
      content = false;
    for await (const h of fsOf(io).values(cur)) {
      if (h.kind === 'directory') {
        only = h;
        if (++dirs > 1) break;
      } else if (isContent(h.name) || packName(h.name) || h.name.toLowerCase() === HIB_NAME) {
        content = true;
        break;
      }
    }
    if (content || dirs !== 1 || !only) return { dir: cur, path };
    cur = only;
    path += '/' + only.name;
  }
}
export async function listDir(dir: DirRef, ask: boolean, io?: FsDriver): Promise<DirListing> {
  try {
    const d = fsOf(io);
    let state: RefPermission = await timed(dir, () => d.queryPermission(dir));
    if (state === 'prompt' && ask) state = await d.requestPermission(dir).catch((): RefPermission => 'prompt');
    if (state !== 'granted') return 'denied';
    const names: string[] = [],
      pbf: string[] = [],
      subs: string[] = [],
      rest: Odd = {},
      it = d.values(dir);
    for (;;) {
      const r = await timed(dir, () => it.next());
      if (r.done) break;
      if (r.value.kind === 'file') {
        if (isContent(r.value.name)) names.push(r.value.name);
        else if (isPbf(r.value.name)) pbf.push(r.value.name);
        else if (isSub(r.value.name)) subs.push(r.value.name);
        else if (!isHib(r.value.name) && !packName(r.value.name)) count(rest, r.value.name);
      }
    }
    return names.length ? { names, pbf, subs, ...mostOdd(rest) } : 'gone';
  } catch (e) {
    const name = errName(e) ?? '';
    if (name === 'TimeoutError') return 'busy';
    if (name === 'NotFoundError') return 'gone';
    if (['NotAllowedError', 'SecurityError'].includes(name)) return 'denied';
    throw e;
  }
}
const accepted = (f: File): boolean => isContent(f.name) || (!unsupported(f.name) && f.type.startsWith('image/'));
export function fileGroups(files: Iterable<File>, odd: SkippedCounter | null = null): ScanGroup[] {
  const groups = new Map<string, FolderPage[]>(),
    pbfs = new Map<string, File[]>(),
    subs = new Map<string, File[]>(),
    dirOfFile = (f: File): string => f.webkitRelativePath?.split('/').slice(0, -1).join('/') || '';
  for (const f of files) {
    const side = isPbf(f.name) ? pbfs : isSub(f.name) ? subs : null;
    if (side) {
      const path = dirOfFile(f);
      let list = side.get(path);
      if (!list) side.set(path, (list = []));
      list.push(f);
      continue;
    }
    if (!accepted(f)) {
      skip(odd, f.name);
      continue;
    }
    const path = dirOfFile(f);
    let list = groups.get(path);
    if (!list) groups.set(path, (list = []));
    list.push(pageFor(f));
  }
  for (const [path, list] of groups) {
    attachPbf(list, pbfs.get(path) ?? [], (p, f) => pbfLive.set(p, f));
    attachSubs(list, subs.get(path) ?? [], liveSubs);
  }
  return Array.from(groups, ([path, pages]) => ({
    title: path.split('/').pop() || null,
    ...(path ? { path } : {}),
    pages: ordered(pages),
  }));
}
export async function* handleGroups(
  handles: ReadonlyArray<DirRef | FileRef>,
  odd: SkippedCounter | null = null,
  io?: FsDriver,
  packs?: PackScan | null,
): AsyncGenerator<ScanGroup> {
  for await (const g of handleEvents(handles, odd, io, packs)) if (!('end' in g)) yield g;
}

export async function* handleEvents(
  handles: ReadonlyArray<DirRef | FileRef>,
  odd: SkippedCounter | null = null,
  io?: FsDriver,
  packs?: PackScan | null,
): AsyncGenerator<ScanEvent> {
  const loose: LoosePage[] = [],
    zips: FileRef[] = [],
    pbfs = handles.filter((h): h is FileRef => h.kind !== 'directory' && isPbf(h.name)),
    subs = handles.filter((h): h is FileRef => h.kind !== 'directory' && isSub(h.name)),
    sides = handles.filter((h): h is FileRef => h.kind !== 'directory' && isHib(h.name));
  for (const h of handles) {
    if (h.kind === 'directory') yield* walk(h, '', odd, io, packs, null, null);
    else if (isHib(h.name)) continue;
    else if (isContent(h.name)) loose.push({ name: h.name, handle: h });
    else if (packs && packName(h.name)) zips.push(h);
    else if (!isPbf(h.name) && !isSub(h.name)) skip(odd, h.name);
  }
  if (packs) yield* packGroups(zips, '', odd, packs, sides, io);
  attachPbf(loose, pbfs, (p, h) => bindPbf(p, 'handle', h));
  const rest = attachSubs(loose, subs, (p, hs) => addSubs(p, hs.map(subOf)));
  if (loose.length || rest.length)
    yield { title: null, pages: ordered(loose), ...(rest.length ? { subs: rest.map(subOf) } : {}) };
}
export async function looseImages(
  handles: ReadonlyArray<DirRef | FileRef>,
  odd: SkippedCounter | null = null,
  io?: FsDriver,
): Promise<ScanGroup[]> {
  const pages: LoosePage[] = [],
    orphans: ScanSub[] = [];
  const pair = (list: LoosePage[], pbfs: FileRef[], subs: FileRef[], path: string): void => {
    attachPbf(list, pbfs, (p, h) => bindPbf(p, 'handle', h));
    for (const h of attachSubs(list, subs, (p, hs) => addSubs(p, hs.map(subOf))))
      orphans.push({ ...subOf(h), ...(path ? { path } : {}) });
    pages.push(...list);
  };
  async function walk(dir: DirRef, base: string): Promise<void> {
    const list: LoosePage[] = [],
      pbfs: FileRef[] = [],
      subs: FileRef[] = [];
    for await (const h of fsOf(io).values(dir)) {
      if (h.kind === 'directory') await walk(h, base + '/' + h.name);
      else if (isContent(h.name)) list.push(loosePage(base, h.name, { handle: h }));
      else if (isPbf(h.name)) pbfs.push(h);
      else if (isSub(h.name)) subs.push(h);
      else skip(odd, h.name);
    }
    pair(list, pbfs, subs, base);
  }
  const top: LoosePage[] = [],
    pbfs: FileRef[] = [],
    subs: FileRef[] = [];
  for (const h of handles) {
    if (h.kind === 'directory') await walk(h, h.name);
    else if (isContent(h.name)) top.push({ name: h.name, handle: h });
    else if (isPbf(h.name)) pbfs.push(h);
    else if (isSub(h.name)) subs.push(h);
    else skip(odd, h.name);
  }
  pair(top, pbfs, subs, '');
  return pages.length || orphans.length
    ? [{ title: null, pages: ordered(pages), ...(orphans.length ? { subs: orphans } : {}) }]
    : [];
}
export function looseFiles(files: Iterable<File>, odd: SkippedCounter | null = null): ScanGroup[] {
  const pages = fileGroups(files, odd).flatMap((g) =>
    g.pages.map((p) => {
      if (g.path) Object.assign(p, loosePage(g.path, p.name));
      const f = live.get(p);
      if (f) p.size = f.size;
      return p;
    }),
  );
  return pages.length ? [{ title: null, pages: ordered(pages) }] : [];
}
