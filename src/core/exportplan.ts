import type { Book, Page, PageName, SortMode } from '../types/model.ts';
import type { NameRules } from './filename.ts';
import { fixName, uniqueName } from './filename.ts';
import { fileOf, isAvPage, nameOrder, natural, pageList, stem } from './model.ts';
import { dirOf, isLoose, keyOf } from './sources.ts';
import { hibShape } from './bookhib.ts';
import { isPackPlaced, joinDir, packFile, packHome, under } from './hibpath.ts';
import { subsOf } from './sidecars.ts';
import { isVirtual, origin } from './virtual.ts';

export type ExportForm = 'folder' | 'cbz';
export const PACK_EXT = '.zip';
export const FAT32_MAX = 4 * 1024 ** 3 - 1;
export const BIG_MEDIA = 1024 ** 3;
export const GUESS_SIZE = 2 * 1024 ** 2;

export interface ExportEntry {
  path: string;
  page: Page;
  sub?: string;
  size: number | null;
}
export type ExportNaming = 'keep' | 'seq';
export interface ExportSample {
  from: string;
  to: string;
}
export interface BookPlan {
  entries: ExportEntry[];
  pathOf(page: PageName): string | null;
  subOf(page: PageName, sub: string): string | null;
  skipped: number;
  sort?: SortMode | null;
  volumes: boolean;
  numbered: boolean;
  samples: ExportSample[];
  changed: number;
}
export interface PlanOptions {
  rules: NameRules;
  alive?(page: Page): boolean;
  subs?(page: Page): string[];
  volumes?: boolean;
  naming?: ExportNaming;
}

const lower = (s: string): string => s.toLowerCase();
const join = (dir: string, name: string): string => (dir ? dir + '/' + name : name);
const splitPath = (path: string): [dir: string, name: string] => {
  const i = path.lastIndexOf('/');
  return i < 0 ? ['', path] : [path.slice(0, i), path.slice(i + 1)];
};
const extOf = (name: string): string => name.slice(stem(name).length);
const segs = (path: string): string[] => path.split('/').filter(Boolean);
const packStem = (name: string): string => name.replace(/\.(zip|cbz)$/i, '');
const SAMPLES = 4;

export function renameSub(sub: string, oldPage: string, newPage: string): string {
  const s = stem(oldPage);
  return lower(sub).startsWith(lower(s) + '.') ? stem(newPage) + sub.slice(s.length) : sub;
}

export const seqWidth = (count: number): number => Math.max(2, String(count).length);
export const seqName = (i: number, count: number, file: string): string =>
  String(i + 1).padStart(seqWidth(count), '0') + ' ' + file;

function dirsOf(book: Book): (p: Page) => string[] {
  if (isVirtual(book)) return () => [];
  if (isLoose(book)) return (p) => segs('path' in p ? (p.path ?? '') : '');
  const shape = hibShape(book),
    root = shape?.at === 'folder' ? shape.root : null,
    at = new Map<string, string[]>();
  for (const s of book.sources) {
    const uri = s.locator?.uri ?? '';
    let rel: string;
    if (shape?.at === 'pack') rel = uri;
    else if (isPackPlaced(s)) {
      const home = packHome(s);
      rel = joinDir(
        joinDir((root != null ? under(home, root) : home) ?? '', packStem(packFile(s))),
        segs(uri).join('/'),
      );
    } else rel = (root != null ? under(s.path ?? '', root) : null) ?? s.path ?? s.title ?? s.key;
    at.set(s.key, segs(rel));
  }
  return (p) => at.get(keyOf(p)) ?? [];
}

function nameAll(names: readonly string[], seq: boolean): { names: string[]; numbered: boolean } {
  const w = seqWidth(names.length),
    num = (i: number): string => String(i + 1).padStart(w, '0');
  if (seq) return { names: names.map((n, i) => num(i) + extOf(n)), numbered: false };
  const seen = new Set<string>(),
    dup = names.some((n) => seen.size === seen.add(lower(n)).size),
    sorted = [...names].sort(natural);
  if (!dup && sorted.every((n, i) => n === names[i])) return { names: [...names], numbered: false };
  return { names: names.map((n, i) => num(i) + ' ' + n), numbered: true };
}

export function planBook(book: Book, opts: PlanOptions): BookPlan {
  const alive = opts.alive ?? ((p: Page) => !p.ref || origin(p) != null),
    subsFor = opts.subs ?? subsOf,
    seq = opts.naming === 'seq',
    virtual = isVirtual(book),
    keep = opts.volumes !== false && !virtual,
    fix = (n: string): string => fixName(n, opts.rules).name;
  const all = pageList(book),
    pages = all.filter((p) => alive(p)),
    skipped = all.length - pages.length + (book.parked?.length ?? 0);
  const order = seq || virtual ? pages : [...pages].sort(nameOrder(dirOf(book)));
  const rawOf = dirsOf(book),
    raw = new Map(order.map((p) => [p, rawOf(p)] as const));
  let shell = 0;
  const first = raw.get(order[0]) ?? [];
  while (shell < first.length && order.every((p) => raw.get(p)![shell] === first[shell])) shell++;
  const inner = (p: Page): string[] => raw.get(p)!.slice(shell);
  const volumes = !virtual && order.some((p) => inner(p).length > 0);
  const volKey = (p: Page): string => (keep ? inner(p).join('/') : '');
  const vols: string[] = [];
  for (const p of order) {
    const k = volKey(p);
    if (k && !vols.includes(k)) vols.push(k);
  }
  const volNames = nameAll(
      vols.map((k) => fix(segs(k).join(' - '))),
      false,
    ),
    volDir = new Map<string, string>([['', '']]),
    usedVol = new Set<string>();
  vols.forEach((k, i) => {
    const name = uniqueName(volNames.names[i], (n) => usedVol.has(lower(n)));
    usedVol.add(lower(name));
    volDir.set(k, name);
  });
  let numbered = volNames.numbered;
  const byDir = new Map<string, Page[]>();
  for (const p of order) {
    const d = volDir.get(volKey(p))!;
    let list = byDir.get(d);
    if (!list) byDir.set(d, (list = []));
    list.push(p);
  }
  const taken = new Set<string>(),
    paths = new Map<PageName, string>(),
    subNames = new Map<PageName, Map<string, string>>(),
    entries: ExportEntry[] = [];
  for (const [dir, list] of byDir) {
    const named = nameAll(
      list.map((p) => fix(fileOf(p))),
      seq,
    );
    numbered ||= named.numbered;
    list.forEach((p, i) => {
      const n = named.names[i],
        path = join(
          dir,
          uniqueName(stem(n), (x) => taken.has(lower(join(dir, x + extOf(n)))), extOf(n)),
        );
      taken.add(lower(path));
      paths.set(p.name, path);
      entries.push({ path, page: p, size: p.size ?? null });
    });
  }
  for (const p of order) {
    const path = paths.get(p.name)!,
      [dir, name] = splitPath(path),
      map = new Map<string, string>();
    for (const sub of subsFor(p)) {
      const next = fix(renameSub(sub, fileOf(p), name)),
        at = join(dir, next);
      map.set(sub, next);
      if (taken.has(lower(at))) continue;
      taken.add(lower(at));
      entries.push({ path: at, page: p, sub, size: null });
    }
    if (map.size) subNames.set(p.name, map);
  }
  const fromOf = (p: Page): string => (virtual ? fileOf(p) : join(raw.get(p)!.join('/'), fileOf(p)));
  const moved = order.filter((p) => fromOf(p) !== paths.get(p.name)),
    picked: Page[] = [],
    dirsSeen = new Set<string>();
  for (const p of moved) {
    const d = splitPath(paths.get(p.name)!)[0];
    if (picked.length < SAMPLES && !dirsSeen.has(d)) (dirsSeen.add(d), picked.push(p));
  }
  for (const p of moved) if (picked.length < SAMPLES && !picked.includes(p)) picked.push(p);
  return {
    entries,
    skipped,
    pathOf: (page) => paths.get(page) ?? null,
    subOf: (page, sub) => (paths.has(page) ? (subNames.get(page)?.get(sub) ?? sub) : null),
    ...((seq || virtual) && { sort: 'nameAsc' as const }),
    volumes,
    numbered,
    samples: picked.map((p) => ({ from: fromOf(p), to: paths.get(p.name)! })),
    changed: moved.length,
  };
}

export const planSize = (plan: BookPlan): number =>
  plan.entries.reduce((n, e) => n + (e.sub != null ? 0 : (e.size ?? GUESS_SIZE)), 0);

export function originBooks(book: Book): Book[] {
  if (!isVirtual(book)) return [book];
  const out = new Map<string, Book>();
  for (const p of book.pages) {
    const o = origin(p);
    if (o) out.set(o.book.id, o.book);
  }
  return [...out.values()];
}

export interface BookNotes {
  encrypted: boolean;
  over4g: boolean;
  bigMedia: boolean;
  ranged: boolean;
  skipped: number;
}
export function notesOf(book: Book, plan: BookPlan): BookNotes {
  return {
    encrypted: originBooks(book).some((b) => b.sources.some((s) => s.enc)),
    over4g: planSize(plan) > FAT32_MAX,
    bigMedia: plan.entries.some((e) => e.sub == null && (e.size ?? 0) >= BIG_MEDIA && isAvPage(e.page)),
    ranged: isVirtual(book) && book.pages.some((p) => p.a != null || p.b != null),
    skipped: plan.skipped,
  };
}

export function sizeText(n: number): string {
  if (n < 1024 ** 2) return Math.max(n > 0 ? 1 : 0, Math.round(n / 1024)) + ' KB';
  if (n < 1024 ** 3) return (n / 1024 ** 2).toFixed(1) + ' MB';
  return (n / 1024 ** 3).toFixed(1) + ' GB';
}
