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

export interface StorageAdapter {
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
