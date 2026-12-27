import type { BackupOutcome } from '../types/autobackup.ts';
import { sameBackup } from './backupEncode.ts';
import { createCoordinator, SOON } from './autobackupPublish.ts';
import type { BackupJob, PublishDeps } from './autobackupPublish.ts';
import { kindOf, publication } from './autobackupFiles.ts';
import type { AutoKind } from './autobackupFiles.ts';
import { checkedImages } from './autobackupImages.ts';

export { SOON };
export const QUIET = 60_000,
  LATE = 30 * 60_000;
export type AutoLevel = 'soon' | 'late';
export interface AutoEntry {
  name: string;
  kind: AutoKind;
  at: number;
  size: number;
  peek(): Promise<{ exported: number; count: number; version: string } | null>;
  read(): Promise<{ file: File; images: ReturnType<typeof checkedImages> }>;
}
interface AutoDeps extends PublishDeps {
  background(): Promise<void>;
  settled(): void;
}
export function createAutoBackup(deps: AutoDeps) {
  const coordinator = createCoordinator(deps);
  let due: AutoLevel | null = null,
    first = 0,
    retry = 0,
    timer: ReturnType<typeof setTimeout> | undefined,
    controller = new AbortController(),
    confirmed: BackupOutcome['published'],
    failure: { at: number; out: BackupOutcome } | null = null,
    flushing: Promise<BackupOutcome> | undefined;
  function schedule() {
    clearTimeout(timer);
    if (!due && !retry) return;
    const now = deps.now();
    const at = retry ? now + retry : due === 'soon' ? Math.min(now + QUIET, first + SOON) : first + LATE;
    timer = setTimeout(
      async () => {
        const ticket = timer;
        await deps.background();
        if (ticket === timer) void flush();
      },
      Math.max(0, at - now),
    );
  }
  function touch(level: AutoLevel) {
    if (!deps.enabled() || !deps.locks) return;
    if (!due) first = deps.now();
    if (due !== 'soon') due = level;
    if (!retry) schedule();
  }
  function recheck() {
    retry = 0;
    confirmed = undefined;
    failure = null;
    touch('soon');
  }
  async function run(job: BackupJob): Promise<BackupOutcome> {
    const event = 'id' in job,
      level = due ?? 'soon',
      { signal } = controller,
      before = failure;
    if (!event) {
      due = null;
      clearTimeout(timer);
      timer = undefined;
    }
    const out = await coordinator.run(job, signal);
    if (!signal.aborted && deps.enabled() && !event) {
      const success = out.status === 'published' || out.status === 'unchanged';
      if (success) {
        failure = null;
        confirmed = out.published;
        retry = out.warnings?.some((stage) => stage !== 'index') ? SOON : 0;
        if (out.pending) touch(level);
      } else if (out.status !== 'disabled' && deps.locks) {
        if (out.status !== 'cancelled') failure = { at: deps.now(), out };
        retry = Math.min(LATE, retry ? retry * 2 : QUIET);
      }
      schedule();
    }
    if (out.status === 'published' || failure !== before) deps.settled();
    return out;
  }
  async function wake(): Promise<BackupOutcome> {
    if (!due && !retry && confirmed) {
      const version = await deps.library.readVersion().catch(() => null);
      if (version && sameBackup(confirmed, version) && !due)
        return { status: 'unchanged', stage: 'done', published: confirmed };
    }
    return run({ kind: due ? 'scheduled' : 'check' });
  }
  function flush(): Promise<BackupOutcome> {
    return (flushing ??= wake().finally(() => {
      flushing = undefined;
    }));
  }
  async function list(): Promise<AutoEntry[]> {
    const session = await deps.session(false);
    if (!session) return [];
    const out: AutoEntry[] = [];
    for (const { name, size, modified: at } of await session.auto.list()) {
      const kind = kindOf(name);
      if (!kind || !size) continue;
      let selected: Promise<File> | undefined;
      const read = () =>
        (selected ??= session.auto.read(name).then((file) => {
          if (!file || file.size !== size || file.lastModified !== at) throw new Error('Backup changed');
          return file;
        }));
      out.push({
        name,
        kind,
        at,
        size,
        peek: () =>
          read()
            .then(publication)
            .then((p) => p.head)
            .catch(() => null),
        async read() {
          return { file: await read(), images: checkedImages(session.images) };
        },
      });
    }
    return out.sort((a, b) => (a.kind === 'latest' ? -1 : b.kind === 'latest' ? 1 : b.at - a.at));
  }
  function cancel() {
    controller.abort();
    controller = new AbortController();
    due = null;
    retry = 0;
    confirmed = undefined;
    failure = null;
    clearTimeout(timer);
    timer = undefined;
  }
  return { run, touch, recheck, flush, cancel, list, pending: () => !!due || !!retry, failure: () => failure };
}
