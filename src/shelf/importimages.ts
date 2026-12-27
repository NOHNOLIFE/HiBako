import type { HostPlatform } from '../types/platform.ts';
import type { Book, Bookmark } from '../types/model.ts';
import type { ScanGroup } from '../types/provider.ts';
import type { ImportPlan } from '../core/importplan.ts';
import { fileOf } from '../core/model.ts';
import { allPages, isMerged, keyOf } from '../core/sources.ts';
import { hibOf } from '../core/scan.ts';
import type { ScanHib } from '../core/scan.ts';
import { hibDir } from '../core/hibpath.ts';
import { readHib } from '../core/hib.ts';
import { copyKeys, copyMarks, hibPages, thumbsFor } from '../core/hibapply.ts';
import { customKey, defaultKey } from '../core/covers.ts';
import type { HibImage } from '../core/hib.ts';
import type { KeepKind } from '../core/thumbkeys.ts';
import type { BookPlan, PlanOptions } from '../core/exportplan.ts';
import { planBook } from '../core/exportplan.ts';
import { rulesFor } from '../core/filename.ts';
import { storage } from '../core/store.ts';
import type { NameRules } from '../core/filename.ts';

interface ThumbRec {
  blob: Blob;
  w: number;
  h: number;
}
export async function keepsakes(
  plan: ImportPlan,
  found: ScanHib,
  opts: { platform: HostPlatform; fresh: boolean; custom?: boolean; twin?: Book },
): Promise<boolean> {
  const book = plan.book,
    store = storage().thumbs,
    pageOf = hibPages(book, found, found.hib),
    items: Array<{ key: string; value: ThumbRec }> = [],
    done = new Set<string>();
  let pic: { name: string; src?: string; r: number } | null = null;
  const free = async (key: string, kind: KeepKind): Promise<boolean> =>
    opts.fresh || (kind === 'custom' && !!opts.custom) || !(await store.get(key));
  for (const t of thumbsFor(book, found.hib, pageOf)) {
    if (!(await free(t.key, t.kind))) {
      done.add(t.key);
      continue;
    }
    const blob = await found.image(t.img.img);
    if (!blob) continue;
    items.push({ key: t.key, value: { blob, w: t.img.w, h: t.img.h } });
    done.add(t.key);
    const c = found.hib.thumbs?.cover,
      name = t.kind === 'cover' && c?.pic != null ? pageOf(c.pic) : null;
    if (name != null) pic = { name, ...(c?.src && { src: c.src }), r: t.img.h / t.img.w };
  }
  const tw = opts.fresh ? opts.twin : undefined;
  if (tw) {
    const plan = exportedPlan(tw, pageOf, opts.platform);
    for (const c of copyKeys(tw, book, { pathOf: plan.pathOf, pageOf })) {
      if (done.has(c.to)) continue;
      const rec = await store.get(c.from);
      if (!rec?.blob) continue;
      items.push({ key: c.to, value: { blob: rec.blob, w: rec.w, h: rec.h } });
      done.add(c.to);
      const f = c.kind === 'cover' && tw.fp?.thumb && tw.fp.pic != null ? plan.pathOf(tw.fp.pic) : null,
        name = f != null ? pageOf(f) : null;
      if (name != null) pic = { name, ...(tw.fp?.src && { src: tw.fp.src }), r: rec.h / rec.w };
    }
  }
  plan.thumbs.push(...items);
  if (opts.fresh && pic && done.has(defaultKey(book.id))) {
    book.fp = { cover: book.fp?.cover, thumb: true, pic: pic.name, ...(pic.src && { src: pic.src }) };
    book.coverRatio = pic.r;
  }
  return done.has(customKey(book.id));
}
const RULES: NameRules[] = ['windows', 'mac', 'linux'];
const EXPORT_OPTS: ReadonlyArray<Omit<PlanOptions, 'rules'>> = [
  {},
  { naming: 'seq' },
  { volumes: false },
  { volumes: false, naming: 'seq' },
];
function exportedPlan(book: Book, pageOf: (file: string) => string | null, platform: HostPlatform): BookPlan {
  const rules = rulesFor(platform),
    names = allPages(book).map((p) => p.name);
  let best: BookPlan | null = null,
    most = -1;
  for (const o of EXPORT_OPTS) {
    const plan = planBook(book, { rules, ...o }),
      n = names.filter((x) => {
        const f = plan.pathOf(x);
        return f != null && pageOf(f) != null;
      }).length;
    if (n > most) ((best = plan), (most = n));
  }
  return best!;
}
export function exportedVolumes(book: Book): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const rules of RULES)
    for (const naming of ['keep', 'seq'] as const) {
      const plan = planBook(book, { rules, naming });
      for (const p of allPages(book)) {
        const at = plan.pathOf(p.name),
          i = at?.lastIndexOf('/') ?? -1;
        if (!at || i < 0) continue;
        const k = keyOf(p);
        let set = out.get(k);
        if (!set) out.set(k, (set = new Set()));
        set.add(at.slice(0, i));
      }
    }
  return out;
}

type ThumbCopy = { to: string; from: string } | { to: string; img: HibImage; box: ScanHib };
function copyVolumeMarks(
  book: Book,
  vols: ReadonlyArray<{ group: ScanGroup; key: string }>,
  singles: ReadonlyMap<ScanGroup, Book | undefined>,
  thumbs: ThumbCopy[],
): number {
  const has = new Set(allPages(book).map((p) => p.name)),
    out: Bookmark[] = [];
  for (const { group, key } of vols) {
    const at = (file: string): string | null => {
      const p = key ? key + '/' + file : file;
      return has.has(p) ? p : null;
    };
    const lib = singles.get(group);
    if (lib && !isMerged(lib)) {
      const files = new Map(allPages(lib).map((p) => [p.name, fileOf(p)]));
      out.push(
        ...copyMarks(
          lib.bookmarks,
          (page) => (files.has(page) ? at(files.get(page)!) : null),
          undefined,
          (m, c) => thumbs.push({ from: lib.id + ':bm:' + m.id, to: book.id + ':bm:' + c.id }),
        ),
      );
      continue;
    }
    const found = hibOf(group);
    if (!found) continue;
    const dir = hibDir(group, found),
      marks =
        readHib(found.hib, {
          pageOf: (f) => {
            const i = f.lastIndexOf('/');
            return (i < 0 ? '' : f.slice(0, i)) === dir ? at(f.slice(i + 1)) : null;
          },
        }).patch.bookmarks ?? [];
    out.push(
      ...copyMarks(
        marks,
        (p) => p,
        undefined,
        (m, c) => {
          const img = found.hib.thumbs?.bm?.[m.id];
          if (img) thumbs.push({ to: book.id + ':bm:' + c.id, img, box: found });
        },
      ),
    );
  }
  book.bookmarks.push(...out);
  return out.length;
}
export async function copyVolumeImages(
  plan: ImportPlan,
  vols: Parameters<typeof copyVolumeMarks>[1],
  singles: Parameters<typeof copyVolumeMarks>[2],
): Promise<void> {
  const list: ThumbCopy[] = [];
  copyVolumeMarks(plan.book, vols, singles, list);
  const store = storage().thumbs,
    items = plan.thumbs;
  for (const c of list) {
    if ('from' in c) {
      const rec = await store.get(c.from);
      if (rec?.blob) items.push({ key: c.to, value: { blob: rec.blob, w: rec.w, h: rec.h } });
    } else {
      const blob = await c.box.image(c.img.img);
      if (blob) items.push({ key: c.to, value: { blob, w: c.img.w, h: c.img.h } });
    }
  }
}
