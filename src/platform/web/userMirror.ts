import type { KeyValueStore, LibraryVersion } from '../../types/storage.ts';
import { isUserKey } from '../../core/library.ts';
import type { IdbStore } from './idbStore.ts';
import { listen, publish } from './idbTransaction.ts';
import { createLocalKv } from './localKv.ts';

type Pending = { value: string | null; base: string | null };
const JOURNAL = 'mv-exit:';
const sync = (map: Map<string, string>, key: string, value: string | null) => {
  if (value === null) map.delete(key);
  else map.set(key, value);
};

export function createUserMirror(
  idb: IdbStore,
  changed: (v: LibraryVersion, keys: readonly string[]) => void,
  local = createLocalKv(),
) {
  const { library } = idb,
    committed = new Map<string, string>(),
    pending = new Map<string, Pending>(),
    deferred = new Set<string>(),
    external = new Set<Parameters<KeyValueStore['onExternalChange']>[0]>(),
    errors = new Set<(e: unknown) => void>(),
    journal = JOURNAL + crypto.randomUUID();
  let stamp: LibraryVersion,
    exiting = false,
    failure: unknown;
  const get = (key: string) => (pending.has(key) ? pending.get(key)!.value : (committed.get(key) ?? null));
  function notify(key: string) {
    if (idb.isFrozen()) deferred.add(key);
    else publish(external, key, get(key));
  }
  function stash() {
    if (!exiting) return;
    try {
      if (pending.size)
        local.set(journal, JSON.stringify({ instanceId: stamp.instanceId, epoch: stamp.epoch, entries: [...pending] }));
      else local.remove(journal);
    } catch (e) {
      publish(errors, e);
    }
  }
  async function replay() {
    let keys: string[];
    try {
      keys = local.keys().filter((k) => k.startsWith(JOURNAL));
    } catch {
      return;
    }
    for (const key of keys) {
      const raw = local.get(key);
      if (!raw) continue;
      let saved: { instanceId: string; epoch: number; entries: [string, Pending][] };
      try {
        saved = JSON.parse(raw);
      } catch {
        continue;
      }
      if (!Array.isArray(saved?.entries)) continue;
      if (saved.instanceId === stamp.instanceId && saved.epoch === stamp.epoch) {
        const entries = saved.entries.filter(
          (x) =>
            Array.isArray(x) &&
            typeof x[0] === 'string' &&
            isUserKey(x[0]) &&
            x[1] &&
            (typeof x[1].value === 'string' || x[1].value === null),
        );
        await library.mutateUserData(
          entries.map(([k]) => k),
          (values) => {
            for (const [k, { base, value }] of entries) if ((values.get(k) ?? null) === base) sync(values, k, value);
          },
        );
      }
      if (local.get(key) === raw) local.remove(key);
    }
  }

  async function refresh(keys?: readonly string[], expected?: number): Promise<void> {
    const { state, values } = await idb.readUsers(keys);
    if (stamp && state.userRevision < stamp.userRevision) return;
    if (keys && state.userRevision !== expected) return refresh();
    stamp = state;
    const changes: string[] = [];
    for (const key of keys ?? new Set([...committed.keys(), ...values.keys()])) {
      const value = values.get(key) ?? null;
      if ((committed.get(key) ?? null) === value) continue;
      sync(committed, key, value);
      if (!pending.has(key)) changes.push(key);
    }
    for (const key of changes) notify(key);
  }
  async function invalidate(v: LibraryVersion, keys?: readonly string[]) {
    if (!stamp || v.userRevision <= stamp.userRevision) return;
    await refresh(v.userRevision === stamp.userRevision + 1 ? keys : undefined, v.userRevision);
  }
  idb.onUsers((v, values) => {
    if (!stamp || v.userRevision < stamp.userRevision) return;
    if (v.userRevision > stamp.userRevision + 1) void refresh().catch((e) => publish(errors, e));
    stamp = v;
    for (const [key, value] of values) sync(committed, key, value);
    changed(v, [...values.keys()]);
  });
  function write(key: string, value: string | null) {
    idb.gate.check();
    if (!isUserKey(key)) {
      if (value === null) local.remove(key);
      else local.set(key, value);
      return;
    }
    const entry = { value, base: committed.get(key) ?? null };
    pending.set(key, entry);
    stash();
    void library
      .mutateUserData([key], (values) => sync(values, key, value))
      .then(
        () => {
          sync(committed, key, value);
          if (pending.get(key) === entry) pending.delete(key);
          else if (pending.has(key)) pending.get(key)!.base = value;
          stash();
        },
        (error) => {
          failure = error;
          if (pending.get(key) === entry) {
            pending.delete(key);
            notify(key);
          }
          publish(errors, error);
        },
      );
  }
  library.registerDrainer(() => {
    if (failure) {
      const error = failure;
      failure = undefined;
      throw error;
    }
  });

  const kv: KeyValueStore = {
    get: (key) => (isUserKey(key) ? get(key) : local.get(key)),
    set: (key, value) => write(key, value),
    remove: (key) => write(key, null),
    keys: () => [
      ...local.keys().filter((k) => !isUserKey(k)),
      ...[...new Set([...committed.keys(), ...pending.keys()])].filter((k) => get(k) !== null),
    ],
    onExternalChange(fn) {
      const off = listen(external, fn);
      const stop = local.onExternalChange((key, value) => {
        if (!key || !isUserKey(key)) fn(key, value);
      });
      return () => {
        off();
        stop();
      };
    },
  };
  return {
    kv,
    invalidate,
    resume() {
      for (const key of deferred) publish(external, key, get(key));
      deferred.clear();
    },
    async preload() {
      await refresh();
      try {
        await replay();
      } catch (e) {
        failure = e;
      }
      window.addEventListener(
        'pagehide',
        () => {
          exiting = true;
          stash();
        },
        true,
      );
      window.addEventListener('pageshow', () => {
        exiting = false;
      });
    },
    onWriteError(fn: (error: unknown) => void) {
      if (failure) fn(failure);
      return listen(errors, fn);
    },
  };
}
