import type { EpochMs, PlaylistRun } from './model.ts';
export interface TempPlaylistInfo {
  id: string;
  runs: readonly PlaylistRun[];
  updatedAt: EpochMs;
  mine: boolean;
  busy: boolean;
}
export interface FavoriteSummary {
  id: string;
  name: string;
  count: number;
  updatedAt?: number;
  runs: readonly PlaylistRun[];
}
export interface FavoriteCurrent {
  id: string;
  name: string;
}
export interface ListSwitchApi {
  list(): FavoriteSummary[];
  temp(): readonly PlaylistRun[];
  history(): Promise<TempPlaylistInfo[]>;
  defaultName(runs?: readonly PlaylistRun[]): string;
  save(name?: string | null, from?: readonly PlaylistRun[], stay?: boolean): FavoriteSummary;
  add(id: string | null, more: readonly PlaylistRun[]): number;
  use(id: string | null, open?: boolean): boolean;
  openTemp(id: string, open?: boolean): Promise<boolean | null>;
  copyToTemp(id: string): boolean;
  clearNamed(id: string, expected?: FavoriteSummary): Promise<boolean>;
  rename(id: string, name?: string | null): boolean;
  remove(id: string, expected?: FavoriteSummary): Promise<boolean>;
  current(): FavoriteCurrent | null;
}

export type ListEdge = 'top' | 'bottom';
export type BookArrange = 'nameAsc' | 'nameDesc' | 'timeAsc' | 'timeDesc' | 'shelf' | 'shuffle';
export type FileArrange = 'nameAsc' | 'nameDesc' | 'timeAsc' | 'timeDesc' | 'pages' | 'shuffle';
