import type { Ctx } from '../types/ctx.ts';
import type { Book, FavoritePlaylist, Page, PageName, PlaylistRun, TempPlaylist } from '../types/model.ts';
import type { DocFilterApi, DocListApi } from './types.ts';
import type { DocExt, DocItem } from '../types/doc.ts';
import type { QueueEntry } from '../media/types.ts';
import {
  docFiltering,
  docExtsOf,
  documentRows,
  resolveDocument,
  editTemp,
  openTemp,
  replaceTemp,
} from '../core/doclist.ts';
import { docIndexes } from '../core/docreader.ts';
import { pageNumber } from '../core/pageindex.ts';
import {
  cleanTempPlaylists,
  editRuns,
  favoriteRuns,
  favoritesOf,
  refKey,
  runsCount,
  runsItems,
  sameRuns,
} from '../core/playlist.ts';
import type { FavoriteItemRef, RunCommand } from '../core/playlist.ts';
import { listStore, favoriteEdit } from '../core/liststore.ts';
import { applyReferenceDelta } from '../core/references.ts';
import { arranger } from '../media/queuesort.ts';
import { listName } from '../ui/listswitch.ts';

interface Documents {
  docLists: FavoritePlaylist[];
  tempDocLists: TempPlaylist[];
  docListNow: string | null;
}
const current = (s: Documents) => s.docLists.find((f) => f.id === s.docListNow) ?? null;
const head = (s: Documents) => s.tempDocLists[0];
const refOf = (x: DocItem): FavoriteItemRef => ({ book: x.book.id, page: x.page.name });
const trimmed = (name: string | null | undefined) =>
  String(name ?? '')
    .trim()
    .slice(0, 60);
export function docList(ctx: Ctx): DocListApi {
  const { get, put } = ctx;
  const store = listStore<Documents>(
    ctx,
    { docLists: favoritesOf, tempDocLists: cleanTempPlaylists, docListNow: (v) => (typeof v === 'string' ? v : null) },
    (before, remote) => {
      const old = current(before),
        prior = old ?? head(before);
      if (prior?.id !== source() || !sameRuns(prior?.runs ?? [], runs())) invalidate();
      ctx.emit('docList', remote && old && !named().some((f) => f.id === old.id) ? old.name : undefined);
    },
  );
  const named = () => store.get().docLists,
    temps = () => store.get().tempDocLists,
    now = () => current(store.get());
  const source = () => now()?.id ?? temps()[0]?.id ?? null;
  const nowId = () => now()?.id ?? null;
  const runsOf = (id: string | null) => (id ? named().find((f) => f.id === id)?.runs : temps()[0]?.runs) ?? [];
  const runs = () => runsOf(nowId());
  const pageOf = (book: Book, name: PageName): Page | null => book.pages[pageNumber(book, name)] ?? null;
  const lookup = (id: string) => {
    const book = ctx.books.get(id);
    return book && !ctx.expired(book) ? book : undefined;
  };
  let rows: ReturnType<typeof documentRows> | undefined,
    selection: ReturnType<ReturnType<typeof documentRows>['select']> | undefined;
  const snapshot = () => (rows ??= documentRows(runs(), lookup));
  const resolve = (from: readonly PlaylistRun[]): DocItem[] =>
    from === runs() ? snapshot().items : documentRows(from, lookup).items;
  function invalidate() {
    rows = selection = undefined;
  }
  function marked(book: Book) {
    if (selection?.changed(book)) selection = undefined;
  }
  ctx.on('books', () => {
    if (rows?.stale()) invalidate();
  });
  ctx.on('marks', (book) => {
    if (rows?.stale(book.id)) invalidate();
    else marked(book);
  });
  ctx.on('synced', (book, keys) => {
    if (keys.some((k) => k === 'pages' || k === 'sources') && rows?.stale(book.id)) invalidate();
    if (keys.includes('bookmarks')) marked(book);
  });
  const docRefs = (book: Book, keep = -1): FavoriteItemRef[] =>
    docIndexes(book, (i) => ctx.fold.gone(i, book), keep).map((i) => ({ book: book.id, page: book.pages[i].name }));

  function changeNamed(fn: ReturnType<typeof favoriteEdit>) {
    return store.commit((s) => {
      const docLists = fn(s.docLists);
      if (!docLists) return null;
      return { ...s, docLists, docListNow: docLists.some((f) => f.id === s.docListNow) ? s.docListNow : null };
    });
  }
  function edit(op: RunCommand, namedId = nowId()): boolean {
    const before = runsOf(namedId),
      cur = nowId(),
      tempId = temps()[0]?.id,
      time = Date.now();
    if (namedId) {
      const update = favoriteEdit(
        namedId,
        (f) => {
          const next = editRuns(f.runs, op);
          return next === f.runs ? f : { ...f, runs: next };
        },
        op.kind === 'clear' ? summary(now()!) : undefined,
      );
      void store.commit((s) => {
        if ((current(s)?.id ?? null) !== cur) return null;
        const docLists = update(s.docLists);
        return docLists ? { ...s, docLists } : null;
      });
    } else {
      void store.commit((s) => {
        const first = head(s);
        if ((current(s)?.id ?? null) !== cur || (first?.id ?? 'default') !== (tempId ?? 'default')) return null;
        const base = first?.runs ?? [],
          next = editRuns(base, op);
        return next === base ? s : { ...s, tempDocLists: editTemp(s.tempDocLists, next, time, 'default') };
      });
    }
    return runsOf(namedId) !== before;
  }
  function replace(next: PlaylistRun[], guarded = false) {
    const id = crypto.randomUUID(),
      time = Date.now(),
      was = temps()[0];
    void store.commit((s) => {
      if (guarded && (current(s) || JSON.stringify(head(s)) !== JSON.stringify(was))) return null;
      return { ...s, tempDocLists: replaceTemp(s.tempDocLists, next, time, id), docListNow: null };
    });
  }
  const sorting = arranger(ctx, {
    items: () => snapshot().items.map((x): QueueEntry => ({ book: x.book, name: x.page.name })),
    source,
    edit,
    pageOf: (e) => pageOf(e.book, e.name),
    listed: () => true,
    indexOf: pageNumber,
    grouped: () => ctx.get('docGrouped'),
  });

  ctx.prefs.runtime('docTypes').runtime('docMarked');
  let query = '';
  const spec = () => ({ types: docExtsOf(get('docTypes')), marked: get('docMarked') === true, query });
  let types: DocExt[] | null = null,
    markedOnly = false,
    words = '';
  function selected() {
    const raw = get('docTypes'),
      on = get('docMarked') === true;
    if (!selection || types !== raw || markedOnly !== on || query !== words) {
      types = raw;
      markedOnly = on;
      words = query;
      selection = snapshot().select(spec());
    }
    return selection;
  }
  const filter: DocFilterApi = {
    get types() {
      return spec().types;
    },
    get marked() {
      return spec().marked;
    },
    get query() {
      return query;
    },
    filtering: () => docFiltering(spec()),
    get passes() {
      return selected().passes;
    },
    setTypes: (types: readonly DocExt[]) => put('docTypes', docExtsOf(types)),
    setMarked: (on) => put('docMarked', on),
    setQuery(text) {
      query = text;
    },
    clear() {
      put('docTypes', []);
      put('docMarked', false);
      query = '';
    },
  };

  const summary = (f: FavoritePlaylist) => ({ ...f, count: resolve(f.runs).length });
  const nameFor = (from: readonly PlaylistRun[], taken: readonly FavoritePlaylist[]): string =>
    listName(
      resolve(from).map((x) => ctx.title(x.book)),
      taken.map((f) => f.name),
    );

  return {
    filter,
    items: () => snapshot().items,
    includesBook: (book) => snapshot().hasBook(book.id),
    index: (book, page) => snapshot().index(book, page),
    firstMatch: () => selected().first,
    neighbors: (book, page) => selected().neighbors(book, page),
    live({ book, page }) {
      return lookup(book.id) === book ? resolveDocument(book, page.name) : null;
    },
    resolve,
    source,
    list: () => named().map(summary),
    temp: () => temps()[0]?.runs ?? [],
    async history() {
      const list = temps();
      return list.flatMap((x, i) => (runsCount(x.runs) ? [{ ...x, mine: i === 0, busy: false }] : []));
    },
    defaultName: (from) => nameFor(from ?? temps()[0]?.runs ?? [], named()),
    save(name, from, stay = false) {
      const base = (from ?? runs()).map((r) => ({ book: r.book, pages: [...r.pages] }));
      const created: FavoritePlaylist = {
        id: crypto.randomUUID(),
        name: trimmed(name) || nameFor(base, named()),
        runs: base,
        updatedAt: Date.now(),
      };
      void store.commit((s) => ({
        ...s,
        docLists: [...s.docLists, created],
        docListNow: stay ? s.docListNow : created.id,
      }));
      return summary(created);
    },
    add(id, more) {
      const n = runsCount(runsOf(id));
      edit({ kind: 'append', refs: runsItems(more) }, id);
      return runsCount(runsOf(id)) - n;
    },
    use(id) {
      if (id !== null && !named().some((f) => f.id === id)) return false;
      void store.commit((s) => (id !== null && !s.docLists.some((f) => f.id === id) ? null : { ...s, docListNow: id }));
      return true;
    },
    async openTemp(id) {
      const result = await store.commit((s) =>
        s.tempDocLists.some((t) => t.id === id)
          ? { ...s, tempDocLists: openTemp(s.tempDocLists, id), docListNow: null }
          : null,
      );
      return result === 'saved' ? false : null;
    },
    copyToTemp(id) {
      const time = Date.now(),
        key = crypto.randomUUID();
      if (!named().some((f) => f.id === id)) return false;
      void store.commit((s) => {
        const f = s.docLists.find((x) => x.id === id);
        return f ? { ...s, tempDocLists: replaceTemp(s.tempDocLists, f.runs, time, key), docListNow: null } : null;
      });
      return true;
    },
    async clearNamed(id, expected) {
      const target = named().find((x) => x.id === id);
      return (
        !!target &&
        (await changeNamed(favoriteEdit(id, (f) => ({ ...f, runs: [] }), expected ?? summary(target)))) === 'saved'
      );
    },
    rename(id, name) {
      const next = trimmed(name);
      if (!next) return false;
      void changeNamed(favoriteEdit(id, (f) => (f.name === next ? f : { ...f, name: next })));
      return true;
    },
    async remove(id, expected) {
      const f = named().find((x) => x.id === id);
      return !!f && (await changeNamed(favoriteEdit(id, () => null, expected ?? summary(f)))) === 'saved';
    },
    current() {
      const f = now();
      return f && { id: f.id, name: f.name };
    },
    addBooks(books) {
      return this.add(nowId(), favoriteRuns(books.filter((b) => !ctx.expired(b)).flatMap((b) => docRefs(b))));
    },
    opened(book, i) {
      const page = book.pages[i];
      if (!page) return;
      if (snapshot().index(book, page) < 0) this.opening(book, i);
    },
    opening(book, i) {
      const { name } = book.pages[i];
      if (!runsItems(this.temp()).some((x) => x.book === book.id && x.page === name))
        replace(favoriteRuns(docRefs(book, i)));
      else if (now()) this.use(null);
    },
    removeAll(list) {
      edit({ kind: 'remove', keys: new Set(list.map((x) => refKey(refOf(x)))) });
    },
    clear() {
      if (now()) edit({ kind: 'clear' });
      else if (runs().length) replace([], true);
    },
    move: sorting.move,
    arrangeBooks: sorting.arrangeBooks,
    arrangeFiles: sorting.arrangeFiles,
    remap(id, map) {
      void applyReferenceDelta({ pageMaps: new Map([[id, map]]) }).catch(() => ctx.sayKey('storage'));
    },
  };
}
