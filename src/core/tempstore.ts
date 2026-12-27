import type { EpochMs } from '../types/model.ts';
import type { WindowHost } from '../types/platform.ts';
import type { SessionSchema } from '../types/prefs.ts';
import type { DrainChannel, LibraryVersion } from '../types/storage.ts';
import { LibraryError } from './library.ts';
import { parsed, REFERENCE_LOG, logOf, since } from './referenceLog.ts';
import type { ReferenceDelta } from './referenceLog.ts';
import { storage } from './store.ts';
import { offerDraft } from './draftRecovery.ts';
import type { TempKey } from './tempHistory.ts';
import { TEMP_MAX, prefixes, protectTempEntries, pruneTempList, putTempEntry } from './tempHistory.ts';
export type TempRecord = import('./tempHistory.ts').TempRecord;
export { TEMP_MAX, protectTempEntries, pruneTempList, putTempEntry } from './tempHistory.ts';

const SAVE = 400,
  RELOAD_WAIT = 1500;

export type TempInfo<E extends TempRecord> = E & {
  mine: boolean;
  busy: boolean;
};
export interface TempOwn<T> {
  id: string;
  value: T;
  fresh: boolean;
}

export interface TempStoreOptions<T, E extends TempRecord> {
  sessionKey: keyof SessionSchema;
  key: TempKey;
  host: Pick<WindowHost, 'locks' | 'onPageHide' | 'onVisibility'>;
  clean(raw: unknown): E[];
  changed?(): void;
  failed(): void;
  remap?(value: T, delta: ReferenceDelta): T | null;
  empty(): T;
  isEmpty(v: T): boolean;
  same(a: T, b: T): boolean;
  clone(v: T): T;
  valueOf(e: E): T;
  entry(id: string, v: T, updatedAt: EpochMs): E;
  pack(own: TempOwn<T>): object;
  unpack(raw: unknown): TempOwn<T> | null;
  from?: T | null;
  tempId?: string | null;
  keepEmpty?: boolean;
  max?: number;
  saveMs?: number;
}
export interface TempStore<T, E extends TempRecord> {
  readonly recalled: boolean;
  id(): string;
  get(): T;
  set(v: T): void;
  replace(v: T, asCopy?: boolean): void;
  clear(): void;
  open(id: string): Promise<boolean | null>;
  cancelOpen(): void;
  history(): Promise<Array<TempInfo<E>>>;
  busyIds(): Promise<Set<string>>;
  flush(): void;
  drain(): Promise<void>;
}

type Draft<T> = TempOwn<T> & { revision: number; updatedAt: number };
type Owner<T> = Draft<T> & {
  status: 'candidate' | 'held' | 'private';
  journal?: string;
  release?(): void;
};
const normal: DrainChannel = (fn) => fn();

export function createTempStore<T, E extends TempRecord>(o: TempStoreOptions<T, E>): TempStore<T, E> {
  const store = storage(),
    { library, session, kv } = store,
    { locks } = o.host,
    key = 'mv2:' + o.key,
    max = o.max ?? TEMP_MAX,
    lock = prefixes[o.key],
    journalPrefix = 'mv-draft:' + o.key + ':',
    read = () => o.clean(parsed(kv.get(key))),
    empty = (e: E) => o.isEmpty(o.valueOf(e)),
    pending = new Map<Owner<T>, Draft<T>>();
  let stamp = library.loadedVersion,
    exiting = false,
    timer = 0,
    intent = 0,
    writing: Promise<void> | undefined,
    revision = logOf(kv.get(REFERENCE_LOG)).revision;
  const fork = (value: T, fresh = true): Owner<T> => ({
    id: crypto.randomUUID(),
    value: o.clone(value),
    fresh,
    revision,
    updatedAt: 0,
    status: 'private',
  });
  const fromEntry = (e: E): Owner<T> => ({
    id: e.id,
    value: o.clone(o.valueOf(e)),
    fresh: false,
    revision,
    updatedAt: e.updatedAt,
    status: 'candidate',
  });
  const snapshot = (x: Owner<T>): Draft<T> => ({
    id: x.id,
    value: o.clone(x.value),
    updatedAt: x.updatedAt,
    revision: x.revision,
    fresh: x.fresh,
  });
  function recall() {
    try {
      const raw = parsed(session.get(o.sessionKey)) as Partial<Draft<T> & LibraryVersion> | null;
      if (
        !stamp ||
        !raw ||
        raw.instanceId !== stamp.instanceId ||
        typeof raw.epoch !== 'number' ||
        raw.epoch < stamp.sessionEpoch ||
        raw.epoch > stamp.epoch
      )
        return null;
      const mem = o.unpack(raw);
      if (mem?.id)
        return {
          ...mem,
          revision: raw.revision ?? revision,
          updatedAt: raw.updatedAt ?? 0,
          status: 'candidate' as const,
        };
    } catch {}
    return null;
  }
  const mem = o.tempId ? null : recall(),
    initial = pruneTempList(read(), empty, new Set(), Infinity),
    picked = o.tempId && initial.find((e) => e.id === o.tempId),
    kept = mem && initial.find((e) => e.id === mem.id);
  let own: Owner<T> = picked
    ? fromEntry(picked)
    : o.from != null
      ? fork(o.from, !o.isEmpty(o.from))
      : kept
        ? fromEntry(kept)
        : mem && (mem.fresh ? o.keepEmpty || !o.isEmpty(mem.value) : o.isEmpty(mem.value))
          ? mem
          : !o.tempId && initial[0]
            ? fromEntry(initial[0])
            : fork(o.empty(), !o.tempId);

  function remember() {
    try {
      session.set(
        o.sessionKey,
        JSON.stringify({
          ...o.pack(own),
          revision: own.revision,
          updatedAt: own.updatedAt,
          instanceId: stamp?.instanceId,
          epoch: stamp?.epoch,
        }),
      );
    } catch {}
  }
  async function grab(id: string, wait = false) {
    if (!locks) return null;
    try {
      return wait
        ? await locks.request(lock + id, { signal: AbortSignal.timeout(RELOAD_WAIT) })
        : await locks.tryRequest(lock + id);
    } catch {
      return null;
    }
  }
  async function protect(x: Owner<T>) {
    const release = await grab(x.id);
    if (!release) return;
    if (own !== x && !pending.has(x)) return release();
    x.status = 'held';
    x.release = release;
  }
  function update(d: Draft<T>, log: ReturnType<typeof logOf>) {
    if (!o.remap || d.revision === log.revision) return true;
    const deltas = since(log, d.revision);
    if (!deltas) return false;
    for (const delta of deltas) d.value = o.remap(d.value, delta) ?? d.value;
    d.revision = log.revision;
    return true;
  }
  function reportConflict(k: string, text: string, d: Draft<T>) {
    if (!stamp || o.key === 'tempSearches') return;
    offerDraft(store, o.key, k, text, o.entry(d.id, d.value, d.updatedAt), { stamp, revision: d.revision, locks, max });
  }
  function saveDraft(x: Owner<T>, d: Draft<T>, conflict = false) {
    if (!stamp) throw new LibraryError('unavailable');
    const k = (x.journal ??= journalPrefix + crypto.randomUUID());
    const text = JSON.stringify({
      instanceId: stamp.instanceId,
      epoch: stamp.epoch,
      conflict,
      entry: { ...o.pack(d), revision: d.revision, updatedAt: d.updatedAt },
    });
    kv.set(k, text);
    if (conflict) {
      delete x.journal;
      reportConflict(k, text, d);
    }
  }
  function observe(raw: string | null | undefined, list?: E[]) {
    const log = logOf(raw);
    if (!o.remap || log.revision < revision) return;
    if (
      log.revision === revision &&
      own.revision === revision &&
      [...pending.values()].every((d) => d.revision === revision)
    )
      return;
    const prev = own.value,
      dirty = pending.has(own);
    for (const [x, d] of pending) {
      if (update(d, log)) continue;
      saveDraft(x, d, true);
      pending.delete(x);
      if (x !== own) x.release?.();
    }
    if (!update(own, log)) {
      if (!dirty && own.fresh && !o.isEmpty(own.value)) saveDraft(own, own, true);
      const entry = (list ?? read()).find((e) => e.id === own.id);
      own.value = entry ? o.clone(o.valueOf(entry)) : o.empty();
      own.updatedAt = entry?.updatedAt ?? 0;
      own.fresh = false;
      own.revision = log.revision;
    }
    revision = log.revision;
    remember();
    if (own.value !== prev) o.changed?.();
  }
  function syncReferences() {
    try {
      observe(kv.get(REFERENCE_LOG));
    } catch {
      o.failed();
    }
  }
  if (o.remap) {
    library.onCommit((_, keys) => {
      if (keys.includes(REFERENCE_LOG)) syncReferences();
    });
    kv.onExternalChange((k) => {
      if (k === REFERENCE_LOG) syncReferences();
    });
  }

  function stash() {
    if (!stamp) return;
    for (const [x, d] of pending) {
      try {
        saveDraft(x, d);
      } catch {
        o.failed();
      }
    }
  }
  function put(list: E[], d: Draft<T>) {
    if (d.fresh && list.some((e) => o.same(o.valueOf(e), d.value))) return list;
    return putTempEntry(list, o.entry(d.id, d.value, d.updatedAt), o.isEmpty(d.value));
  }
  async function recover() {
    const keys = kv.keys().filter((k) => k.startsWith(journalPrefix));
    let recovered: E[] | undefined;
    for (const k of keys) {
      if ([...pending.keys()].some((x) => x.journal === k)) continue;
      const text = kv.get(k),
        saved = parsed(text) as (Partial<LibraryVersion> & { entry?: Draft<T>; conflict?: boolean }) | null;
      if (!text || !saved || !stamp) continue;
      if (saved.instanceId !== stamp.instanceId || saved.epoch !== stamp.epoch) {
        if (
          saved.instanceId === stamp.instanceId &&
          typeof saved.epoch === 'number' &&
          saved.epoch < stamp.epoch &&
          text === kv.get(k)
        )
          kv.remove(k);
        continue;
      }
      const item = saved.entry,
        x = item && o.unpack(item);
      if (!item || !x?.id || !Number.isFinite(item.updatedAt) || !Number.isSafeInteger(item.revision)) continue;
      const d = { ...x, updatedAt: item.updatedAt, revision: item.revision };
      let conflict = saved.conflict;
      if (!conflict) {
        const release = await grab(x.id, x.id === mem?.id);
        if (!release && locks) continue;
        try {
          if (kv.get(k) !== text) continue;
          const { result } = await library.mutateUserData([key, REFERENCE_LOG], (values) => {
            const list = o.clean(parsed(values.get(key)));
            const existing = list.find((e) => e.id === d.id);
            if (
              existing &&
              (existing.updatedAt > d.updatedAt ||
                (existing.updatedAt === d.updatedAt && o.same(o.valueOf(existing), d.value)))
            )
              return false;
            if (existing && (!locks || existing.updatedAt === d.updatedAt)) return true;
            if (!update(d, logOf(values.get(REFERENCE_LOG)))) return true;
            const next = put(list, d);
            values.set(key, JSON.stringify(next));
            return next;
          });
          if (Array.isArray(result)) {
            recovered = result;
            conflict = false;
          } else conflict = result;
        } finally {
          release?.();
        }
      }
      if (text !== kv.get(k)) continue;
      if (!conflict) kv.remove(k);
      else if (o.key !== 'tempSearches') {
        const retained = saved.conflict ? text : JSON.stringify({ ...saved, conflict: true });
        if (!saved.conflict) kv.set(k, retained);
        reportConflict(k, retained, d);
      }
    }
    if (recovered) await prune(recovered, normal);
  }
  async function latest(id: string) {
    const { result } = await library.mutateUserData([key, REFERENCE_LOG], (values) => ({
      list: o.clean(parsed(values.get(key))),
      log: values.get(REFERENCE_LOG),
    }));
    observe(result.log, result.list);
    return result.list.find((e) => e.id === id);
  }
  async function start() {
    const wanted = own;
    stamp ??= await library.readVersion();
    if (exiting) stash();
    await recover();
    if (own !== wanted) return;
    const before = wanted.value;
    if (!pending.has(own) && !picked && o.from == null) {
      const restored = pruneTempList(read(), empty, new Set(), Infinity);
      const restoredMine = restored.find((e) => e.id === (o.tempId ?? mem?.id));
      if (restoredMine) own = fromEntry(restoredMine);
      else if (mem && (mem.fresh ? o.keepEmpty || !o.isEmpty(mem.value) : o.isEmpty(mem.value))) {
        own = mem;
        observe(kv.get(REFERENCE_LOG), restored);
      } else if (!o.tempId && restored.length) own = fromEntry(restored[0]);
      else if (wanted.status === 'candidate') own = fork(o.empty());
    }
    remember();
    if (own.status === 'private') {
      if (!o.same(before, own.value)) o.changed?.();
      return protect(own);
    }
    const candidate = own,
      release = await grab(candidate.id, candidate.id === mem?.id);
    if (own !== candidate) return release?.();
    try {
      const entry = await latest(candidate.id);
      if (own !== candidate) return release?.();
      if (entry) own = fromEntry(entry);
      else if (candidate !== mem) own = fork(o.empty());
      if (release && own.status === 'candidate') {
        own.status = 'held';
        own.release = release;
      } else {
        release?.();
        own = fork(own.value, !o.isEmpty(own.value));
        void protect(own);
      }
      remember();
      if (!o.same(before, own.value)) o.changed?.();
    } catch (e) {
      release?.();
      throw e;
    }
  }
  remember();
  const ready = start().catch(() => {
    o.failed();
  });
  function mark(x: Owner<T>) {
    x.updatedAt = Math.max(Date.now(), x.updatedAt + 1);
    pending.set(x, snapshot(x));
    if (exiting) stash();
  }
  function set(value: T) {
    intent++;
    if (own.status === 'candidate') {
      own = fork(value);
      void protect(own);
    } else own.value = o.clone(value);
    own.fresh = false;
    mark(own);
    remember();
    clearTimeout(timer);
    timer = setTimeout(flush, o.saveMs ?? SAVE);
  }
  function adopt(next: Owner<T>, dirty = false) {
    const old = own;
    if (old.status !== 'candidate' && old.fresh && !o.isEmpty(old.value)) mark(old);
    if (!pending.has(old)) old.release?.();
    own = next;
    if (next.status === 'private') void protect(next);
    if (dirty) mark(next);
    remember();
    if (pending.size) flush();
  }
  async function write(submit: DrainChannel) {
    if (!stamp) stamp = await library.readVersion();
    const batch = [...pending];
    if (!batch.length) return;
    const receipt = await submit(() =>
      library.mutateUserData([key, REFERENCE_LOG], (values) => {
        let list = o.clean(parsed(values.get(key)));
        const log = logOf(values.get(REFERENCE_LOG)),
          conflicts = new Set<Draft<T>>();
        for (const [, draft] of batch) {
          const d = { ...draft };
          if (update(d, log)) list = put(list, d);
          else conflicts.add(draft);
        }
        if (conflicts.size !== batch.length) values.set(key, JSON.stringify(list));
        return { list, log: values.get(REFERENCE_LOG), conflicts };
      }),
    );
    submit(() => observe(receipt.result.log, receipt.result.list));
    const { list, conflicts } = receipt.result;
    for (const [x, d] of batch)
      if (pending.get(x) === d && !conflicts.has(d)) {
        pending.delete(x);
        if (own !== x) x.release?.();
        if (x.journal) {
          const k = x.journal;
          submit(() => kv.remove(k));
          delete x.journal;
        }
      }
    await prune(list, submit);
    if (conflicts.size) throw new LibraryError('conflict');
  }
  async function prune(list: E[], submit: DrainChannel) {
    if (list.length <= max) return;
    const guard = await protectTempEntries(locks, o.key, list);
    try {
      await submit(() =>
        library.mutateUserData([key], (values) => {
          const latest = o.clean(parsed(values.get(key))),
            busy = guard.recheck(latest);
          busy.add(own.id);
          const next = pruneTempList(latest, empty, busy, max);
          if (next.length < latest.length) values.set(key, JSON.stringify(next));
        }),
      );
    } finally {
      guard.release();
    }
  }
  async function drain(submit: DrainChannel = normal) {
    clearTimeout(timer);
    await ready;
    while (writing || pending.size) {
      writing ??= write(submit).finally(() => {
        writing = undefined;
      });
      await writing;
    }
  }
  function flush() {
    void drain().catch(() => o.failed());
  }
  library.registerDrainer(drain);
  o.host.onVisibility((hidden) => {
    if (hidden) flush();
    else exiting = false;
  });
  o.host.onPageHide(() => {
    exiting = true;
    stash();
    flush();
  });
  async function busyOf(ids: string[]) {
    const busy = new Set(ids);
    if (locks)
      await Promise.all(
        ids.map(async (id) => {
          try {
            if (!(await locks.holders(lock + id))) busy.delete(id);
          } catch {}
        }),
      );
    return busy;
  }
  return {
    recalled: !!mem,
    id: () => own.id,
    get: () => own.value,
    set,
    flush,
    drain,
    cancelOpen() {
      intent++;
    },
    replace(v, asCopy = false) {
      intent++;
      adopt(fork(v, asCopy && !o.isEmpty(v)), !asCopy && !o.isEmpty(v));
    },
    clear() {
      intent++;
      adopt(fork(o.empty(), false));
    },
    async open(id) {
      const ticket = ++intent;
      let release: (() => void) | null = null;
      try {
        await drain();
        if (ticket !== intent) return null;
        if (id === own.id) return false;
        release = await grab(id);
        if (ticket !== intent) return null;
        const e = await latest(id);
        if (!e || ticket !== intent) return null;
        const copied = !release;
        if (release) {
          adopt({ ...fromEntry(e), status: 'held', release });
          release = null;
        } else adopt(fork(o.valueOf(e)));
        return copied;
      } catch {
        o.failed();
        return null;
      } finally {
        release?.();
      }
    },
    async history() {
      const entries = read();
      for (const d of pending.values())
        if (d.id !== own.id && !entries.some((e) => e.id === d.id))
          entries.push(o.entry(d.id, o.clone(d.value), d.updatedAt));
      const list = pruneTempList(
        putTempEntry(entries, o.entry(own.id, o.clone(own.value), own.updatedAt || Date.now()), o.isEmpty(own.value)),
        empty,
        new Set(),
        Infinity,
      );
      const busy = await busyOf(list.filter((e) => e.id !== own.id).map((e) => e.id));
      return list.map((e) => ({ ...e, mine: e.id === own.id, busy: busy.has(e.id) }));
    },
    async busyIds() {
      const busy = await busyOf(read().map((e) => e.id));
      busy.add(own.id);
      return busy;
    },
  };
}
