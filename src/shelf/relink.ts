import type { Book, DirRef, FolderBook, Source } from '../types/model.ts';
import type { ScanGroup } from '../types/provider.ts';
import type { ImportJob } from '../core/importqueue.ts';
import type { ImportPlan } from '../core/importplan.ts';
import { fsOf, sameEntry } from '../core/handles.ts';
import { books, pull } from '../core/books.ts';
import { commitImport, importSnapshot, bindingGuard } from '../core/importcommit.ts';
import { isLoose, isMerged, isWhole, allPages, keyOf, settle } from '../core/sources.ts';
import { bookDraft, materializeShape, planBookShape } from '../core/shape.ts';
import { emit } from '../core/events.ts';
import { forgetPages } from '../reader/thumbs.ts';
import { current, here } from '../reader/session.ts';
import { pagesChanged } from '../reader/bookevents.ts';
import { sortDraft, sortRequests } from '../reader/sort.ts';
import { identify } from '../pack/binding.ts';
import { LibraryError } from '../core/library.ts';
import { observeSource } from '../core/refresh.ts';

export const sameDir = async (a: DirRef | null | undefined, b: DirRef | null | undefined): Promise<boolean> =>
  !!a && !!b && sameEntry(a, b);
export const isPackGroup = (g: Pick<ScanGroup, 'locator'>): boolean => g.locator?.provider === 'pack';
export const sourceMatches = (
  source: Source,
  group: Pick<ScanGroup, 'title' | 'dir' | 'locator' | 'file'>,
): false | Promise<boolean> => {
  if (!isPackGroup(group))
    return !isPackGroup(source) && source.title === group.title && sameDir(source.dir, group.dir);
  const a = source.locator,
    b = group.locator!;
  if (a?.provider !== 'pack' || a.uri !== b.uri || !source.file?.length || !group.file?.length) return false;
  if (a.group && b.group)
    return a.group === b.group && (a.generation ?? 0) <= (b.generation ?? 0) && Promise.resolve(true);
  return identify(source.file, group.file, (x, y) => fsOf().isSameEntry(x, y)).then((x) => x === 'same');
};

export const folder = (book: Book | undefined): FolderBook | undefined =>
  book && !book.virtual && !isLoose(book) ? book : undefined;

export async function saveDraft(
  target: Book | undefined,
  build: () => Promise<ImportPlan> | ImportPlan,
  job?: ImportJob,
) {
  const bound = target && bindingGuard(target);
  for (let n = 0; n < 4; n++) {
    job?.check();
    if (bound && !bound()) break;
    const snapshot = importSnapshot(target);
    const wait = <T>(p: Promise<T>) => (job ? job.wait(p) : p);
    const plan = await wait(Promise.resolve(build()));
    job?.check();
    const active = () => !job?.signal.aborted && (!bound || bound());
    if (!(await wait(sortDraft(plan.book, active)))) continue;
    job?.check();
    const anchor = target === current ? here() : null;
    if ((await commitImport(snapshot, plan, job?.check)) === 'saved') {
      if (target) {
        sortRequests.delete(target);
        forgetPages(target.id + ':');
        pagesChanged(
          target,
          ['sources', 'pages', ...(plan.adopted ? ['bookmarks', 'sort', 'tags', 'mediaPos', 'subPick', 'seen'] : [])],
          plan.pos ?? anchor,
        );
        emit('marks', target);
      }
      return { book: target ?? plan.book, plan };
    }
    job?.check();
    if (!target) break;
    await wait(pull([target.id]));
  }
  throw new LibraryError('conflict');
}

interface LinkEntry {
  cand: ScanGroup;
  source: Source;
  valid: () => boolean;
}
interface Pending {
  links: Map<Source, LinkEntry>;
  packs: Map<Source, { fresh: Source; draft: Book; valid: () => boolean }>;
}
export function linkBatch() {
  const per = new Map<Book, Pending>();
  function item(b: Book) {
    let p = per.get(b);
    if (!p) per.set(b, (p = { links: new Map(), packs: new Map() }));
    return p;
  }
  return {
    add(book: Book, cand: ScanGroup, source: Source, valid = observeSource(source).valid) {
      item(book).links.set(source, { cand, source, valid });
    },
    pack(book: Book, source: Source, draft: Book, fresh: Source, valid: () => boolean) {
      item(book).packs.set(source, { draft, fresh, valid });
    },
    async flush(done = new Set<string>()) {
      let failure: unknown;
      for (const [b, { links, packs }] of per) {
        const book = folder(b);
        if (!book || books.get(b.id) !== b) continue;
        const paired = new Map<ScanGroup, Source>(),
          sources = new Set(book.sources);
        for (const { source, cand, valid } of links.values())
          if (valid() && sources.has(source) && !paired.has(cand)) paired.set(cand, source);
        const restored = [...packs].filter(([s, p]) => sources.has(s) && p.valid());
        if (!paired.size && !restored.length) continue;
        try {
          await saveDraft(book, () => {
            const next = paired.size
              ? materializeShape(
                  planBookShape(
                    [...paired.keys()],
                    {
                      at: isMerged(book) ? 'multiple' : 'folder',
                      root: book.path ?? '',
                      title: book.title,
                    },
                    book,
                    'link',
                    paired,
                  ),
                )
              : bookDraft(book);
            const times = new Map<string, number | undefined>(),
              keys = new Set<string>();
            for (const [s, { fresh, draft }] of restored) {
              const i = next.sources.findIndex((x) => x.key === s.key);
              next.sources[i] = fresh;
              keys.add(s.key);
              if (isWhole(next, s)) next.path = draft.path;
            }
            for (const d of new Set(restored.map(([, p]) => p.draft)))
              for (const p of allPages(d)) times.set(p.name, p.lastModified);
            if (keys.size) {
              for (const p of allPages(next)) if (keys.has(keyOf(p))) p.lastModified = times.get(p.name);
              delete next.folderTime;
              settle(next);
            }
            return { book: next, thumbs: [] };
          });
          done.add(b.id);
        } catch (e) {
          failure ??= e;
        }
      }
      per.clear();
      if (failure) throw failure;
      return done;
    },
  };
}
export type LinkBatch = ReturnType<typeof linkBatch>;
