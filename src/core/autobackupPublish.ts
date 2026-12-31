import type { BackupOutcome } from '../types/autobackup.ts';
import type { BackupLocationSession, DataDirHost, LockHost } from '../types/platform.ts';
import type { LibraryRepository, LibrarySnapshot, LibraryVersion } from '../types/storage.ts';
import { withTimeout } from './async.ts';
import { parse } from './backup.ts';
import { encodeBackup, sameBackup, stamp } from './backupEncode.ts';
import { checkVersion, LibraryError } from './library.ts';
import { SCHEMA_VERSION } from './normalize.ts';
import { cmpVersion } from './news.ts';
import {
  artifact,
  BROKEN,
  existing,
  fileName,
  kindOf,
  LATEST,
  packaged,
  readLatest,
  rotate,
  shrunk,
  snapshotId,
} from './autobackupFiles.ts';
import type { Publication } from './autobackupFiles.ts';
import { checkedImages, syncImages } from './autobackupImages.ts';

export const SOON = 5 * 60_000;
export type BackupJob =
  { kind: 'check' | 'now' | 'scheduled' } | { kind: 'restore' | 'clear'; id: string; snapshot: LibrarySnapshot };
export interface PublishDeps {
  locks: Pick<LockHost, 'request'> | null;
  session: DataDirHost['backupSession'];
  library: Pick<LibraryRepository, 'drain' | 'readVersion' | 'readSnapshot' | 'readImage'>;
  version: string;
  enabled(): boolean;
  current(): boolean;
  yieldTask(): Promise<void>;
  now(): number;
}

export function createCoordinator(deps: PublishDeps) {
  async function run(job: BackupJob, signal: AbortSignal): Promise<BackupOutcome> {
    const out: BackupOutcome = { status: 'failed', stage: 'lock' };
    if (job.kind !== 'now' && job.kind !== 'clear') return execute(job, signal, out);
    const stop = new AbortController();
    try {
      return await withTimeout(execute(job, AbortSignal.any([signal, stop.signal]), out), 120_000);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'TimeoutError')) throw error;
      stop.abort();
      return { ...out, status: 'failed', reason: 'timeout' };
    }
  }
  async function execute(job: BackupJob, signal: AbortSignal, out: BackupOutcome): Promise<BackupOutcome> {
    if ('id' in job && !job.snapshot) return { ...out, stage: 'capture', reason: 'stale' };
    if (!deps.enabled()) return { ...out, status: 'disabled' };
    if (!deps.locks) return { ...out, status: 'unavailable', reason: 'lock' };
    let release: (() => void) | undefined;
    const guard = () => {
      signal.throwIfAborted();
      if (!deps.enabled() || (!('id' in job && job.snapshot) && !deps.current())) throw new LibraryError('frozen');
    };
    try {
      guard();
      if (job.kind === 'now') {
        out.stage = 'drain';
        await deps.library.drain();
        out.stage = 'lock';
      }
      release = await deps.locks.request('mv-autobackup', { signal });
      guard();
      out.stage = 'location';
      const session = await deps.session(true);
      if (!session || session.readOnly)
        return { ...out, status: 'unavailable', reason: session ? 'newer' : 'location' };
      return await publish(deps, session, job, out, guard);
    } catch (error) {
      const name = (error as { name?: string })?.name;
      if (signal.aborted || (error instanceof LibraryError && error.code === 'frozen'))
        return { ...out, status: 'cancelled' };
      if (error instanceof LibraryError && (error.code === 'stale' || error.code === 'conflict'))
        return { ...out, reason: 'stale' };
      if (name === 'TimeoutError') return { ...out, reason: 'timeout' };
      if (name === 'NotAllowedError' && out.stage !== 'lock' && out.stage !== 'drain')
        return { ...out, status: 'unavailable', reason: 'permission' };
      if (name === 'DataDirNewerError') return { ...out, status: 'unavailable', reason: 'newer' };
      if (out.stage === 'lock') return { ...out, status: 'unavailable', reason: 'lock' };
      return out;
    } finally {
      release?.();
    }
  }
  return { run };
}

async function sameBody(a: Blob, b: Blob): Promise<boolean> {
  if (a.size !== b.size) return false;
  const chunk = 64 * 1024;
  for (let i = 0; i < a.size; i += chunk) {
    const read = async (blob: Blob) => new Uint8Array(await blob.slice(i, i + chunk).arrayBuffer());
    const [left, right] = await Promise.all([read(a), read(b)]);
    if (!left.every((v, j) => v === right[j])) return false;
  }
  return true;
}

async function publish(
  deps: PublishDeps,
  session: BackupLocationSession,
  job: BackupJob,
  out: BackupOutcome,
  guard: () => void,
): Promise<BackupOutcome> {
  const { auto, images } = session,
    { library } = deps,
    keep = new Set<string>();
  const supplied = 'id' in job ? job.snapshot : undefined;
  out.stage = 'inspect';
  const initial = await library.readVersion();
  function verify(version: LibraryVersion) {
    guard();
    if (supplied) checkVersion(version, supplied);
    if (initial.instanceId !== version.instanceId || initial.epoch !== version.epoch) throw new LibraryError('stale');
  }
  verify(initial);
  async function write(target: string, id: string, body: Blob) {
    verify(await library.readVersion());
    await auto.write(target, packaged(body, id, target));
    keep.add(target);
  }
  async function validate(pub: Publication) {
    const reader = checkedImages(images);
    const data = await parse(packaged(pub.body, pub.head.snapshot, pub.head.target), reader.read);
    if (reader.omitted || data.books.length !== pub.head.count) {
      out.reason = 'incomplete';
      throw new Error('Incomplete backup');
    }
  }
  const present = async (name: string) => !!(await auto.read(name))?.size;
  async function daily(id: string, body: Blob, source?: Publication) {
    const day = fileName('day', id);
    if (await present(day)) return;
    if (source) await validate(source);
    await write(day, id, body);
  }
  async function maintain(stage: 'day' | 'index' | 'rotate' | 'record', task: () => Promise<void>) {
    out.stage = stage;
    try {
      guard();
      await task();
    } catch {
      (out.warnings ??= []).push(stage);
    }
  }
  async function finish(latest?: LibraryVersion, save?: () => Promise<void>) {
    out.status = 'published';
    if (save) await maintain('index', save);
    if (!out.warnings?.includes('day')) {
      await maintain('rotate', () => rotate(auto, keep));
      if (latest && !out.warnings?.includes('rotate')) await maintain('record', () => session.record(out.snapshot!));
    }
    if (latest) {
      out.published = stamp(latest);
      const version = await library.readVersion().catch(() => null);
      if (!version || !sameBackup(latest, version)) out.pending = true;
    }
    out.stage = 'done';
    return out;
  }

  const needsUpgrade = ({ head }: Publication) => head.version !== deps.version || head.schemaVersion < SCHEMA_VERSION;
  let old: Publication | null = null,
    repairDay = false,
    takeover = false;
  if ('id' in job) {
    const name = fileName(job.kind, job.id);
    if (kindOf(name) !== job.kind) throw new Error('Invalid event');
    out.target = name;
    out.snapshot = job.id;
    const prior = await existing(auto, name);
    if (prior) {
      if (!sameBackup(prior.head.library, initial)) throw new LibraryError('stale');
      await validate(prior);
      verify(await library.readVersion());
      out.snapshot = prior.head.snapshot;
      keep.add(name);
      return finish();
    }
  } else {
    const found = await readLatest(auto);
    if (found === 'newer' || (found && cmpVersion(found.head.version, deps.version) > 0))
      return { ...out, status: 'unavailable', reason: 'newer' };
    old = found;
    const unchanged =
      job.kind !== 'now' &&
      (old ? !needsUpgrade(old) && sameBackup(old.head.library, initial) : initial.backupRevision === 0);
    if (old && !unchanged && job.kind !== 'now' && !needsUpgrade(old)) {
      const { library: prior, exported } = old.head,
        age = deps.now() - exported;
      if (prior.instanceId === initial.instanceId && prior.epoch === initial.epoch && age >= 0 && age < SOON)
        return {
          ...out,
          status: 'unchanged',
          target: LATEST,
          snapshot: old.head.snapshot,
          published: prior,
          pending: true,
        };
    }
    if (old) {
      const source = old,
        { head, body } = source,
        id = head.snapshot;
      const recorded = await session.recorded().catch(() => null);
      takeover = !recorded && head.count > 0 && head.library.instanceId !== initial.instanceId;
      if (recorded !== id || (job.kind === 'check' && !(await present(fileName('day', id))))) {
        if (unchanged) {
          out.target = LATEST;
          out.snapshot = id;
          await maintain('day', () => daily(id, body, source));
          return finish(initial);
        }
        repairDay = true;
      }
    }
    if (unchanged)
      return {
        ...out,
        status: 'unchanged',
        target: old?.head.target,
        snapshot: old?.head.snapshot,
        published: stamp(initial),
      };
    out.target = LATEST;
    out.snapshot = snapshotId(deps.now());
  }

  out.stage = 'capture';
  const source = supplied ?? (await library.readSnapshot());
  verify(source);
  out.stage = 'images';
  const synced = await syncImages(images, source.images, library.readImage, deps.yieldTask);
  out.stage = 'encode';
  const { target, snapshot } = out,
    latest = target === LATEST;
  const { blob, books: count } = await encodeBackup(source, {
    kind: 'references',
    at: deps.now(),
    version: deps.version,
    refs: synced.refs,
  });
  const body = await artifact(blob, snapshot, target, count, deps.version);
  const protect: ('upgrade' | 'shrink')[] = [];
  if (old && needsUpgrade(old)) protect.push('upgrade');
  if (old && (takeover || shrunk(old.head.count, count))) protect.push('shrink');
  if (old && (repairDay || protect.length)) {
    out.stage = 'protect';
    try {
      await validate(old);
    } catch {
      delete out.reason;
      verify(await library.readVersion());
      await auto.write(BROKEN, packaged(old.body, old.head.snapshot, LATEST));
      old = null;
    }
  }
  if (old) {
    if (repairDay) {
      out.stage = 'day';
      await daily(old.head.snapshot, old.body);
    }
    if (protect.length) {
      out.stage = 'protect';
      for (const kind of protect) {
        const name = fileName(kind, old.head.snapshot);
        out.target = name;
        out.snapshot = old.head.snapshot;
        const prior = await existing(auto, name);
        if (prior) {
          if (!(await sameBody(prior.body, old.body))) throw new Error('Protection conflict');
          keep.add(name);
        } else await write(name, old.head.snapshot, old.body);
      }
    }
  }
  out.target = target;
  out.snapshot = snapshot;
  out.stage = latest ? 'latest' : 'event';
  await write(target, snapshot, body);
  if (latest) await maintain('day', () => daily(snapshot, body));
  return finish(latest ? source : undefined, synced.save);
}
