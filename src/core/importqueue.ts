import type { FsDriver } from '../types/provider.ts';

const STOPPED = 'ImportStopped';
export const isStopped = (e: unknown): boolean => (e as { name?: string } | null)?.name === STOPPED;

export interface ImportJob {
  readonly signal: AbortSignal;
  wait<T>(value: Promise<T>): Promise<T>;
  readonly preview: FsDriver;
  readonly io: FsDriver;
  check(): void;
  commit(): void;
  count(files: number): void;
  added(): void;
}
export interface ImportState {
  books: number;
  folders: number;
  files: number;
  waiting: number;
  saving: boolean;
  stopping: boolean;
  stoppable: boolean;
}
export interface ImportEnd {
  books: number;
  empty: number;
  stopped: boolean;
}
export interface ImportQueue<T> {
  push(how: string, items: T | Promise<T>, run: (items: T, job: ImportJob) => Promise<number>): Promise<void>;
  stop(): void;
  state(): ImportState;
}
interface Entry<T> {
  job: ImportJob;
  stop(): void;
  progress: { books: number; folders: number; files: number; saving: boolean };
  how: string;
  ready: Promise<T>;
  checked: Promise<{ items: T } | null>;
  run(items: T, job: ImportJob): Promise<number>;
  resolve(): void;
  reject(e: unknown): void;
}

export function importQueue<T>(o: {
  fs(): FsDriver;
  same(a: T, b: T): Promise<boolean>;
  changed(): void;
  duplicate(): void;
  done(end: ImportEnd): void;
}): ImportQueue<T> {
  const list: Entry<T>[] = [];
  let running = false,
    books = 0,
    empty = 0,
    stopped = false;
  function entry(
    how: string,
    ready: Promise<T>,
    run: Entry<T>['run'],
    resolve: () => void,
    reject: (e: unknown) => void,
  ): Entry<T> {
    const controller = new AbortController(),
      { signal } = controller,
      base = o.fs();
    const progress = { books: 0, folders: 0, files: 0, saving: false };
    const check = () => signal.throwIfAborted();
    function wait<R>(p: Promise<R>): Promise<R> {
      return new Promise<R>((ok, fail) => {
        const abort = () => fail(signal.reason);
        if (signal.aborted) abort();
        else signal.addEventListener('abort', abort, { once: true });
        p.then(ok, fail).finally(() => signal.removeEventListener('abort', abort));
      });
    }
    const driver = (count: boolean): FsDriver => ({
      ...base,
      getFile: (ref) => {
        check();
        return wait(base.getFile(ref));
      },
      async *values(dir) {
        check();
        if (count) {
          progress.folders++;
          o.changed();
        }
        const it = base.values(dir);
        try {
          for (;;) {
            check();
            const r = await wait(it.next());
            check();
            if (r.done) return;
            if (count && r.value.kind === 'file') job.count(1);
            yield r.value;
          }
        } finally {
          void it.return?.().catch(() => {});
        }
      },
    });
    const job: ImportJob = {
      signal,
      check,
      wait,
      io: driver(true),
      preview: driver(false),
      commit() {
        check();
        progress.saving = true;
        o.changed();
      },
      count(n) {
        check();
        progress.files += n;
        o.changed();
      },
      added() {
        if (list[0] === e) {
          progress.books++;
          o.changed();
        }
      },
    };
    const e: Entry<T> = {
      how,
      ready,
      run,
      resolve,
      reject,
      job,
      progress,
      stop() {
        if (!progress.saving) {
          stopped = true;
          controller.abort(new DOMException('import stopped', STOPPED));
        }
      },
      checked: unique(),
    };
    async function unique() {
      const ahead = list.filter((x) => x.how === how && !x.job.signal.aborted);
      const items = await wait(ready);
      for (const p of ahead) {
        const other = await wait(
          p.ready.then(
            (x) => ({ x }),
            () => null,
          ),
        );
        check();
        if (other && (await wait(o.same(other.x, items)))) {
          check();
          const i = list.indexOf(e);
          if (i > 0) list.splice(i, 1);
          resolve();
          o.duplicate();
          o.changed();
          return null;
        }
      }
      return { items };
    }
    e.checked.catch(() => {});
    return e;
  }
  async function pump(): Promise<void> {
    running = true;
    while (list.length) {
      const e = list[0];
      o.changed();
      try {
        const got = await e.checked;
        if (got) {
          e.job.check();
          const n = await e.run(got.items, e.job);
          books += n;
          if (!n && !e.job.signal.aborted) empty++;
        }
        e.resolve();
      } catch (err) {
        books += e.progress.books;
        if (isStopped(err)) e.resolve();
        else e.reject(err);
      }
      list.shift();
    }
    running = false;
    const end = { books, empty, stopped };
    books = empty = 0;
    stopped = false;
    o.done(end);
  }
  return {
    push(how, items, run) {
      return new Promise<void>((resolve, reject) => {
        list.push(entry(how, Promise.resolve(items), run, resolve, reject));
        if (running) o.changed();
        else void pump();
      });
    },
    stop() {
      if (!running) return;
      for (const e of list.splice(1)) {
        e.stop();
        e.resolve();
      }
      list[0].stop();
      o.changed();
    },
    state() {
      const e = list[0],
        p = e?.progress,
        waiting = Math.max(0, list.length - 1),
        stopping = !!e?.job.signal.aborted,
        saving = !!p?.saving;
      return {
        books: books + (p?.books ?? 0),
        folders: p?.folders ?? 0,
        files: p?.files ?? 0,
        waiting,
        saving,
        stopping,
        stoppable: running && (waiting > 0 || (!saving && !stopping)),
      };
    },
  };
}
