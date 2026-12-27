import type { Book, Bookmark, LooseBook, PlaylistRun, ThumbRecord } from '../types/model.ts';
import { planLooseMerge } from './looseplan.ts';
import { append, favoriteRuns, runsItems, refKey } from './playlist.ts';
import { keepBook, keepKind } from './thumbkeys.ts';
import { isLoose } from './sources.ts';

export function validMark(m: Bookmark): boolean {
  if (!m || typeof m.id !== 'string' || !m.id || typeof m.page !== 'string' || !m.page) return false;
  if ('x' in m && m.x !== undefined && (m.f == null || !Number.isFinite(m.x) || m.x < 0 || m.x > 1)) return false;
  const values = [m.t, m.at, m.f].filter((v) => v !== undefined);
  return values.length === 1 && Number.isFinite(values[0]) && values[0] >= 0 && (m.f === undefined || m.f <= 1);
}

export function markPages(book: Book | undefined): Map<string, string> {
  const pages = new Map<string, string>();
  if (!book) return pages;
  for (const m of book.bookmarks) if (validMark(m)) pages.set(m.id, m.page);
  return pages;
}

export function restoreMap(local?: LooseBook, incoming?: LooseBook) {
  const album = incoming && planLooseMerge(local, incoming),
    target = local?.id ?? incoming?.id,
    occupied = new Set(album?.pages.map((p) => p.name)),
    marks = new Map<string, string>();
  const book = (id: string) => (id === incoming?.id ? target! : id);
  function page(id: string, name: string): string {
    if (!album || id !== incoming?.id) return name;
    const mapped = album.mapping.get(name);
    if (!mapped && occupied.has(name)) throw new RangeError('unresolved album reference');
    return mapped ?? name;
  }
  if (incoming) {
    const mine = markPages(local);
    const refs = incoming.bookmarks.filter(validMark),
      ids = new Set(refs.map((m) => m.id));
    if (refs.length !== ids.size) throw new RangeError('duplicate bookmark');
    for (const m of refs) {
      const name = page(incoming.id, m.page);
      let id = m.id;
      if (mine.has(id) && mine.get(id) !== name) {
        id = JSON.stringify([incoming.id, m.id, name]);
        if (ids.has(id) || (mine.has(id) && mine.get(id) !== name)) throw new RangeError('bookmark collision');
      }
      marks.set(m.id, id);
    }
  }
  const mark = (id: string) => marks.get(id) ?? id;
  function frame(value: string) {
    const at = value.lastIndexOf('@');
    return value.startsWith('bm:') && at > 3 ? 'bm:' + mark(value.slice(3, at)) + value.slice(at) : value;
  }

  function rewrite(input: Book): Book {
    if (input.virtual) {
      if (!album) return input;
      return {
        ...input,
        pages: input.pages.map((p) =>
          p.ref.book !== incoming?.id
            ? p
            : {
                ...p,
                ref: { ...p.ref, book: book(p.ref.book), page: page(p.ref.book, p.ref.page) },
              },
        ),
      };
    }
    if (!isLoose(input) || !album || input.id !== incoming?.id) return input;
    const name = (p: string) => page(input.id, p);
    const map = <T extends { page: string }>(entries: T[]) => entries.map((x) => ({ ...x, page: name(x.page) }));
    const { customCover, fp } = input;
    return {
      ...input,
      id: book(input.id),
      pages: album.pages,
      bookmarks: map(input.bookmarks).map((m) => ({ ...m, id: mark(m.id) })),
      mediaPos: map(input.mediaPos),
      subPick: map(input.subPick),
      ...(input.docPos && { docPos: map(input.docPos) }),
      ...(input.encPick && { encPick: map(input.encPick) }),
      ...(customCover && { customCover: { ...customCover, bm: customCover.bm && mark(customCover.bm) } }),
      ...(fp && { fp: { ...fp, ...(fp.pic && { pic: name(fp.pic) }), ...(fp.src && { src: frame(fp.src) }) } }),
    };
  }

  function runs(list: PlaylistRun[]) {
    const mapped = runsItems(list).map((x) => ({ book: book(x.book), page: page(x.book, x.page) }));
    return favoriteRuns(append([], mapped, refKey).list);
  }
  function thumb(item: { key: string; value: ThumbRecord }) {
    const { key, value } = item,
      id = keepBook(key);
    if (!id || id !== incoming?.id) return item;
    const kind = keepKind(key),
      rest = key.slice(id.length + 1);
    const suffix = kind === 'bm' ? 'bm:' + mark(rest.slice(3)) : kind === 'vt' ? 'vt:' + page(id, rest.slice(3)) : rest;
    return { key: book(id) + ':' + suffix, value: value.src ? { ...value, src: frame(value.src) } : value };
  }
  return { book, page, rewrite, runs, thumb, aliases: album?.aliases ?? false };
}
export type RestoreMap = ReturnType<typeof restoreMap>;
