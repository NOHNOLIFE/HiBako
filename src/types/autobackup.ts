import type { LibraryVersion } from './storage.ts';
export type BackupStamp = Pick<LibraryVersion, 'instanceId' | 'epoch' | 'backupRevision'>;
export interface BackupOutcome {
  status: 'published' | 'unchanged' | 'disabled' | 'unavailable' | 'failed' | 'cancelled';
  stage:
    | 'drain'
    | 'lock'
    | 'capture'
    | 'location'
    | 'inspect'
    | 'images'
    | 'encode'
    | 'protect'
    | 'latest'
    | 'event'
    | 'day'
    | 'index'
    | 'rotate'
    | 'record'
    | 'done';
  target?: string;
  snapshot?: string;
  reason?: 'lock' | 'newer' | 'location' | 'permission' | 'timeout' | 'incomplete' | 'stale';
  pending?: boolean;
  published?: BackupStamp;
  warnings?: Array<'day' | 'index' | 'rotate' | 'record'>;
}
