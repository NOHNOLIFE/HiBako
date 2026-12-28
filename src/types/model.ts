export type BookId = string;
export type PageName = string;
export type EpochMs = number;
export type Seconds = number;

export type SchemaVersion = 1;

export type SortMode = 'nameAsc' | 'nameDesc' | 'timeAsc' | 'timeDesc' | 'shuffle';
export type Ordered = SortMode | 'manual';
export type PageKind = 'image' | 'video' | 'audio' | 'doc';
export type DocKind = 'pdf' | 'text';
export type MediaKind = 'video' | 'audio';

export type ProviderKind = 'fsa' | 'file-input' | 'pack' | 'tauri-fs' | 'tauri-archive' | 'http' | 'webdav';

export interface SourceLocator {
  provider: ProviderKind;
  uri: string;
  fingerprint?: string;
  group?: string;
  generation?: number;
  version?: string;
}

export interface DirRef {
  readonly kind: 'directory';
  readonly name: string;
}
export interface FileRef {
  readonly temporary?: true;
  readonly kind: 'file';
  readonly name: string;
}

export interface CoverFingerprint {
  name: string;
  size: number;
  hash: string;
}

export interface Source {
  key: string;
  title: string | null;
  path?: string;
  dir?: DirRef;
  fp?: CoverFingerprint;
  locator?: SourceLocator;
  file?: FileRef[];
  parent?: DirRef;
  pass?: string;
  enc?: true;
  odd?: Record<string, number>;
  missing?: true;
}

export interface PagePbf {
  file?: string;
  handle?: FileRef;
  size?: number;
  mtime?: EpochMs;
  done?: number[];
}
export interface PageSub {
  file: string;
  handle?: FileRef;
}

export interface PageBase {
  name: PageName;
  w?: number;
  h?: number;
  d?: Seconds;
  size?: number;
  lastModified?: EpochMs;
  bad?: string;
  vfail?: string;
  ac?: string;
  art?: string;
  a?: Seconds;
  b?: Seconds;
  pbf?: PagePbf;
  subs?: PageSub[];
}

export interface FolderPage extends PageBase {
  src?: string;
  ref?: undefined;
  handle?: undefined;
}
export interface LoosePage extends PageBase {
  handle?: FileRef;
  file?: string;
  path?: string;
  locator?: SourceLocator;
  src?: undefined;
  ref?: undefined;
}
export interface PageRef {
  book: BookId;
  page: PageName;
}
export interface VirtualPage extends PageBase {
  file: string;
  path?: string;
  ref: PageRef;
  src?: undefined;
  handle?: undefined;
}
export type Page = FolderPage | LoosePage | VirtualPage;

interface BookmarkBase {
  id: string;
  page: PageName;
  created: EpochMs;
  updatedAt?: EpochMs;
}
export interface ImageBookmark extends BookmarkBase {
  f: number;
  x?: number;
  name?: string;
  named?: true;
  t?: undefined;
  at?: undefined;
}
export interface MediaBookmark extends BookmarkBase {
  t: Seconds;
  name: string;
  named?: true;
  pbfName?: string;
  from?: 'pbf';
  f?: undefined;
  at?: undefined;
}
export interface DocBookmark extends BookmarkBase {
  at: number;
  name: string;
  named?: true;
  t?: undefined;
  f?: undefined;
}
export type Bookmark = ImageBookmark | MediaBookmark | DocBookmark;
export interface MediaPosEntry {
  page: PageName;
  t: Seconds;
}
export interface DocPosEntry {
  page: PageName;
  at: number;
  text?: string;
  r?: number;
}
export interface EncPickEntry {
  page: PageName;
  enc: string;
}
export interface SubPickEntry {
  page: PageName;
  f: string;
}

export interface BookFingerprint {
  cover?: CoverFingerprint;
  thumb?: true;
  pic?: PageName;
  src?: string;
  text?: true;
}
export interface CustomCover {
  bm: string | null;
  r: number;
  at: EpochMs;
}

export interface BookBase {
  schemaVersion?: SchemaVersion;
  id: BookId;
  added: EpochMs;
  updatedAt?: EpochMs;
  archived?: true;
  rank?: number;
  title: string | null;
  name?: string;
  path?: string;
  rating?: number;
  tags: string[];
  bookmarks: Bookmark[];
  mediaPos: MediaPosEntry[];
  subPick: SubPickEntry[];
  docPos?: DocPosEntry[];
  encPick?: EncPickEntry[];
  seen?: number;
  sort: SortMode | null;
  ordered?: Ordered;
  shuffleRevision?: number | string;
  folderTime?: number;
  fp?: BookFingerprint;
  coverRatio?: number;
  customCover?: CustomCover;
  hibSync?: true;
  sources: Source[];
  pages: Page[];
  parked?: Page[];
}
export interface FolderBook extends BookBase {
  virtual?: undefined;
  title: string;
  sources: [Source, ...Source[]];
  roots?: DirRef[];
  pages: Array<FolderPage>;
  parked?: Array<FolderPage>;
}
export interface LooseBook extends BookBase {
  virtual?: undefined;
  title: null;
  sources: [];
  pages: Array<LoosePage>;
  parked?: undefined;
}
export interface VirtualBook extends BookBase {
  virtual: true;
  title: string;
  sort: null;
  ordered: 'manual';
  sources: [];
  pages: Array<VirtualPage>;
  parked?: Array<VirtualPage>;
  order?: PageName[];
}
export type Book = FolderBook | LooseBook | VirtualBook;
export type BookGuard<T extends Book> = (book: Book | null | undefined) => book is T;

export interface ShelfFilter {
  q: string;
  min: string;
  max: string;
  rmin: string;
  rmax: string;
  tags: string[];
  marked: boolean;
  kinds: PageKind[];
  states?: ReadState[];
}
export interface SearchPreset {
  id: string;
  name: string;
  f: ShelfFilter;
  updatedAt?: EpochMs;
}
export interface SearchHandoff {
  f: ShelfFilter;
  temp: ShelfFilter;
  preset: string | null;
}
export interface TempSearch {
  id: string;
  f: ShelfFilter;
  updatedAt: EpochMs;
}
export interface NamedShelf {
  id: string;
  name: string;
  ids: BookId[];
  updatedAt?: EpochMs;
}
export interface TempShelf {
  id: string;
  ids: BookId[];
  updatedAt: EpochMs;
}
export interface PlaylistRun {
  book: BookId;
  pages: PageName[];
}
export interface FavoritePlaylist {
  id: string;
  name: string;
  runs: PlaylistRun[];
  updatedAt?: EpochMs;
}
export interface TempPlaylist {
  id: string;
  runs: PlaylistRun[];
  updatedAt: EpochMs;
}
export type ReadState = 'new' | 'open' | 'on' | 'done';
export interface ReadingAnchor {
  name: PageName;
  f: number;
  x?: number;
  end?: number;
}
export interface DefaultSort {
  mode: SortMode;
  revision: number | string;
}

export interface ThumbRecord {
  blob: Blob;
  w: number;
  h: number;
  src?: string;
  at?: EpochMs;
}

export interface BackupThumbEntry {
  key: string;
  w: number;
  h: number;
  type: string;
  data: string;
}
export interface BackupImageEntry {
  key: string;
  sum: string;
  w: number;
  h: number;
  type: string;
}
export interface BackupFile {
  app: 'HiBako';
  format: 1;
  schemaVersion?: SchemaVersion;
  exported: string;
  version?: string;
  count?: number;
  storage: Record<string, string>;
  books: Book[];
  thumbs?: BackupThumbEntry[];
  images?: BackupImageEntry[];
}
