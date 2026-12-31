import type {
  BookId,
  DefaultSort,
  FavoritePlaylist,
  PlaylistRun,
  SearchPreset,
  ShelfFilter,
  NamedShelf,
  TempPlaylist,
  TempSearch,
  TempShelf,
} from './model.ts';
import type { DocExt } from './doc.ts';

export type Lang = 'en' | 'zh' | 'ja' | 'ko';
export type TileMode = 'fit' | 'fill' | 'masonry';
export type ListView = TileMode | 'mix' | 'text';
export type RowView = Exclude<ListView, TileMode>;
export type ViewSize = 'normal' | 'compact';
export type Density = 'normal' | 'roomy';
export interface FocusLook {
  edge: 'scale' | 'crop';
  bend: 's' | 'm' | 'l';
  dim: 0 | 35 | 55;
}
export interface ListLook extends Partial<FocusLook> {
  view: ListView;
  size: ViewSize;
  focus?: boolean;
  one?: boolean;
}
export type LookKey = `look${'Reader' | 'Player' | 'Text'}${'L' | 'R'}` | 'lookPdf' | 'lookLibrary';
export type ShelfView = 'shelf' | 'library';
export type LibScope = 'library' | 'archive' | 'all';
export type DocLeading = 'tight' | 'normal' | 'loose';
export type PlayMode = 'comic' | 'mixed';
export type LoopMode = 'file' | 'book' | 'books';
export type PlayScope = 'file' | 'list' | 'books';
export interface WindowSize {
  width: number;
  height: number;
}
export interface Stage extends WindowSize {
  ratio?: true;
}
export interface PlayMerge {
  on: boolean;
  minutes: 10 | 20 | 30 | 60 | 90 | 120 | 180;
  force: boolean;
}

export interface SyncPrefs {
  lang: Lang | null;
  defaultSort: DefaultSort;
  gestureTop: boolean;
  gestureBottom: boolean;
  gestureLeft: boolean;
  gestureRight: boolean;
  gestureQuick: boolean;
  collectAs: 'range' | 'file';
  autoCheck: boolean;
  focusMode: boolean;
  packCacheMax: number;
  autoBackup: boolean;
  docPdf: boolean;
  docText: boolean;
}

export interface LayoutPrefs extends Record<LookKey, ListLook> {
  fit: boolean | 'auto';
  multiImage: boolean;
  rtl: boolean;
  preview: boolean;
  width: number;
  shelfTitles: boolean;
  shelfProgress: boolean;
  shelfView: ShelfView;
  libScope: LibScope;
  shelfPanel: boolean;
  randomCount: number;
  shelfFilter: ShelfFilter | null;
  shelfPreset: string | null;
  shelf: string | null;
  playlist: string | null;
  shelfmarks: boolean;
  shelfmarksWidth: number;
  cbPin: boolean;
  topPinLibrary: boolean;
  barPinLibrary: boolean;
  topPinReader: boolean;
  topPinPlayer: boolean;
  topPinText: boolean;
  topPinOverview: boolean;
  barPinOverview: boolean;
  deckBarPin: boolean;
  deckListPin: boolean;
  docDark: boolean;
  docZoom: { pdf: number; text: number };
  docLeading: DocLeading;
  docBarPin: boolean;
  docMarksPin: boolean;
  deckMarksPin: boolean;
  docListPin: boolean;
  docGrouped: boolean;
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
  playGroup: boolean | null;
  docTypes: DocExt[] | null;
  docMarked: boolean | null;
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
  add<K extends LayoutPrefKey>(key: K, def?: LayoutPrefs[K], view?: boolean): PrefRegistry;
  runtime<K extends RuntimePrefKey>(key: K, def?: RuntimePrefs[K]): PrefRegistry;
  save(): void;
  has(key: string): boolean;
}

export interface UserDataSchema {
  last: BookId | null;
  shelfPresets: SearchPreset[];
  tempSearches: TempSearch[];
  namedShelves: NamedShelf[];
  tempShelves: TempShelf[];
  playlists: FavoritePlaylist[];
  tempPlaylists: TempPlaylist[];
  docLists: FavoritePlaylist[];
  tempDocLists: TempPlaylist[];
  docListNow: string | null;
  recentTags: string[];
}
export type UserDataKey = keyof UserDataSchema;
export type ReadingPosKey = `pos:${BookId}`;
export interface WindowRect extends WindowSize {
  x: number;
  y: number;
}

export interface SessionSchema {
  'mv2:reset': '1';
  'mv2:temp': { id: string; ids: BookId[]; fresh: boolean };
  'mv2:tempList': { id: string; runs: PlaylistRun[]; fresh: boolean };
  'mv2:tempSearch': { id: string; f: ShelfFilter; fresh: boolean };
  [view: `mv2:view:${string}`]: unknown;
  'mv-reloaded': 'reset' | 'merge' | 'replace' | 'clear' | 'repoint';
  'mv-backup-result': [key: string, vars: Record<string, string | number>, relink: boolean];
}
