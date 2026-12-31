import type { Ctx } from '../types/ctx.ts';
import type { Book, DirRef, Page } from '../types/model.ts';
import type { ImageResource, ResourceResolver, ScanGroup } from '../types/provider.ts';
import { fileOf, isAvPage } from '../core/model.ts';
import { scan } from '../core/scan.ts';
import { fileIn, fsOf } from '../core/handles.ts';
import { newBook, folderSource } from '../core/normalize.ts';
import { allPages, keyOf, isLoose, isWhole, down, makePage } from '../core/sources.ts';
import { norm, coverName, pathTail, planGrade, assign, overlap, digest, isMedia as mediaName } from '../core/match.ts';
import { idle } from '../core/async.ts';
import { books, background } from '../core/books.ts';
import { expired } from '../core/status.ts';
import { kindsOf } from './criteria.ts';
import { packLinks, recoverPacks } from '../pack/recovery.ts';
import { fmt, t } from '../core/locale.ts';
import { slicer, queue, onSweep, wake, repointing } from './sweep.ts';

import type { Candidate, RestoreSlot, MatchPair } from '../core/recoveryplan.ts';
import type { LinkBatch } from './relink.ts';
import { bookDraft } from '../core/shape.ts';
import { bindingGuard } from '../core/importcommit.ts';

export async function candidates(dir: DirRef, progress?: (n: number) => void): Promise<Candidate[]> {
  const out: Candidate[] = [];
  for await (const g of scan(dir)) {
    out.push({ ...g, names: g.pages.map((p) => p.name) });
    progress?.(out.length);
  }
  return out;
}
const covers = new WeakMap<Candidate, File | null>();
const readFile = (c: Candidate, name: string) => (c.dir ? fileIn(c.dir, name).catch(() => null) : null);
async function coverFile(c: Candidate) {
  if (!covers.has(c)) {
    const name = coverName(c.names);
    const file = name ? await readFile(c, name) : null;
    covers.set(c, file);
    c.size = file?.size ?? null;
  }
  return covers.get(c);
}
export function candCover(
  resolver: ResourceResolver,
  c: { dir?: DirRef; names: readonly string[] },
): Promise<ImageResource> {
  const page = makePage('', coverName(c.names)!);
  return resolver.openImage(newBook({ title: '', sources: [folderSource(c)], pages: [page] }), page);
}
export async function matchPair(slot: RestoreSlot, cand: Candidate, signal?: AbortSignal): Promise<MatchPair> {
  signal?.throwIfAborted();
  const { book, source, merged, t } = slot;
  const fp = t.fp?.cover;
  if (fp?.hash && cand.hash === undefined) {
    const file = await coverFile(cand);
    if (!file) cand.hash = null;
    else if (fp.size == null || file.size === fp.size) cand.hash = await digest(file).catch(() => null);
  }
  const plan = planGrade(t, cand);
  if (plan.needed.length) {
    const first = coverName(cand.names);
    const sizes = (cand.sizes ??= new Map<string, number | null>());
    for (const name of plan.needed) {
      signal?.throwIfAborted();
      if (sizes.has(name)) continue;
      const file = name === first ? await coverFile(cand) : await readFile(cand, name);
      sizes.set(name, file?.size ?? null);
    }
  }
  signal?.throwIfAborted();
  const near = pathTail(merged ? source.path : book.path, cand.path);
  return { book, source, merged, cand, near, ...plan.finish(cand.sizes) };
}
export function slotsOf(b: Book, want?: ((title: string | null) => boolean) | null, all = false): RestoreSlot[] {
  if (isLoose(b)) return [];
  let ex: boolean | undefined = all;
  return b.sources
    .filter(
      (s) =>
        s.locator?.provider !== 'pack' &&
        (!want || want(isWhole(b, s) ? b.title : s.title)) &&
        ((ex ??= expired(b)) || down(b, s)),
    )
    .map((s): RestoreSlot =>
      !isWhole(b, s)
        ? {
            book: b,
            source: s,
            merged: true,
            t: {
              title: s.title,
              pages: allPages(b)
                .filter((p) => keyOf(p) === s.key)
                .map((p) => ({ name: fileOf(p), size: p.size })),
              fp: s.fp && { cover: s.fp },
            },
          }
        : { book: b, source: s, merged: false, t: b },
    );
}
export const allSlots = (): RestoreSlot[] => [...books.values()].flatMap((b) => slotsOf(b));
export async function pairs(slots: readonly RestoreSlot[], cands: readonly Candidate[]): Promise<MatchPair[]> {
  const byName = new Map<string, Candidate[]>();
  for (const c of cands) {
    const k = norm(c.title);
    let list = byName.get(k);
    if (!list) byName.set(k, (list = []));
    list.push(c);
  }
  const out: MatchPair[] = [];
  for (const x of slots) {
    const { t } = x,
      named = byName.get(norm(t.title)) ?? [];
    let exact = false;
    for (const c of named) {
      const pair = await matchPair(x, c);
      out.push(pair);
      if (pair.cover) exact = true;
    }
    if (exact) continue;
    const fp = t.fp?.cover;
    const media = t.pages.some((p) => Number.isFinite(p.size) && mediaName(p.name))
      ? t.pages.filter((p) => mediaName(p.name)).map((p) => p.name)
      : [];
    if (!fp?.hash && !media.length) continue;
    const seen = new Set(named);
    for (const c of cands) {
      if (seen.has(c)) continue;
      const similar =
        fp?.hash &&
        Math.abs(c.names.length - t.pages.length) <= Math.max(2, t.pages.length * 0.1) &&
        (c.size === undefined ? (await coverFile(c))?.size : c.size) === fp.size;
      if (!similar && (!media.length || overlap(media, c.names.filter(mediaName)) < 0.5)) continue;
      const pair = await matchPair(x, c);
      if (pair.level) out.push(pair);
    }
  }
  return out;
}
export const lostPacks = (list: Iterable<Book> = books.values()) =>
  packLinks(list).filter(({ book, source }) => down(book, source));
export async function collectPacks(dir: DirRef, batch: LinkBatch, broken: string[]): Promise<void> {
  const drafts = new Map<Book, { book: Book; valid: () => boolean }>();
  const links = packLinks(books.values());
  for (const { book, source } of links)
    if (down(book, source) && !drafts.has(book)) {
      drafts.set(book, { book: bookDraft(book), valid: bindingGuard(book) });
    }
  if (!drafts.size) return;
  const owners = new Map<Book, Book>();
  for (const [book, d] of drafts) owners.set(d.book, book);
  const groups = new Set(links.filter((l) => drafts.has(l.book)).map((l) => l.source.locator?.group));
  for (const { book, source } of links)
    if (!drafts.has(book) && groups.has(source.locator?.group)) {
      const draft = bookDraft(book);
      owners.set(draft, book);
      drafts.set(book, { book: draft, valid: bindingGuard(book) });
    }
  const done = await recoverPacks(
    packLinks([...books.values()].map((b) => drafts.get(b)?.book ?? b)),
    dir,
    fsOf(),
    (x) => {
      const why = x.missing?.length
        ? fmt('packImportMissing', { names: x.missing.join(t('packImportSep')) })
        : x.error === 'AmbiguousVolumes'
          ? t('packImportAmbiguous')
          : '';
      broken?.push(why ? fmt('packImportItem', { name: x.name, why }) : x.name);
    },
    (b) => {
      const owner = owners.get(b);
      return owner ? !!drafts.get(owner)?.valid() : books.get(b.id) === b;
    },
  );
  for (const draft of done) {
    const book = owners.get(draft);
    if (!book) continue;
    const { valid } = drafts.get(book)!;
    if (!valid()) continue;
    for (const [i, s] of draft.sources.entries()) {
      const old = book.sources[i];
      if (s.locator?.generation !== old.locator?.generation) batch.pack(book, old, draft, s, valid);
    }
  }
}
export async function autoMatch(group: ScanGroup, possible: Iterable<Book>, signal: AbortSignal): Promise<MatchPair[]> {
  const k = norm(group.title),
    slots = [...possible].flatMap((b) => slotsOf(b, (x) => norm(x) === k));
  if (!slots.length) return [];
  const c: Candidate = { ...group, names: group.pages.map((p) => p.name) },
    ps: MatchPair[] = [];
  for (const slot of slots) ps.push(await matchPair(slot, c, signal));
  return assign(ps).filter((p) => p.level === 2);
}
export function installSizes(ctx: Pick<Ctx, 'disk' | 'on' | 'resolver'>): void {
  const tried = new WeakSet<Page>(),
    hasMedia = (b: Book): boolean => {
      const k = kindsOf(b);
      return k.has('video') || k.has('audio');
    },
    unsized = (b: Book): boolean =>
      hasMedia(b) && !expired(b) && b.pages.some((p) => isAvPage(p) && !Number.isFinite(p.size) && !tried.has(p));
  let sizing = false,
    resize = false;
  async function sweepSizes(): Promise<void> {
    if (sizing) {
      resize = true;
      return;
    }
    sizing = true;
    resize = false;
    const slice = slicer();
    try {
      for (const b of [...books.values()]) {
        await slice.tick();
        if (!books.has(b.id) || !unsized(b)) continue;
        await ctx.disk.turn();
        if (!books.has(b.id) || !unsized(b)) continue;
        await queue(async () => {
          const pages = b.pages,
            current = () => books.get(b.id) === b && b.pages === pages && !repointing.has(b);
          let n = 0;
          for (const p of pages) {
            if (!isAvPage(p) || Number.isFinite(p.size) || tried.has(p)) continue;
            await idle(2000, 50);
            if (!current()) return;
            tried.add(p);
            try {
              const { size } = await ctx.resolver.stat(b, p);
              if (!current()) {
                tried.delete(p);
                return;
              }
              p.size = size;
              n++;
            } catch (e) {
              const name = (e as { name?: string } | null)?.name;
              if (name === 'TimeoutError' || name === 'NotAllowedError') break;
            }
          }
          if (n && current()) await background([b], ['pages']);
        });
        slice.rest();
      }
    } finally {
      sizing = false;
      if (resize) setTimeout(sweepSizes, 800);
    }
  }
  onSweep('sizes', sweepSizes);
  setTimeout(sweepSizes, 4000);
  ctx.on('books', () => wake('sizes'));
}
