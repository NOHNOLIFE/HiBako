import type { ReadingAnchor } from '../types/model.ts';
import type { ReadingPosKey } from '../types/prefs.ts';
import type { UserCommit } from '../types/storage.ts';
import type { Ctx } from '../types/ctx.ts';
import type { WindowHost } from '../types/platform.ts';
import type { PrefAccess, PrefKey, PrefRegistry, PrefSchema, UserDataKey, UserDataSchema } from '../types/prefs.ts';
import { isFrozen, storage } from './store.ts';
import { emit } from './events.ts';
type PrefsCtx = Pick<Ctx, 'sayKey'>;
let ctx: PrefsCtx, host: Pick<WindowHost, 'reload'>;
export const prefix = 'mv2:';
const keys = new Set<string>(),
  wild: string[] = [],
  synced = new Map<string, ((value: unknown) => void) | null>(),
  defaults = new Map<string, unknown>(),
  own = new Map<string, unknown>(),
  mirrored = new Set<string>();
const VIEW = prefix + 'view:';
const viewOf = (key: string): unknown => {
  try {
    const s = storage().session.get(VIEW + key);
    return s === null ? undefined : JSON.parse(s);
  } catch {
    return undefined;
  }
};
export const runtime = new Set<string>();
const PLAY = 'play';
let play: Record<string, unknown> | null = null;
const mine = () => {
  if (!play) {
    play = {};
    try {
      const v: unknown = JSON.parse(storage().kv.get(prefix + PLAY) ?? 'null');
      if (v && typeof v === 'object' && !Array.isArray(v)) play = v as Record<string, unknown>;
    } catch {}
  }
  return play;
};
const isPref = (k: string) => keys.has(k) || wild.some((p) => k.startsWith(p));
const layout = (k: string) => !synced.has(k) && isPref(k);

function register(key: string, def?: unknown): void {
  if (key.endsWith('*')) wild.push(key.slice(0, -1));
  if (def !== undefined) defaults.set(key, def);
  keys.add(key);
}
export const prefs: PrefRegistry = {
  sync(key: string, apply: ((value: never) => void) | null = null, def?: unknown) {
    register(key, def);
    synced.set(key, apply as ((value: unknown) => void) | null);
    own.delete(key);
    return prefs;
  },
  add(key: string, def?: unknown, view?: boolean) {
    register(key, def);
    if (view) mirrored.add(key);
    return prefs;
  },
  runtime(key: string, def?: unknown) {
    runtime.add(key);
    if (def !== undefined) defaults.set(key, def);
    keys.add(PLAY);
    return prefs;
  },
  save() {
    if (isFrozen()) return;
    try {
      for (const k of mirrored) if (own.has(k)) storage().kv.set(prefix + k, JSON.stringify(own.get(k)));
      storage().kv.set(prefix + PLAY, JSON.stringify(mine()));
    } catch {
      ctx.sayKey('storage');
    }
  },
  has: (key: string) => keys.has(key),
};

export function get(key: ReadingPosKey): ReadingAnchor | null;
export function get<K extends PrefKey>(key: K): PrefSchema[K];
export function get<K extends UserDataKey>(key: K, fallback: UserDataSchema[K]): UserDataSchema[K];
export function get<K extends PrefKey>(key: K, fallback: PrefSchema[K]): PrefSchema[K];
export function get(key: string, ...rest: unknown[]): unknown {
  const otherwise = rest.length ? rest[0] : (defaults.get(key) ?? null);
  if (runtime.has(key)) return mine()[key] ?? otherwise;
  if (own.has(key)) return own.get(key) ?? otherwise;
  if (mirrored.has(key)) {
    const v = viewOf(key);
    if (v !== undefined) {
      own.set(key, v);
      return v ?? otherwise;
    }
  }
  let value: unknown = null;
  try {
    value = JSON.parse(storage().kv.get(prefix + key) ?? 'null');
  } catch {}
  if (layout(key)) own.set(key, value);
  if (mirrored.has(key))
    try {
      storage().session.set(VIEW + key, JSON.stringify(value));
    } catch {}
  return value ?? otherwise;
}
export function put<K extends PrefKey>(key: K, value: PrefSchema[K]): void;
export function put<K extends UserDataKey>(key: K, value: UserDataSchema[K]): void;
export function put(key: string, value: unknown): void {
  if (isFrozen()) return;
  if (runtime.has(key)) {
    mine()[key] = value;
    prefs.save();
    emit('kv', key);
    return;
  }
  if (layout(key)) own.set(key, value);
  try {
    const text = JSON.stringify(value);
    storage().kv.set(prefix + key, text);
    if (mirrored.has(key)) storage().session.set(VIEW + key, text);
    emit('kv', key);
  } catch {
    ctx.sayKey('storage');
  }
}
export function dropKey(key: PrefKey | UserDataKey | string): void {
  if (isFrozen()) return;
  if (runtime.has(key)) {
    delete mine()[key];
    prefs.save();
    return;
  }
  own.delete(key);
  try {
    storage().kv.remove(prefix + key);
    if (mirrored.has(key)) storage().session.remove(VIEW + key);
    emit('kv', key);
  } catch {
    ctx.sayKey('storage');
  }
}
const _access: Pick<PrefAccess, 'get' | 'put' | 'dropKey'> = { get, put, dropKey };
void _access;

type DataValue<K extends UserDataKey | ReadingPosKey> = K extends UserDataKey
  ? UserDataSchema[K]
  : ReadingAnchor | null;

export function mutateUserData<K extends UserDataKey | ReadingPosKey>(
  key: K,
  edit: (stored: unknown) => DataValue<K> | undefined,
): Promise<UserCommit<DataValue<K> | undefined>> {
  const full = prefix + key;
  return storage().library.mutateUserData([full], (values) => {
    let stored: unknown = null;
    try {
      stored = JSON.parse(values.get(full) ?? 'null');
    } catch {}
    const next = edit(stored);
    if (next === undefined) values.delete(full);
    else values.set(full, JSON.stringify(next));
    return next;
  });
}

export function install(c: PrefsCtx, h: Pick<WindowHost, 'reload'>) {
  ctx = c;
  host = h;
  storage().onWriteError(() => ctx.sayKey('storage'));
  storage().library.onCommit((_, changed) => {
    for (const key of changed) emit('kv', key.slice(prefix.length));
  });
  storage().kv.onExternalChange((k, newValue) => {
    if (!k?.startsWith(prefix) || isFrozen()) return;
    const key = k.slice(prefix.length);
    if (layout(key) || key === PLAY) return;
    let value: unknown = null;
    try {
      value = JSON.parse(newValue ?? 'null');
    } catch {}
    if (synced.has(key)) {
      try {
        synced.get(key)?.(value);
      } catch (err) {
        console.warn(err);
      }
      emit('pref', key, value);
    }
    emit('storage', key, value);
  });
}
export function dropView(): void {
  try {
    for (const k of mirrored) storage().session.remove(VIEW + k);
  } catch {}
}
export async function resetPrefs() {
  const store = storage();
  let committed = false;
  try {
    const lease = await store.hold('reset');
    try {
      const snapshot = await store.library.readSnapshot(),
        userData = new Map<string, null>();
      for (const key of snapshot.userData.keys()) if (isPref(key.slice(prefix.length))) userData.set(key, null);
      await store.library.applyRestore({ userData }, snapshot, lease.token);
      committed = true;
    } finally {
      await lease.release();
    }
  } catch {
    ctx.sayKey('storage');
  } finally {
    if (committed) {
      dropView();
      try {
        store.session.set(prefix + 'reset', '1');
      } catch {}
      host.reload();
    }
  }
}
