import type {
  Book,
  DirRef,
  EpochMs,
  FileRef,
  FolderPage,
  LoosePage,
  Page,
  ProviderKind,
  Source,
  SourceLocator,
} from './model.ts';

export type SourceErrorName =
  | 'NotFoundError'
  | 'NotAllowedError'
  | 'SecurityError'
  | 'NotReadableError'
  | 'TimeoutError'
  | 'EncodingError'
  | 'AbortError'
  | 'NotSupportedError';
export interface SourceError extends Error {
  name: SourceErrorName;
}

export interface ResourceInfo {
  readonly name: string;
  readonly stamp: string;
  readonly size?: number;
  readonly lastModified?: EpochMs;
  readonly mime?: string;
}
export interface MediaResource extends ResourceInfo {
  url(): string;
  release(): void;
  readonly pack?: PackMediaInfo;
}
export interface PackMediaInfo {
  readonly size: number;
  readonly cache: boolean;
  readonly unsupported?: true;
  unpacked(): number;
  broken(): boolean;
}
export type ImageResource = ImageBlobResource | ImageUrlResource;
export interface ImageBlobResource extends ResourceInfo {
  readonly kind: 'blob';
  readonly blob: Blob;
}
export interface ImageUrlResource extends ResourceInfo {
  readonly kind: 'url';
  readonly url: string;
  readonly variant: ImageVariant;
  readonly w?: number;
  readonly h?: number;
  revoke?(): void;
}
export type ImageVariant = 'full' | 'thumb';
export interface TextResource extends ResourceInfo {
  bytes(): Promise<ArrayBuffer>;
}
export interface HeadResource extends ResourceInfo {
  readonly size: number;
  bytes(): Promise<ArrayBuffer>;
}
export interface RawResource {
  readonly name: string;
  readonly size: number;
  stream(): ReadableStream<Uint8Array>;
  readonly blob?: Blob;
}
export type SidecarRef = { kind: 'pbf' } | { kind: 'sub'; file: string };
export interface FileStat {
  readonly size: number;
  readonly lastModified: EpochMs;
}
export interface OpenOptions {
  signal?: AbortSignal;
  play?: boolean;
}
export interface ImageOpenOptions extends OpenOptions {
  variant?: ImageVariant;
}

export interface ResourceReader {
  openMedia(book: Book, page: Page, opts?: OpenOptions): Promise<MediaResource>;
  openImage(book: Book, page: Page, opts?: ImageOpenOptions): Promise<ImageResource>;
  openText(book: Book, page: Page, sidecar: SidecarRef, opts?: OpenOptions): Promise<TextResource | null>;
  stat(book: Book, page: Page, opts?: OpenOptions): Promise<FileStat>;
  openHead(book: Book, page: Page, bytes: number, opts?: OpenOptions): Promise<HeadResource>;
  openRaw(book: Book, page: Page, opts?: OpenOptions): Promise<RawResource>;
}

export type ResourceResolver = ResourceReader;

export interface SkippedCounter {
  n: number;
  exts: Set<string>;
  all: Record<string, number>;
}
export interface ScanOptions {
  signal?: AbortSignal;
  odd?: SkippedCounter | null;
  packIssues?: PackIssue[] | null;
}
export interface PackIssue {
  name: string;
  missing?: string[];
  error?: string;
  big?: number;
  unsupported?: number;
  newer?: true;
}
export interface ScanSub {
  file: string;
  handle?: FileRef;
  path?: string;
}
export interface ScanGroup {
  title: string | null;
  dir?: DirRef;
  path?: string;
  pages: Array<FolderPage | LoosePage>;
  subs?: ScanSub[];
  locator?: SourceLocator;
  file?: FileRef[];
  parent?: DirRef;
  odd?: Record<string, number>;
  encrypted?: true;
  packEnd?: true;
}
export type DirListing = DirContent | 'gone' | 'denied' | 'busy';
export interface DirContent {
  names: string[];
  times?: ReadonlyMap<string, EpochMs>;
  pbf: string[];
  subs: string[];
  odd?: Record<string, number>;
}

export interface SourceProvider extends ResourceReader {
  readonly kind: ProviderKind;
  scanDir(dir: DirRef, opts?: ScanOptions): AsyncGenerator<ScanGroup>;
  scanEntries(entries: ReadonlyArray<DirRef | FileRef>, opts?: ScanOptions): AsyncGenerator<ScanGroup>;
  scanLoose(entries: ReadonlyArray<DirRef | FileRef>, opts?: ScanOptions): Promise<ScanGroup[]>;
  listDir(dir: DirRef, ask: boolean): Promise<DirListing>;
  probe(dirs: ReadonlyArray<DirRef>, files?: ReadonlyArray<FileRef>): Promise<void>;
  isDead(ref: DirRef | FileRef | undefined): boolean;
  isStuck(ref: DirRef | FileRef | undefined): boolean;
  sameEntry(a: DirRef | FileRef, b: DirRef | FileRef): Promise<boolean>;
  queryAccess(ref: DirRef | FileRef): Promise<RefPermission | null>;
  requestAccess(ref: DirRef | FileRef): Promise<RefPermission>;
  fileIn(dir: DirRef, name: string): Promise<File>;
  fileNames(dir: DirRef): Promise<string[]>;
}

export type RefPermission = 'granted' | 'denied' | 'prompt';
export interface FsDriver {
  values(dir: DirRef): AsyncIterableIterator<DirRef | FileRef>;
  child(dir: DirRef, name: string): Promise<FileRef>;
  getFile(ref: FileRef): Promise<File>;
  queryPermission(ref: DirRef | FileRef): Promise<RefPermission>;
  requestPermission(ref: DirRef | FileRef): Promise<RefPermission>;
  isSameEntry(a: DirRef | FileRef, b: DirRef | FileRef): Promise<boolean>;
  resolve(dir: DirRef, ref: DirRef | FileRef): Promise<string[] | null>;
  readable(ref: DirRef | FileRef): boolean;
}

export interface PageLocation {
  book: Book;
  page: Page;
  source?: Source;
}
export type ProviderRegistry = Partial<Record<ProviderKind, SourceProvider>>;
