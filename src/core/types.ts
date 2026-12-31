import type { Book, BookId, EpochMs, NamedShelf } from '../types/model.ts';
import type { EventBus } from '../types/events.ts';
import type { Lang, PrefAccess, PrefRegistry } from '../types/prefs.ts';
import type { ResourceResolver } from '../types/provider.ts';
import type { LibraryVersion } from '../types/storage.ts';
import type { PlatformHost } from '../types/platform.ts';

export interface DiskTurn {
  readonly owner: boolean;
  turn(): Promise<void>;
  check(): Promise<boolean>;
  done(): void;
}
export type ReloadReason = 'reset' | 'merge' | 'replace' | 'clear' | 'repoint';

export interface TempShelfInfo {
  id: string;
  ids: readonly BookId[];
  updatedAt: EpochMs;
  mine: boolean;
  busy: boolean;
}
export interface ShelfTarget {
  readonly id: string | null;
  readonly tempId: string;
  readonly generation: number;
  readonly expected?: NamedShelf;
  readonly ids: readonly BookId[];
}
export type ShelfCommand =
  | { kind: 'clear' }
  | { kind: 'front' | 'back' | 'drop' | 'arrange' | 'ensure'; ids: readonly BookId[] }
  | { kind: 'drag'; ids: readonly BookId[]; before: BookId | null; shown: readonly BookId[] };
export type ShelfResult = 'saved' | 'conflict' | 'frozen' | 'failed';
export interface ShelvesApi {
  captureTarget(): ShelfTarget;
  matches(target: ShelfTarget): boolean;
  commit(target: ShelfTarget, op: ShelfCommand): Promise<ShelfResult>;
  current(): string | null;
  ids(): readonly BookId[];
  temp(): readonly BookId[];
  has(id: BookId): boolean;
  list(): Book[];
  last(): BookId | null;
  order(list: Book[]): Book[];
  named(): readonly NamedShelf[];
  history(): Promise<TempShelfInfo[]>;
  use(id: string | null): void;
  openTemp(id: string): Promise<boolean | null>;
  saveAs(name: string, from?: readonly BookId[], stay?: boolean): NamedShelf;
  rename(id: string, name: string): void;
  remove(id: string, expected?: NamedShelf): Promise<ShelfResult>;
  copyToTemp(id: string): void;
  clear(target?: ShelfTarget): Promise<ShelfResult>;
  front(list: readonly Book[]): void;
  ensure(book: Book): void;
  drop(list: readonly Book[]): void;
  back(list: readonly Book[]): void;
  arrange(list: readonly Book[]): void;
  forget(ids: Iterable<BookId>): Promise<ShelfResult>;
  archive(list: readonly Book[], on: boolean): Promise<void>;
  flush(): void;
}

export type SaveStatus = 'committed' | 'unchanged' | 'deleted' | 'conflict' | 'frozen' | 'failed';
export interface SaveResult {
  id: BookId;
  status: SaveStatus;
  ok: boolean;
  batch: number;
  commit?: BookCommit;
  error?: unknown;
}
export interface BookCommit {
  id: BookId;
  instance: string;
  revision: number;
  deleted: boolean;
  library?: LibraryVersion;
}

export interface CoreCtx {
  shelves: ShelvesApi;
  books: Map<BookId, Book>;
  persist(book: Book, fields?: string[]): Promise<SaveResult>;
  persistFields(list: Book[], fields: string[]): Promise<SaveResult[]>;
  resolver: ResourceResolver;
  host: PlatformHost;
  expired(book: Book): boolean;
  readonly lang: Lang;
  t(key: string): string;
  fmt(key: string, vars: Record<string, string | number>): string;
  title(book: Book): string;
  get: PrefAccess['get'];
  put: PrefAccess['put'];
  prefs: PrefRegistry;
  on: EventBus['on'];
  emit: EventBus['emit'];
  disk: DiskTurn;
  hold(): Promise<void>;
  reloadOthers(reason: ReloadReason): void;
  broadcastHide(seed: number): void;
}
