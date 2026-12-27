import type { Book, BookId, ThumbRecord } from './model.ts';
import type { KeyPrefix, StoreName, StoreWriteMethod } from './events.ts';

export type Unsubscribe = () => void;

export type StoredBook = Book;

export interface BookRepository {
  get(id: BookId): Promise<StoredBook | undefined>;
  getAll(): Promise<StoredBook[]>;
  getAllKeys(): Promise<BookId[]>;
  delete(id: BookId): Promise<void>;
  clear(): Promise<void>;
  update(
    ids: ReadonlyArray<BookId>,
    fn: (id: BookId, stored: StoredBook | undefined) => StoredBook | undefined,
    mode?: 'progress',
  ): Promise<void>;
  putMany(records: ReadonlyArray<StoredBook>): Promise<void>;
  put(record: StoredBook): Promise<void>;
}

export interface ThumbCache {
  get(key: string): Promise<ThumbRecord | undefined>;
  put(key: string, value: ThumbRecord): Promise<void>;
  delete(key: string): Promise<void>;
  deletePrefix(prefix: string): Promise<void>;
  clear(): Promise<void>;
  getAllKeys(): Promise<string[]>;
  count(): Promise<number>;
  putMany(items: ReadonlyArray<{ key: string; value: ThumbRecord }>): Promise<void>;
}

export interface KeyValueStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
  keys(): string[];
  onExternalChange(fn: (key: string | null, newValue: string | null) => void): Unsubscribe;
}

export type SessionStore = Omit<KeyValueStore, 'onExternalChange' | 'keys'>;

export interface LibraryVersion {
  readonly instanceId: string;
  readonly epoch: number;
  readonly sessionEpoch: number;
  readonly revision: number;
  readonly backupRevision: number;
  readonly userRevision: number;
}

export interface ImageIdentity {
  key: string;
  contentId: string;
  w: number;
  h: number;
  type: string;
  size: number;
}

export interface LibrarySnapshot extends LibraryVersion {
  books: StoredBook[];
  userData: Map<string, string>;
  images: ImageIdentity[];
}

export interface LibraryPlan {
  clearBooks?: boolean;
  clearThumbs?: boolean;
  clearUserData?: boolean;
  deleteBooks?: readonly BookId[];
  books?: readonly StoredBook[];
  deleteThumbs?: readonly string[];
  deletePrefixes?: readonly string[];
  thumbs?: readonly { key: string; value: ThumbRecord }[];
  userData?: ReadonlyMap<string, string | null>;
}

export interface UserCommit<T> extends LibraryVersion {
  result: T;
  changed: readonly string[];
}

export type DrainChannel = <T>(submit: () => T) => T;
export type Drainer = (submit: DrainChannel) => void | Promise<void>;
export interface LibraryRepository {
  readonly loadedVersion: LibraryVersion | undefined;
  readVersion(): Promise<LibraryVersion>;
  readSnapshot(): Promise<LibrarySnapshot>;
  readImage(image: ImageIdentity): Promise<ThumbRecord>;
  commit(plan: LibraryPlan, expected: LibraryVersion): Promise<LibraryVersion>;
  tryCommit(plan: LibraryPlan, expected: LibraryVersion): Promise<LibraryVersion | null>;
  applyRestore(plan: LibraryPlan, expected: LibraryVersion, token: string): Promise<LibraryVersion>;
  ensureLooseAlbum(candidate: StoredBook): Promise<StoredBook>;
  mutateUserData<T>(keys: readonly string[], edit: (values: Map<string, string>) => T): Promise<UserCommit<T>>;
  onCommit(fn: (version: LibraryVersion, userKeys: readonly string[]) => void): Unsubscribe;
  registerDrainer(fn: Drainer): Unsubscribe;
  drain(): Promise<void>;
}

export interface OperationLease {
  readonly token: string;
  release(reason?: string): Promise<void>;
}

export type StatsMap = Map<string, unknown>;
export interface StatsStore {
  keys(): Promise<string[]>;
  all(): Promise<StatsMap>;
  put(key: string, value: unknown): Promise<void>;
  edit(fn: (all: StatsMap) => void): Promise<void>;
}

export interface StorageAdapter {
  readonly stats: StatsStore;
  readonly library: LibraryRepository;
  readonly ready: Promise<void>;
  hold(reason?: string, exclusive?: boolean): Promise<OperationLease>;
  onReload(fn: (reason?: string) => void): Unsubscribe;
  onResume(fn: () => void): Unsubscribe;
  onWriteError(fn: (error: unknown) => void): Unsubscribe;
  readonly books: BookRepository;
  readonly thumbs: ThumbCache;
  readonly kv: KeyValueStore;
  readonly session: SessionStore;
  freeze(): void;
  isFrozen(): boolean;
  onWrite(
    fn: (store: StoreName, method: StoreWriteMethod, key: string | KeyPrefix | null | undefined) => void,
  ): Unsubscribe;
  onBlocked(fn: () => void): Unsubscribe;
  onVersionChange(fn: () => void): Unsubscribe;
}
