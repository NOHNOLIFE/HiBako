import type { Ctx } from '../types/ctx.ts';
import type { SettingItem } from '../types/runtime.ts';
import type { SyncPrefKey, SyncPrefs } from '../types/prefs.ts';
import type { PackCache } from '../types/pack.ts';

export type ToggleKey = { [K in SyncPrefKey]: SyncPrefs[K] extends boolean ? K : never }[SyncPrefKey];
export interface ToggleOptions {
  id: ToggleKey;
  group: string;
  label: string;
  hint?: string;
  panel?: 'storage';
  def?: boolean;
  apply?: (on: boolean) => void;
}
export type ToggleCtx = Pick<Ctx, 'prefs' | 'settings' | 'get' | 'put'>;

export interface DataDirCtx {
  cache(): Promise<PackCache | null>;
}

export interface AutoBackupCtx {
  snapshot(kind: 'restore' | 'clear'): Promise<void>;
  offer(): Promise<void>;
  run(): Promise<boolean>;
}

export interface PanelsCtx {
  dataDir: DataDirCtx;
  autoBackup: AutoBackupCtx;
  settings: SettingItem<Ctx>[];
}
