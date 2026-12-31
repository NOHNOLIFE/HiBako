import type { Book, FavoritePlaylist, Page, PageName, PlaylistRun, TempPlaylist } from '../types/model.ts';
import type { Ctx } from '../types/ctx.ts';
import type { QueueEventKey } from '../types/events.ts';
import type { SessionSchema } from '../types/prefs.ts';
import type { QueueEntry, QueueFavoritesApi } from './types.ts';
import { extend } from '../core/lang.ts';
import {
  append,
  cleanRuns,
  cleanTempPlaylists,
  favoriteCount,
  favoritesOf,
  favoriteRuns,
  editRuns,
  remapRuns,
  runsCount,
  runsItems,
  sameRuns,
} from '../core/playlist.ts';
import { mapFor } from '../core/referenceLog.ts';
import { favoriteEdit, listStore } from '../core/liststore.ts';
import type { RunCommand } from '../core/playlist.ts';
import { say } from '../ui/dom.ts';
import { listName } from '../ui/listswitch.ts';
import { createTempStore } from '../core/tempstore.ts';
import { carryLast, lastIn } from '../core/listlast.ts';

extend({
  qFavGone: [
    'None of the files in this list can be found',
    '这个列表里的文件都找不到了',
    'このリストのファイルはどれも見つかりません',
    '이 목록의 파일을 하나도 찾을 수 없습니다',
  ],
});
const SESSION = 'mv2:tempList' as const;
type Own = SessionSchema['mv2:tempList'];

export interface PlaylistHandoff {
  playlist?: string | null;
  tempListId?: string;
  listRuns?: readonly PlaylistRun[];
}
export interface FavoritesEnv {
  items(): QueueEntry[];
  cleared(): void;
  replace(items: QueueEntry[]): void;
  indexOf(book: Book, name: PageName): number;
  playable(page: Page | null | undefined): boolean;
  oks(items?: readonly QueueEntry[]): boolean[];
  go(k: number, play: boolean, resume?: boolean): unknown;
  emit(key: QueueEventKey): void;
  keyOf(e: QueueEntry): string;
  hasTrackIn(items: readonly QueueEntry[]): boolean;
  afterRemoteSync(items: readonly QueueEntry[]): void;
}
export interface Favorites {
  api: QueueFavoritesApi;
  listId(): string;
  edit(op: RunCommand): boolean;
  refresh(): void;
  replaceTemp(items: readonly QueueEntry[]): void;
  clearCurrent(): boolean;
}

const cloneRuns = (runs: readonly PlaylistRun[]): PlaylistRun[] =>
  runs.map((r) => ({ book: r.book, pages: [...r.pages] }));

export function favorites(
  ctx: Ctx,
  { items, cleared, replace, indexOf, playable, oks, go, emit, keyOf, hasTrackIn, afterRemoteSync }: FavoritesEnv,
  handoff?: PlaylistHandoff | null,
): Favorites {
  const { get, put } = ctx;
  ctx.prefs.add('playlist', null, true);

  let cur: string | null = get('playlist'),
    generation = 0,
    quiet = false;
  const store = listStore<{ playlists: FavoritePlaylist[] }>(ctx, { playlists: favoritesOf }, (before, remote) => {
    const was = before.playlists.find((f) => f.id === cur),
      hadTrack = hasTrackIn(items());
    if (cur && !sets().some((f) => f.id === cur)) {
      cur = null;
      generation++;
      put('playlist', null);
      refresh();
      if (remote) {
        if (hadTrack) afterRemoteSync(items());
        ctx.emit('playlistGone', was?.name ?? '');
      }
    } else if (cur && !sameRuns(was?.runs ?? [], currentRuns())) {
      refresh();
      if (remote && hadTrack) afterRemoteSync(items());
    }
    if (!quiet) emit('favorites');
  });
  const sets = () => store.get().playlists;
  if (!sets().some((f) => f.id === cur)) cur = null;
  const temp = createTempStore<PlaylistRun[], TempPlaylist>({
    sessionKey: SESSION,
    key: 'tempPlaylists',
    host: ctx.host.windows,
    clean: cleanTempPlaylists,
    remap: (runs, d) => remapRuns(runs, mapFor(d)),
    changed() {
      if (!cur) refresh();
      emit('favorites');
    },
    failed: () => ctx.sayKey('storage'),
    empty: () => [],
    isEmpty: (v) => !runsCount(v),
    same: sameRuns,
    clone: cloneRuns,
    valueOf: (e) => e.runs,
    entry: (id, runs, updatedAt) => ({ id, runs, updatedAt }),
    pack: (o): Own => ({ id: o.id, runs: o.value, fresh: o.fresh }),
    unpack(raw) {
      const o = raw as Partial<Own> | null;
      return o && typeof o.id === 'string' ? { id: o.id, value: cleanRuns(o.runs), fresh: o.fresh === true } : null;
    },
    from: handoff?.listRuns ? cloneRuns(handoff.listRuns) : null,
    tempId: handoff?.tempListId ?? null,
  });

  const runsOfEntries = (list: readonly QueueEntry[]): PlaylistRun[] =>
    favoriteRuns(list.map((e) => ({ book: e.book.id, page: e.name })));

  function resolve(runs: readonly PlaylistRun[]): QueueEntry[] {
    const found: QueueEntry[] = [];
    for (const x of runsItems(runs)) {
      const book = ctx.books.get(x.book);
      if (!book) continue;
      if (indexOf(book, x.page) >= 0) found.push({ book, name: x.page });
    }
    return append([], found, keyOf).list;
  }
  function liveCount(runs: readonly PlaylistRun[]): number {
    let n = 0;
    for (const x of runsItems(runs)) {
      const book = ctx.books.get(x.book);
      if (!book || ctx.expired(book)) continue;
      const i = indexOf(book, x.page);
      if (i >= 0 && playable(book.pages[i])) n++;
    }
    return n;
  }
  const runsOf = (id: string | null): readonly PlaylistRun[] =>
      id ? (sets().find((f) => f.id === id)?.runs ?? []) : temp.get(),
    currentRuns = () => runsOf(cur);

  const initial = resolve(currentRuns());
  if (initial.length) replace(initial);

  function refresh() {
    const next = resolve(currentRuns()),
      old = items();
    if (next.length !== old.length || next.some((e, i) => e.book !== old[i].book || e.name !== old[i].name))
      replace(next);
  }
  const listId = () => cur ?? temp.id(),
    source = () => generation + ':' + listId();
  function change(fn: ReturnType<typeof favoriteEdit>, optimistic = true) {
    return store.commit((s) => {
      const playlists = fn(s.playlists);
      return playlists ? { playlists } : null;
    }, optimistic);
  }
  const summary = (f: FavoritePlaylist) => ({ ...f, count: liveCount(f.runs) });
  function edit(op: RunCommand, id = cur): boolean {
    const before = runsOf(id);
    if (id) {
      const target = sets().find((f) => f.id === id);
      if (!target) return false;
      void change(
        favoriteEdit(
          id,
          (f) => {
            const runs = editRuns(f.runs, op);
            return f.runs === runs ? f : { ...f, runs };
          },
          op.kind === 'clear' ? summary(target) : undefined,
        ),
      );
    } else {
      const next = editRuns(temp.get(), op);
      if (next === temp.get()) return false;
      temp.set(next);
      refresh();
      emit('favorites');
    }
    return before !== runsOf(id);
  }
  const nameFor = (runs: readonly PlaylistRun[], taken: readonly FavoritePlaylist[]): string =>
    listName(
      resolve(runs)
        .filter((e) => !ctx.expired(e.book))
        .map((e) => ctx.title(e.book)),
      taken.map((f) => f.name),
    );
  function applyRuns(runs: readonly PlaylistRun[], play: boolean): void {
    const list = resolve(runs);
    replace(list);
    emit('favorites');
    if (runsCount(runs) && !liveCount(runs)) say(ctx.t('qFavGone'));
    if (play && list.length && !hasTrackIn(list)) {
      const ok = oks(list),
        last = lastIn(listId()),
        k = last ? list.findIndex((e) => e.book.id === last.book && e.name === last.page) : -1;
      if (ok[k]) go(k, true, true);
      else if (ok.includes(true)) go(ok.indexOf(true), true);
    }
  }
  function use(id: string | null, play = false): boolean {
    if (id !== null && !sets().some((f) => f.id === id)) return false;
    temp.cancelOpen();
    if (cur !== id) generation++;
    cur = id;
    put('playlist', cur);
    applyRuns(currentRuns(), play);
    return true;
  }

  const api: QueueFavoritesApi = {
    source,
    tempId: temp.id,
    list: () => sets().map(summary),
    named: sets,
    temp: () => temp.get(),
    history: () => temp.history(),
    defaultName: (runs) => nameFor(runs ?? temp.get(), sets()),
    save(name, from, stay = false) {
      const runs = cloneRuns(from ?? currentRuns()),
        created = {
          id: crypto.randomUUID(),
          name:
            String(name ?? '')
              .trim()
              .slice(0, 60) || nameFor(runs, sets()),
          runs,
          updatedAt: Date.now(),
        };
      quiet = !stay;
      void store.commit((s) => ({ playlists: [...s.playlists, created] }));
      quiet = false;
      carryLast(from ? temp.id() : listId(), created.id);
      if (!stay) use(created.id);
      return { ...created, count: favoriteCount(created) };
    },
    add(id, more) {
      const n = runsCount(runsOf(id));
      edit({ kind: 'append', refs: runsItems(more) }, id);
      return runsCount(runsOf(id)) - n;
    },
    use,
    async openTemp(id, play = false) {
      const forked = await temp.open(id);
      if (forked === null) return null;
      if (forked) carryLast(id, temp.id());
      generation++;
      cur = null;
      put('playlist', null);
      applyRuns(temp.get(), play);
      return forked;
    },
    copyToTemp(id) {
      const f = sets().find((x) => x.id === id);
      if (!f) return false;
      temp.replace(f.runs, true);
      carryLast(id, temp.id());
      return use(null);
    },
    async clearNamed(id, expected) {
      const f = sets().find((x) => x.id === id);
      if (!f) return false;
      const ok =
        (await change(
          favoriteEdit(id, (item) => ({ ...item, runs: [] }), expected ?? summary(f)),
          false,
        )) === 'saved';
      if (ok && cur === id && !currentRuns().length) cleared();
      return ok;
    },
    rename(id, name) {
      const next = String(name ?? '')
        .trim()
        .slice(0, 60);
      if (!next) return false;
      void change(favoriteEdit(id, (f) => (f.name === next ? f : { ...f, name: next })));
      return true;
    },
    async remove(id, expected) {
      const f = sets().find((x) => x.id === id);
      return (
        !!f &&
        (await change(
          favoriteEdit(id, () => null, expected ?? summary(f)),
          false,
        )) === 'saved'
      );
    },
    current() {
      const f = sets().find((x) => x.id === cur);
      return f ? { id: f.id, name: f.name } : null;
    },
    flush: () => temp.flush(),
  };
  return {
    api,
    listId,
    edit,
    refresh,
    replaceTemp(list) {
      temp.cancelOpen();
      const next = runsOfEntries(list);
      const wasNamed = cur !== null;
      generation++;
      if (wasNamed) {
        cur = null;
        put('playlist', null);
      }
      if (!sameRuns(next, temp.get())) {
        if (runsCount(temp.get())) temp.replace(next, false);
        else temp.set(next);
      }
      if (wasNamed || items().length) emit('favorites');
    },
    clearCurrent() {
      if (cur) return edit({ kind: 'clear' });
      const had = !!temp.get().length;
      temp.clear();
      refresh();
      emit('favorites');
      return had;
    },
  };
}
