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
import { isContent, unplayable, extOf, nameOrder, isPbf, isSub } from './model.ts';
import { timed, errName, fsOf } from './handles.ts';
import { live, pbfLive } from './live.ts';
import { attachPbf, attachSubs, setSubs, addSubs, liveSubs, subOf, bindPbf } from './sidecars.ts';
import type { OpenPack } from '../types/pack.ts';
import type { HibFile } from './hib.ts';
import { HIB_NAME, isHib, openHib } from './hib.ts';
import { samePack } from './match.ts';
import { packFile } from './hibpath.ts';

export interface PackScanner {
  scanEntries(entries: ReadonlyArray<DirRef | FileRef>, opts?: ScanOptions): AsyncGenerator<ScanGroup>;
  listSource(src: Source, ask: boolean): Promise<DirListing>;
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
async function readHibRef(ref: FileRef, io?: FsDriver): Promise<HibRead | null> {
  const open = hibOpen;
  if (!open) return null;
  try {
    const f = await timed(ref, () => fsOf(io).getFile(ref));
    return await timed(ref, () => openHib(open, f));
  } catch {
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
): AsyncGenerator<ScanGroup> {
  if (!files.length || !packer) return;
  const low = (s: string) => s.toLowerCase(),
    named = new Map(sides.map((h): [string, FileRef] => [low(h.name), h])),
    present = new Set(files.map((f) => low(f.name))),
    orphans = sides.filter((h) => !present.has(low(h.name.slice(0, -4)))),
    read = new Map<FileRef, Promise<HibRead | null>>(),
    hibAt = (h: FileRef) => read.get(h) ?? read.set(h, readHibRef(h, io)).get(h)!,
    used = new Set<FileRef>();
  async function besides(g: ScanGroup): Promise<ScanHib | null> {
    const name = packFile(g),
      root = rootOf(g),
      mk = (box: HibRead, ref: FileRef): ScanHib => (used.add(ref), { ...box, at: 'pack', root, name }),
      same = named.get(low(name + '.hib'));
    if (same && !used.has(same)) {
      const box = await hibAt(same);
      if (box) return mk(box, same);
    }
    for (const ref of orphans) {
      if (used.has(ref)) continue;
      const box = await hibAt(ref);
      if (box && samePack(box.hib.pack, g.locator?.fingerprint)) return mk(box, ref);
    }
    return null;
  }
  const rootOf = (g: ScanGroup): string => (prefix ? prefix + '/' : '') + (g.path ?? '').split('/')[0];
  let at: unknown = null,
    unit: ScanRoot | null = null;
  for await (const g of packer.scanEntries(files, { odd, packIssues: packs.issues })) {
    const out = prefix && g.path ? { ...g, path: prefix + '/' + g.path } : g,
      key = g.file?.[0] ?? g.locator?.fingerprint;
    if (!unit || key !== at) {
      at = key;
      unit = owner ?? (sides.length ? await besides(g) : null) ?? { at: 'pack', root: rootOf(g), name: packFile(g) };
    }
    units.set(out, unit);
    yield out;
  }
}
function pageFor(file: File): FolderPage {
  const p: FolderPage = { name: file.name, lastModified: file.lastModified };
  live.set(p, file);
  return p;
}
const ordered = <P extends Page>(pages: P[]): P[] => pages.sort(nameOrder());
const loosePage = (path: string, file: string, extra?: Partial<LoosePage>): LoosePage =>
  path ? { name: path + '/' + file, path, file, ...extra } : { name: file, ...extra };
export const skipped = (): SkippedCounter => ({ n: 0, exts: new Set<string>() });
const skip = (odd: SkippedCounter | null | undefined, name: string): void => {
  if (odd && unplayable(name)) {
    odd.n++;
    odd.exts.add(extOf(name));
  }
};
export function scan(
  dir: DirRef,
  base = '',
  odd: SkippedCounter | null = null,
  io?: FsDriver,
  packs?: PackScan | null,
): AsyncGenerator<ScanGroup> {
  return walk(dir, base, odd, io, packs, null, null);
}
async function* walk(
  dir: DirRef,
  base: string,
  odd: SkippedCounter | null,
  io: FsDriver | undefined,
  packs: PackScan | null | undefined,
  within: ScanHib | null,
  later: Array<[DirRef, string]> | null,
): AsyncGenerator<ScanGroup> {
  const path = base ? base + '/' + dir.name : dir.name;
  const pages: FolderPage[] = [],
    children: DirRef[] = [],
    pbfs: string[] = [],
    subs: string[] = [],
    zips: FileRef[] = [],
    sides: FileRef[] = [];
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
    else skip(odd, h.name);
  }
  attachPbf(pages, pbfs, (p, f) => {
    p.pbf = { file: f };
  });
  attachSubs(pages, subs, setSubs);
  let found = within,
    own = false;
  if (!found && mine) {
    const box = await readHibRef(mine, io);
    if (box) ((found = { ...box, at: 'folder', root: path, name: dir.name, dir }), (own = true));
  }
  if (pages.length) {
    const g: ScanGroup = { title: dir.name, dir, path, pages: ordered(pages) };
    if (found) units.set(g, found);
    yield g;
  }
  if (packs) yield* packGroups(zips, path, odd, packs, found ? [] : sides, io, found);
  if (within && later) {
    for (const child of children) later.push([child, path]);
    return;
  }
  const after: Array<[DirRef, string]> = [];
  for (const child of children) yield* walk(child, path, odd, io, packs, own ? found : null, own ? after : null);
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
      it = d.values(dir);
    for (;;) {
      const r = await timed(dir, () => it.next());
      if (r.done) break;
      if (r.value.kind === 'file') {
        if (isContent(r.value.name)) names.push(r.value.name);
        else if (isPbf(r.value.name)) pbf.push(r.value.name);
        else if (isSub(r.value.name)) subs.push(r.value.name);
      }
    }
    return names.length ? { names, pbf, subs } : 'gone';
  } catch (e) {
    const name = errName(e) ?? '';
    if (['NotFoundError', 'TimeoutError'].includes(name)) return 'gone';
    if (['NotAllowedError', 'SecurityError'].includes(name)) return 'denied';
    throw e;
  }
}
const accepted = (f: File): boolean => isContent(f.name) || (!unplayable(f.name) && f.type.startsWith('image/'));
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
  const loose: LoosePage[] = [],
    zips: FileRef[] = [],
    pbfs = handles.filter((h): h is FileRef => h.kind !== 'directory' && isPbf(h.name)),
    subs = handles.filter((h): h is FileRef => h.kind !== 'directory' && isSub(h.name)),
    sides = handles.filter((h): h is FileRef => h.kind !== 'directory' && isHib(h.name));
  for (const h of handles) {
    if (h.kind === 'directory') yield* scan(h, '', odd, io, packs);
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
