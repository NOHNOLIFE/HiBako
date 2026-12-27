import type { BackupOutcome } from '../types/autobackup.ts';
import type { LockHost } from '../types/platform.ts';
import type { LibrarySnapshot, LibraryVersion, StorageAdapter } from '../types/storage.ts';
import { LibraryError } from './library.ts';
import { protectTempEntries, TEMP_MAX } from './tempstore.ts';
import { planRestore } from './restoreplan.ts';
import type { RestoreAction, RestoreDraft } from './restoreplan.ts';
import type { HistoryKey, HistoryProtection } from './restorekeys.ts';

interface RestoreEnv {
  store: Pick<StorageAdapter, 'library' | 'hold'>;
  locks: LockHost | null;
  protect(kind: 'restore' | 'clear', snapshot: LibrarySnapshot, token: string): Promise<BackupOutcome>;
  committed?(): Promise<void>;
  notice(receipt: RestoreReceipt): void;
  reload(): void;
}
export class ProtectionError extends Error {
  readonly outcome: BackupOutcome | null;
  constructor(outcome: BackupOutcome | null) {
    super();
    this.outcome = outcome;
  }
}
export interface RestoreReceipt {
  version: LibraryVersion;
  counts: RestoreDraft['counts'];
}

async function apply(env: RestoreEnv, draft: RestoreDraft, token: string) {
  const releases: (() => void)[] = [],
    protectedIds: HistoryProtection = {};
  try {
    for (const key of Object.keys(draft.history) as HistoryKey[]) {
      const list = draft.history[key]!;
      if (list.length <= TEMP_MAX) continue;
      const guard = await protectTempEntries(env.locks, key, list);
      releases.push(guard.release);
      protectedIds[key] = guard.busy;
    }
    return await env.store.library.applyRestore(draft.finish(protectedIds), draft.expected, token);
  } finally {
    for (const release of releases) {
      try {
        release();
      } catch (e) {
        console.warn(e);
      }
    }
  }
}

export async function restoreLibrary(env: RestoreEnv, action: RestoreAction): Promise<RestoreReceipt> {
  const { store } = env,
    lease = await store.hold(action.mode);
  let committed: RestoreReceipt | undefined;
  try {
    for (let attempt = 0; ; attempt++) {
      const snapshot = await store.library.readSnapshot(),
        draft = planRestore(snapshot, action, Date.now());
      if (action.mode !== 'clear' || action.backup !== false) {
        const guard = await env
          .protect(action.mode === 'clear' ? 'clear' : 'restore', snapshot, lease.token)
          .catch(() => null);
        const disabled =
          action.mode !== 'clear' &&
          guard?.status === 'disabled' &&
          snapshot.userData.get('mv2:autoBackup') === 'false';
        if (guard?.status !== 'published' && !disabled) throw new ProtectionError(guard);
      }
      try {
        const version = await apply(env, draft, lease.token);
        committed = { version, counts: draft.counts };
        await env.committed?.().catch((e: unknown) => console.warn(e));
        return committed;
      } catch (e) {
        if (!(e instanceof LibraryError) || e.code !== 'conflict' || attempt >= 1) throw e;
        const current = await store.library.readVersion();
        if (
          current.instanceId !== snapshot.instanceId ||
          current.epoch !== snapshot.epoch ||
          current.revision === snapshot.revision
        )
          throw e;
      }
    }
  } finally {
    try {
      await lease.release();
    } catch (e) {
      console.warn(e);
    }
    if (committed) {
      try {
        env.notice(committed);
      } catch (e) {
        console.warn(e);
      } finally {
        env.reload();
      }
    }
  }
}
