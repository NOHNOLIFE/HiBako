import type { BookId, DefaultSort, FavoritePlaylist, SearchPreset, ShelfFilter, ShelfSet } from './model.ts';

export type Lang = 'en' | 'zh' | 'ja' | 'ko';
export type PrefCategory = 'sync' | 'layout' | 'runtime';
export type TileMode = 'fit' | 'fill' | 'masonry';
export type ShelfView = 'shelf' | 'library' | 'all';
export type PlayMode = 'comic' | 'mixed' | 'media';
export type LoopMode = 'file' | 'book' | 'books';
export type PlayScope = 'file' | 'list' | 'books';
export type DeckPin = 'bar' | 'all' | 'none';
export interface WindowSize {
  width: number;
  height: number;
}
export interface PlayMerge {
  on: boolean;
  minutes: 10 | 20 | 30 | 60 | 90 | 120 | 180;
  force: boolean;
}

export interface SyncPrefs {
  lang: Lang | null;
  defaultSort: DefaultSort;
  edgeTop: boolean;
  edgeBottom: boolean;
  edgeLeft: boolean;
  edgeRight: boolean;
  autoCheck: boolean;
  focusMode: boolean;
  packCacheMax: number;
  autoBackup: boolean;
}

export interface LayoutPrefs {
  fit: boolean;
  preview: boolean;
  width: number;
  shelfDisplay: TileMode;
  shelfView: ShelfView;
  shelfPanel: boolean;
  shelfFilter: ShelfFilter | null;
  shelfPreset: string | null;
  shelfSet: string | null;
  shelfmarks: boolean;
  shelfmarksWidth: number;
  ovPagesView: TileMode | null;
  ovMarksView: TileMode | null;
  cbPin: boolean;
  deckWindow: WindowSize | null;
  deckPin: DeckPin | null;
  deckSide: number;
}

export interface RuntimePrefs {
  playMode: PlayMode | null;
  scrollRate: number | null;
  playRate: number | null;
  singleFile: boolean | null;
  loopMode: LoopMode | null;
  volume: number;
  muted: boolean;
  autoplay: boolean;
  playScope: PlayScope | null;
  playTypes: Array<'audio' | 'video'> | null;
  playMarked: boolean | null;
  playMerge: PlayMerge | null;
  subs: boolean;
}

export type PrefSchema = SyncPrefs & LayoutPrefs & RuntimePrefs;
export type PrefKey = keyof PrefSchema;
export type SyncPrefKey = keyof SyncPrefs;
export type LayoutPrefKey = keyof LayoutPrefs;
export type RuntimePrefKey = keyof RuntimePrefs;

export interface PrefAccess {
  get<K extends PrefKey>(key: K): PrefSchema[K];
  get<K extends UserDataKey>(key: K, fallback: UserDataSchema[K]): UserDataSchema[K];
  get<K extends PrefKey>(key: K, fallback: PrefSchema[K]): PrefSchema[K];
  put<K extends PrefKey>(key: K, value: PrefSchema[K]): void;
  put<K extends UserDataKey>(key: K, value: UserDataSchema[K]): void;
  dropKey(key: PrefKey | UserDataKey): void;
}
export interface PrefRegistry {
  sync<K extends SyncPrefKey>(key: K, apply: ((value: SyncPrefs[K]) => void) | null, def?: SyncPrefs[K]): PrefRegistry;
  add<K extends LayoutPrefKey>(key: K, def?: LayoutPrefs[K]): PrefRegistry;
  runtime<K extends RuntimePrefKey>(key: K, def?: RuntimePrefs[K]): PrefRegistry;
  save(): void;
  has(key: string): boolean;
}

export interface UserDataSchema {
  last: BookId | null;
  shelfPresets: SearchPreset[];
  shelfSets: ShelfSet[];
  playlists: FavoritePlaylist[];
  recentTags: string[];
  ua: string;
}
export type UserDataKey = keyof UserDataSchema;
export type ReadingPosKey = `pos:${BookId}`;
export interface DeviceDataSchema {
  deckLast: { before: WindowRect | null; frame: WindowRect | null };
}
export interface WindowRect extends WindowSize {
  x: number;
  y: number;
}

export interface SessionSchema {
  'mv2:reset': '1';
  'mv2:deckMode': { before: WindowRect | null };
  'mv-reloaded': 'reset' | 'merge' | 'replace' | 'clear' | 'repoint';
  'mv-backup-result': [key: string, vars: Record<string, string | number>, relink: boolean];
}
