import type { BookId, ThumbRecord } from '../../types/model.ts';
import type {
  BookRepository,
  LibraryRepository,
  LibraryVersion,
  StoredBook,
  ThumbCache,
  Unsubscribe,
} from '../../types/storage.ts';
import { createWriteGate, LibraryError, checkVersion, RevisionConflict, isUserKey } from '../../core/library.ts';
import { isLoose } from '../../core/sources.ts';
import { Changes, tables, userValues, version } from './idbChanges.ts';
import type { Control, Write } from './idbChanges.ts';
import { listen, publish, transaction, request } from './idbTransaction.ts';

const DB_NAME = 'hibako',
  DB_VERSION = 1;
export interface MetaStore {
  get(key: string): Promise<unknown>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
}

type WriteFn = (...args: Write) => void;
type UserFn = (version: LibraryVersion, values: ReadonlyMap<string, string | null>) => void;
export type IdbStore = ReturnType<typeof createIdbStore>;

async function control(tx: IDBTransaction): Promise<Control> {
  const state: Control | undefined = await request(tx.objectStore('control').get('library'));
  if (!state) throw new LibraryError('unavailable');
  return state;
}

export function createIdbStore(factory: IDBFactory = indexedDB) {
  const gate = createWriteGate(),
    writes = new Set<WriteFn>(),
    users = new Set<UserFn>(),
    commits = new Set<Parameters<LibraryRepository['onCommit']>[0]>(),
    blockedFns = new Set<() => void>(),
    changedFns = new Set<() => void>();
  let blocked = false,
    loaded: LibraryVersion | undefined;
  const db = new Promise<IDBDatabase>((resolve, reject) => {
    const req = factory.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const d = req.result;
      d.createObjectStore('books', { keyPath: 'id' });
      for (const name of ['thumbs', 'meta', 'images', 'userData']) d.createObjectStore(name);
      d.createObjectStore('control').put(
        {
          instanceId: crypto.randomUUID(),
          epoch: 0,
          sessionEpoch: 0,
          revision: 0,
          backupRevision: 0,
          userRevision: 0,
        } satisfies Control,
        'library',
      );
    };
    req.onblocked = () => {
      blocked = true;
      publish(blockedFns);
    };
    req.onsuccess = () => {
      const conn = req.result;
      conn.onversionchange = () => {
        conn.close();
        gate.freeze();
        publish(changedFns);
      };
      resolve(conn);
    };
    req.onerror = () => reject(req.error);
  });

  async function read<T>(stores: string[], fn: (tx: IDBTransaction) => Promise<T>) {
    return transaction(await db, stores, 'readonly', fn);
  }
  const inspect = () => read(['control'], control);
  function verify(state: Control) {
    if (loaded && (state.epoch !== loaded.epoch || state.instanceId !== loaded.instanceId)) {
      gate.freeze();
      throw new LibraryError('stale');
    }
    loaded ??= version(state);
  }
  async function readUsers(keys?: readonly string[]) {
    const result = await read(['control', 'userData'], async (tx) => {
      const [state, values] = await Promise.all([control(tx), userValues(tx, keys)]);
      return { state, values };
    });
    verify(result.state);
    return result;
  }

  async function barrier(action: 'start' | 'seal' | 'end', token: string, reason?: string) {
    return transaction(await db, ['control'], 'readwrite', async (tx) => {
      const state = await control(tx);
      if (action === 'start') {
        verify(state);
        state.operation = { token, sealed: false };
      } else if (state.operation?.token === token) {
        if (action === 'seal') {
          state.operation.sealed = true;
          state.reason = reason;
        } else {
          if (reason) state.finished = { token, reason };
          delete state.operation;
        }
      } else if (action === 'seal') throw new LibraryError('busy');
      else return;
      tx.objectStore('control').put(state, 'library');
    });
  }

  async function write<T>(
    stores: string[],
    run: (c: Changes, tx: IDBTransaction, state: Control) => Promise<T>,
    expected?: LibraryVersion,
    token?: string,
  ) {
    const out = await transaction(await db, ['control', ...stores], 'readwrite', async (tx) => {
      const state = await control(tx);
      verify(state);
      gate.assertLive();
      if (token !== undefined) {
        if (!gate.owns(token) || !state.operation?.sealed || state.operation.token !== token)
          throw new LibraryError('busy');
      } else if (state.operation?.sealed) throw new LibraryError('busy');
      if (expected) checkVersion(state, expected);
      const changes = new Changes(tx, state);
      const result = await run(changes, tx, state);
      const changed = !!(token || changes.backup || changes.writes.some(([store]) => store === 'books'));
      const next = {
        ...state,
        epoch: state.epoch + Number(token !== undefined),
        revision: state.revision + Number(changed),
        backupRevision: state.backupRevision + Number(changes.backup),
        userRevision: state.userRevision + Number(!!changes.users.size),
      };
      if (token !== undefined) delete next.operation;
      if (changed) tx.objectStore('control').put(next, 'library');
      return { result, changes, changed, stamp: version(next) };
    });
    const { stamp, result, changes, changed } = out;
    if (token !== undefined) gate.freeze();
    if (token === undefined && changes.users.size) publish(users, stamp, changes.users);
    const keys = [...changes.users.keys()];
    if (changed) publish(commits, stamp, keys);
    if (token === undefined) for (const event of changes.writes) publish(writes, ...event);
    return { ...stamp, result, changed: keys };
  }

  const library: LibraryRepository = {
    get loadedVersion() {
      return loaded && { ...loaded };
    },
    async readVersion() {
      const state = await inspect();
      loaded ??= version(state);
      return version(state);
    },
    async readSnapshot() {
      const snapshot = await read(['control', 'books', 'userData', 'images'], async (tx) => {
        const [state, books, userData, images] = await Promise.all([
          control(tx),
          request(tx.objectStore('books').getAll()),
          userValues(tx),
          request(tx.objectStore('images').getAll()),
        ]);
        return { ...version(state), books, userData, images };
      });
      verify(snapshot);
      return snapshot;
    },
    readImage: ({ key, contentId }) =>
      read(['images', 'thumbs'], async (tx) => {
        const [identity, rec] = await Promise.all([
          request(tx.objectStore('images').get(key)),
          request(tx.objectStore('thumbs').get(key)),
        ]);
        if (!contentId || identity?.contentId !== contentId || !(rec?.blob instanceof Blob))
          throw new LibraryError('conflict');
        return rec as ThumbRecord;
      }),
    commit: (plan, expected) => gate.track(() => write(tables, (c) => c.apply(plan), expected)),
    tryCommit: (plan, expected) =>
      gate.track(async () => {
        try {
          return await write(tables, (c) => c.apply(plan), expected);
        } catch (e) {
          if (e instanceof RevisionConflict) return null;
          throw e;
        }
      }),
    async applyRestore(plan, expected, token) {
      if (!token || !expected) throw new LibraryError('busy');
      return write(
        tables,
        (c, _, state) => {
          if (plan.clearUserData) state.sessionEpoch = state.epoch + 1;
          return c.apply(plan);
        },
        expected,
        token,
      );
    },
    ensureLooseAlbum: (candidate) =>
      gate.track(async () => {
        const receipt = await write(['books'], async (c, tx, state) => {
          if (state.loose) {
            const winner: StoredBook = await request(tx.objectStore('books').get(state.loose));
            if (!winner || !isLoose(winner)) throw new LibraryError('conflict');
            return winner;
          }
          if (!isLoose(candidate)) throw new TypeError('loose album');
          await c.books([candidate.id], (_, old) => {
            if (old) throw new LibraryError('conflict');
            return candidate;
          });
          return candidate;
        });
        return receipt.result;
      }),
    mutateUserData: (keys, edit) =>
      gate.track(() =>
        write(['userData'], async (c, tx) => {
          const original = await userValues(tx, keys),
            values = new Map(original);
          const result = edit(values);
          if (result instanceof Promise) throw new TypeError('synchronous edit required');
          const changes = new Map<string, string | null>();
          const allowed = new Set(keys);
          for (const key of values.keys()) if (!allowed.has(key) || !isUserKey(key)) throw new TypeError(key);
          for (const key of keys) changes.set(key, values.get(key) ?? null);
          c.userData(original, changes);
          return result;
        }),
      ),
    onCommit: (fn) => listen(commits, fn),
    drain: () => gate.drain(),
    registerDrainer: gate.registerDrainer,
  };

  async function apply(plan: Parameters<Changes['apply']>[0], stores: string[]) {
    await gate.track(() => write(stores, (c) => c.apply(plan)));
  }
  const books: BookRepository = {
    get: (id) => read(['books'], (tx) => request(tx.objectStore('books').get(id))),
    getAll: () => read(['books'], (tx) => request(tx.objectStore('books').getAll())),
    getAllKeys: () => read(['books'], async (tx) => (await request(tx.objectStore('books').getAllKeys())) as BookId[]),
    delete: (id) => apply({ deleteBooks: [id] }, ['books']),
    clear: () => apply({ clearBooks: true }, ['books']),
    put: (book) => apply({ books: [book] }, ['books']),
    putMany: (records) => apply({ books: records }, ['books']),
    async update(ids, fn, mode) {
      await gate.track(() => write(['books'], (c) => c.books([...new Set(ids)], fn, mode)));
    },
  };
  const cache = ['thumbs', 'images'];
  const thumbs: ThumbCache = {
    get: (key) => read(['thumbs'], (tx) => request(tx.objectStore('thumbs').get(key))),
    getAllKeys: () =>
      read(['thumbs'], async (tx) => (await request(tx.objectStore('thumbs').getAllKeys())) as string[]),
    count: () => read(['thumbs'], (tx) => request(tx.objectStore('thumbs').count())),
    put: (key, value) => apply({ thumbs: [{ key, value }] }, cache),
    putMany: (items) => apply({ thumbs: items }, cache),
    delete: (key) => apply({ deleteThumbs: [key] }, cache),
    deletePrefix: (prefix) => apply({ deletePrefixes: [prefix] }, cache),
    clear: () => apply({ clearThumbs: true }, cache),
  };
  const meta: MetaStore = {
    get: (key) => read(['meta'], (tx) => request(tx.objectStore('meta').get(key))),
    async put(key, value) {
      await transaction(await db, ['meta'], 'readwrite', (tx) => request(tx.objectStore('meta').put(value, key)));
    },
    async delete(key) {
      await transaction(await db, ['meta'], 'readwrite', (tx) => request(tx.objectStore('meta').delete(key)));
    },
  };

  return {
    books,
    thumbs,
    meta,
    library,
    gate,
    readUsers,
    inspect,
    barrier,
    freeze: gate.freeze,
    isFrozen: gate.isFrozen,
    onWrite: (fn: WriteFn) => listen(writes, fn),
    onUsers: (fn: UserFn) => listen(users, fn),
    onBlocked(fn: () => void): Unsubscribe {
      const off = listen(blockedFns, fn);
      if (blocked) fn();
      return off;
    },
    onVersionChange: (fn: () => void) => listen(changedFns, fn),
  };
}
