import type { Ctx } from '../types/ctx.ts';
import type { Book, BookId, NamedShelf, TempShelf } from '../types/model.ts';
import type { WindowHost } from '../types/platform.ts';
import type { SessionSchema } from '../types/prefs.ts';
import type { ShelvesApi, ShelfTarget, ShelfCommand, ShelfResult } from './types.ts';
import { persistFields, requireSaved } from './books.ts';
import { applyReferenceDelta } from './references.ts';
import { listStore, editRecord, failure } from './liststore.ts';
import { cleanNamed, cleanTemps, editShelf, sameIds, without } from './shelfdata.ts';
import { createTempStore } from './tempstore.ts';
import { carryLast, keepLast, lastIn } from './listlast.ts';

type ShelvesCtx = Pick<
  Ctx,
  'books' | 'expired' | 'emit' | 'on' | 'redrawShelf' | 'orderBooks' | 'get' | 'put' | 'prefs' | 'shelves' | 'sayKey'
>;
type Own = SessionSchema['mv2:temp'];
const SESSION = 'mv2:temp' as const;

export function install(
  ctx: ShelvesCtx,
  host: Pick<WindowHost, 'locks' | 'onPageHide' | 'onVisibility'>,
  from: readonly BookId[] | null,
  tempId?: string | null,
): void {
  const { books } = ctx;
  ctx.prefs.add('shelf', null, true);
  let cur: string | null = ctx.get('shelf'),
    generation = 0,
    idSet: Set<BookId> | null = null;
  const store = listStore<{ namedShelves: NamedShelf[] }>(ctx, { namedShelves: cleanNamed }, (before, remote) => {
    const was = before.namedShelves.find((s) => s.id === cur);
    if (cur && !named().some((s) => s.id === cur)) {
      use(null);
      if (remote) ctx.emit('shelfGone', was?.name ?? '');
    } else if (cur && !sameIds(was?.ids ?? [], ids())) changed();
    else ctx.emit('shelves');
  });
  const named = () => store.get().namedShelves;
  if (!named().some((s) => s.id === cur)) cur = null;
  const temp = createTempStore<BookId[], TempShelf>({
    sessionKey: SESSION,
    key: 'tempShelves',
    host,
    clean: cleanTemps,
    changed() {
      if (!cur) changed();
      else ctx.emit('shelves');
    },
    failed: () => ctx.sayKey('storage'),
    remap: (v, d) => (d.removedBooks && v.some((id) => d.removedBooks!.has(id)) ? without(v, d.removedBooks) : null),
    empty: () => [],
    isEmpty: (v) => !v.length,
    same: sameIds,
    clone: (v) => [...v],
    valueOf: (e) => e.ids,
    entry: (id, ids, updatedAt) => ({ id, ids, updatedAt }),
    pack: (o): Own => ({ id: o.id, ids: o.value, fresh: o.fresh }),
    unpack(raw) {
      const o = raw as Partial<Own> | null;
      return o && typeof o.id === 'string' && o.id
        ? { id: o.id, value: cleanTemps([o])[0].ids, fresh: o.fresh === true }
        : null;
    },
    from: from ? [...from] : null,
    tempId,
  });

  const ids = (): readonly BookId[] => (cur ? (named().find((s) => s.id === cur)?.ids ?? []) : temp.get());
  const listId = (): string => cur ?? temp.id();
  const changed = (): void => {
    idSet = null;
    ctx.emit('shelves');
    ctx.redrawShelf();
    ctx.emit('books');
  };
  function use(id: string | null) {
    if (id !== null && !named().some((x) => x.id === id)) return;
    temp.cancelOpen();
    if (cur === id) return;
    cur = id;
    generation++;
    ctx.put('shelf', cur);
    changed();
  }
  function captureTarget(): ShelfTarget {
    return { id: cur, tempId: temp.id(), generation, expected: named().find((x) => x.id === cur), ids: ids() };
  }
  function matches(t: ShelfTarget) {
    return t.generation === generation && cur === t.id && (!!cur || t.tempId === temp.id());
  }
  function update(id: string, fn: (s: NamedShelf) => NamedShelf | null, expected?: NamedShelf) {
    const now = Date.now();
    return store.commit((s) => {
      const namedShelves = editRecord(s.namedShelves, id, fn, now, expected);
      return namedShelves ? { namedShelves } : null;
    }, !expected);
  }
  function edit(target: ShelfTarget, op: ShelfCommand): Promise<ShelfResult> | null {
    if (target.id) {
      if (!target.expected) return Promise.resolve('conflict');
      return update(
        target.id,
        (s) => {
          const next = editShelf(s.ids, op);
          return sameIds(next, s.ids) ? s : { ...s, ids: next };
        },
        op.kind === 'clear' ? target.expected : undefined,
      );
    }
    if (target.tempId !== temp.id() || (op.kind === 'clear' && !sameIds(target.ids, temp.get())))
      return Promise.resolve('conflict');
    const next = editShelf(temp.get(), op);
    if (!sameIds(next, temp.get())) {
      if (op.kind === 'clear') temp.clear();
      else temp.set(next);
      if (cur === null) changed();
      else ctx.emit('shelves');
    }
    return null;
  }
  async function commit(target: ShelfTarget, op: ShelfCommand): Promise<ShelfResult> {
    const receipt = edit(target, op);
    if (receipt) {
      const result = await receipt;
      if (result === 'conflict') ctx.sayKey('shelfConflict');
      return result;
    }
    try {
      await temp.drain();
      return 'saved';
    } catch (e) {
      ctx.sayKey('storage');
      return failure(e);
    }
  }
  function send(kind: 'front' | 'back' | 'drop' | 'arrange', list: readonly Book[]) {
    void edit(captureTarget(), { kind, ids: list.map((b) => b.id) });
  }
  const api: ShelvesApi = {
    captureTarget,
    matches,
    commit,
    current: () => cur,
    ids,
    temp: () => temp.get(),
    has: (id) => (idSet ??= new Set(ids())).has(id),
    list() {
      const out: Book[] = [];
      for (const id of ids()) {
        const b = books.get(id);
        if (b && !ctx.expired(b)) out.push(b);
      }
      return out;
    },
    last: () => lastIn(listId())?.book ?? null,
    order(list) {
      const pos = new Map(ids().map((id, i) => [id, i])),
        on = list.filter((b) => pos.has(b.id)).sort((a, b) => pos.get(a.id)! - pos.get(b.id)!),
        off = ctx.orderBooks(list.filter((b) => !pos.has(b.id)));
      list.splice(0, list.length, ...on, ...off);
      return list;
    },
    named,
    history: () => temp.history(),
    use,
    async openTemp(id) {
      const result = await temp.open(id);
      if (result === null) return null;
      if (result) carryLast(id, temp.id());
      generation++;
      if (cur === null) changed();
      else use(null);
      return result;
    },
    saveAs(name, from, stay = false) {
      const p: NamedShelf = {
        id: crypto.randomUUID(),
        name: name.trim().slice(0, 60),
        ids: [...(from ?? ids())],
        updatedAt: Date.now(),
      };
      void store.commit((s) => ({ namedShelves: [...s.namedShelves, p] }));
      carryLast(from ? temp.id() : listId(), p.id);
      if (!stay) use(p.id);
      return p;
    },
    rename(id, name) {
      const next = name.trim().slice(0, 60);
      if (next) void update(id, (s) => (s.name === next ? s : { ...s, name: next }));
    },
    async remove(id, expected = named().find((x) => x.id === id)) {
      return expected ? update(id, () => null, expected) : 'conflict';
    },
    copyToTemp(id) {
      const s = named().find((x) => x.id === id);
      if (!s) return;
      temp.replace(s.ids, true);
      carryLast(id, temp.id());
      if (cur !== null) return use(null);
      generation++;
      changed();
    },
    clear: (target = captureTarget()) => commit(target, { kind: 'clear' }),
    ensure: (book) => {
      void edit(captureTarget(), { kind: 'ensure', ids: [book.id] });
      keepLast(listId(), book.id);
    },
    front: (list) => send('front', list),
    back: (list) => send('back', list),
    drop: (list) => send('drop', list),
    arrange: (list) => send('arrange', list),
    async forget(list) {
      try {
        await applyReferenceDelta({ removedBooks: new Set(list) });
        return 'saved';
      } catch (e) {
        ctx.sayKey('storage');
        return failure(e);
      }
    },
    async archive(list, on) {
      for (const b of list)
        if (on) b.archived = true;
        else delete b.archived;
      requireSaved(await persistFields([...list], ['archived']));
      ctx.redrawShelf();
      ctx.emit('books');
    },
    flush: () => temp.flush(),
  };
  ctx.shelves = api;
  ctx.on('select', (book) => {
    if (book && api.has(book.id)) keepLast(listId(), book.id);
  });
}
