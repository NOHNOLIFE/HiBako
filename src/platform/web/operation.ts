import type { LibraryVersion, OperationLease } from '../../types/storage.ts';
import { LibraryError } from '../../core/library.ts';
import type { IdbStore } from './idbStore.ts';
import { listen, publish } from './idbTransaction.ts';
import { createUserMirror } from './userMirror.ts';

const LOCK = 'mv-library',
  MEMBER = LOCK + ':window:';
type Message =
  | { type: 'prepare'; token: string }
  | { type: 'ack'; token: string; id: string; ok: boolean }
  | { type: 'users'; stamp: LibraryVersion; keys: readonly string[] };

export function coordinate(idb: IdbStore) {
  const id = MEMBER + crypto.randomUUID(),
    locks = navigator.locks,
    channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(LOCK) : null,
    resumed = new Set<() => void>(),
    listeners = new Set<(reason?: string) => void>();
  const post = (message: Message) => channel?.postMessage(message);
  const mirror = createUserMirror(idb, (stamp, keys) => post({ type: 'users', stamp, keys }));
  let baseline: LibraryVersion,
    reloading = false,
    readyToReload = false;
  const reload = (reason?: string) => {
    idb.freeze();
    if (reloading) return;
    reloading = true;
    if (readyToReload) publish(listeners, reason);
    else location.reload();
  };
  function resume(token: string) {
    if (!idb.gate.owns(token)) return;
    idb.gate.resume(token);
    mirror.resume();
    publish(resumed);
  }
  async function reconcile(token?: string) {
    const state = await idb.inspect();
    if (
      state.epoch !== baseline.epoch ||
      state.instanceId !== baseline.instanceId ||
      (token && state.finished?.token === token)
    ) {
      reload(token && state.finished?.token === token ? state.finished.reason : state.reason);
      return;
    }
    if (token) {
      if (state.operation?.token === token) await idb.barrier('end', token);
      resume(token);
    }
    await mirror.invalidate(state);
  }

  async function join() {
    const state = await idb.inspect();
    if (state.operation && locks) await idb.barrier('end', state.operation.token);
    baseline = state;
    await mirror.preload();
    if (!locks) return;
    await new Promise<void>((resolve, reject) => {
      void locks.request(id, () => new Promise<void>(() => resolve())).catch(reject);
    });
  }
  const ready = locks ? locks.request(LOCK, { mode: 'shared' }, join) : join();

  async function prepare(token: string) {
    const state = await idb.inspect();
    if (state.operation?.token !== token || !locks) return;
    idb.gate.suspend(token);
    const drained = idb.gate.drain(token).then(
      () => true,
      () => false,
    );
    void locks
      .request(LOCK, { mode: 'shared' }, async () => {
        await reconcile(token);
      })
      .catch(() => reload());
    post({ type: 'ack', token, id, ok: await drained });
  }
  let ack: ((msg: Extract<Message, { type: 'ack' }>) => void) | undefined;
  if (channel)
    channel.onmessage = ({ data: m }: MessageEvent<Message>) => {
      if (m?.type === 'ack') ack?.(m);
      if (m?.type === 'prepare')
        void prepare(m.token).catch(() => post({ type: 'ack', token: m.token, id, ok: false }));
      if (m?.type === 'users')
        void ready.then(() => mirror.invalidate(m.stamp, m.keys)).catch(() => reconcile().catch(() => reload()));
    };
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void ready.then(() => reconcile()).catch((e) => console.warn(e));
  });

  async function peers(token: string) {
    const held = (await locks.query()).held;
    if (!held) throw new LibraryError('unavailable');
    const waiting = new Set(held.flatMap((x) => (x.name?.startsWith(MEMBER) && x.name !== id ? [x.name] : [])));
    if (!waiting.size) return;
    if (!channel) throw new LibraryError('unavailable');
    let timeout: number | undefined;
    const watch = new AbortController();
    try {
      await new Promise<void>((resolve, reject) => {
        timeout = window.setTimeout(() => reject(new LibraryError('busy')), 10000);
        const done = (id: string) => void (waiting.delete(id) && !waiting.size && resolve());
        ack = (m) => {
          if (m.token !== token || !waiting.has(m.id)) return;
          if (m.ok) done(m.id);
          else reject(new LibraryError('busy'));
        };
        for (const x of waiting) locks.request(x, { signal: watch.signal }, () => done(x)).catch(() => {});
        post({ type: 'prepare', token });
      });
    } finally {
      watch.abort();
      clearTimeout(timeout);
      ack = undefined;
    }
  }

  async function hold(reason?: string, exclusive = true): Promise<OperationLease> {
    await ready;
    if (!locks) throw new LibraryError('unavailable');
    idb.gate.check();
    const token = crypto.randomUUID();
    return new Promise<OperationLease>((resolve, reject) => {
      void locks
        .request(LOCK, { ifAvailable: true }, async (lock) => {
          if (!lock) throw new LibraryError('busy');
          let released = false;
          try {
            if (exclusive) idb.gate.suspend(token);
            const results = await Promise.allSettled([
              idb.barrier('start', token).then(() => peers(token)),
              idb.gate.drain(exclusive ? token : null),
            ]);
            for (const r of results) if (r.status === 'rejected') throw r.reason;
            if (exclusive) await idb.barrier('seal', token, reason);
            await new Promise<void>((done) => {
              resolve({
                token,
                async release(why) {
                  if (released) return;
                  released = true;
                  try {
                    await idb.barrier('end', token, exclusive ? undefined : why);
                  } finally {
                    resume(token);
                    done();
                  }
                },
              });
            });
          } finally {
            if (!released) {
              try {
                await idb.barrier('end', token);
              } finally {
                resume(token);
              }
            }
          }
        })
        .catch(reject);
    });
  }
  return {
    ready,
    hold,
    kv: mirror.kv,
    onWriteError: mirror.onWriteError,
    onResume: (fn: () => void) => listen(resumed, fn),
    onReload(fn: (reason?: string) => void) {
      readyToReload = true;
      return listen(listeners, fn);
    },
  };
}
