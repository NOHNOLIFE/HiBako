import type { Drainer, DrainChannel, LibraryVersion } from '../types/storage.ts';

const deviceKeys = new Set(['deckLast', 'news', 'reset', 'temp', 'tempList', 'tempSearch'].map((key) => 'mv2:' + key));
export const isUserKey = (key: string) =>
  key.startsWith('mv2:') && !key.startsWith('mv2:view:') && !deviceKeys.has(key);

export class LibraryError extends Error {
  readonly code: 'frozen' | 'stale' | 'conflict' | 'busy' | 'unavailable';
  constructor(code: LibraryError['code']) {
    super('Library: ' + code);
    this.name = 'LibraryError';
    this.code = code;
  }
}
export class RevisionConflict extends LibraryError {
  constructor() {
    super('conflict');
  }
}
export function checkVersion(current: LibraryVersion, expected: LibraryVersion) {
  if (current.instanceId !== expected.instanceId || current.epoch !== expected.epoch) throw new LibraryError('stale');
  if (current.revision !== expected.revision) throw new RevisionConflict();
}

export function createWriteGate() {
  let frozen = false,
    token: string | null = null,
    channel: string | null = null;
  const pending = new Set<Promise<unknown>>(),
    drainers = new Set<Drainer>();
  const isFrozen = () => frozen || (token !== null && channel !== token);
  const check = () => {
    if (isFrozen()) throw new LibraryError('frozen');
  };
  const collectors = new Set<Set<Promise<unknown>>>();
  async function drain(owner: string | null = null) {
    if (frozen || token !== owner) throw new LibraryError('frozen');
    const work = new Set(pending);
    collectors.add(work);
    let open = true;
    const submit: DrainChannel = (fn) => {
      if (!open || frozen || owner !== token) throw new LibraryError('frozen');
      const before = channel;
      channel = owner;
      try {
        return fn();
      } finally {
        channel = before;
      }
    };
    const results: PromiseSettledResult<unknown>[] = await Promise.allSettled(
      Array.from(drainers, async (fn) => submit(() => fn(submit))),
    );
    open = false;
    while (work.size) {
      const batch = [...work];
      work.clear();
      results.push(...(await Promise.allSettled(batch)));
    }
    collectors.delete(work);
    for (const r of results) if (r.status === 'rejected') throw r.reason;
    if (frozen || token !== owner) throw new LibraryError('frozen');
  }
  return {
    isFrozen,
    check,
    drain,
    assertLive() {
      if (frozen) throw new LibraryError('frozen');
    },
    freeze() {
      frozen = true;
    },
    suspend(id: string) {
      if (frozen || token !== null) throw new LibraryError('busy');
      token = id;
    },
    owns: (id: string) => !frozen && token === id,
    resume(id: string) {
      if (token === id) token = null;
    },
    registerDrainer(fn: Drainer) {
      drainers.add(fn);
      return () => {
        drainers.delete(fn);
      };
    },
    track<T>(fn: () => Promise<T>): Promise<T> {
      if (isFrozen()) return Promise.reject(new LibraryError('frozen'));
      const p = fn();
      pending.add(p);
      for (const work of collectors) work.add(p);
      const done = () => {
        pending.delete(p);
      };
      void p.then(done, done);
      return p;
    },
  };
}
