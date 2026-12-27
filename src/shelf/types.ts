import type {
  Book,
  BookId,
  FolderBook,
  LooseBook,
  Page,
  PageName,
  SearchHandoff,
  Seconds,
  Source,
  VirtualBook,
  VirtualPage,
} from '../types/model.ts';
import type { ShelfView } from '../types/prefs.ts';

export type ShelfViewTab = ShelfView | 'expired';
export type OpenPlace = 'player' | 'text';
export type ShelfDrawReason = 'open' | 'view' | 'filter' | 'sort' | 'layout' | 'update';

export interface BookPeekInfo {
  book: Book;
  note?: string;
  over?: Element | null;
}
export interface BookPeekTarget extends BookPeekInfo {
  el: Element;
}
export interface BookPeekApi {
  attach(box: Element, resolve: (target: Element) => BookPeekTarget | null | undefined): void;
  show(el: Element, info: BookPeekInfo | null | undefined): void;
  hide(): void;
}

export interface VirtualOrigin {
  book: FolderBook | LooseBook;
  page: Page;
}
export interface VirtualItemInput {
  book: Book;
  page: Page;
  a?: Seconds | null;
  b?: Seconds | null;
}
export interface VirtualCreateOptions {
  title?: string;
  items?: readonly VirtualItemInput[];
  where?: 'start' | 'end';
}

export interface VirtualApi {
  is(book: Book | null | undefined): book is VirtualBook;
  list(): VirtualBook[];
  originOf(book: Book, page: Page): VirtualOrigin | null;
  lost(book: Book | null | undefined): number;
  create(opts?: VirtualCreateOptions): VirtualBook;
  append(book: Book, items: readonly VirtualItemInput[], where?: 'start' | 'end'): VirtualPage[];
  insert(book: Book, items: readonly VirtualItemInput[], at: number | 'start' | 'end'): VirtualPage[];
  patch(book: Book, name: PageName, range: { a?: Seconds; b?: Seconds }): Promise<boolean>;
  saved(book: Book): Promise<boolean>;
  move(book: Book, names: readonly PageName[], at: number | 'start' | 'end'): void;
  remove(book: Book, names: Iterable<PageName>): number;
  settle(): VirtualBook[];
}

export interface ShelfCtx {
  orderBooks(list: Book[]): Book[];
  matchFilter(book: Book): boolean;
  drawShelf(reason?: ShelfDrawReason): void;
  redrawShelf(): void;
  shelfGo(view: ShelfViewTab, reveal?: BookId): void;
  shelfAnchor(): BookId | null;
  shelfView(): ShelfViewTab;
  clearFilters(): void;
  searchHandoff(): SearchHandoff;
  tempSearchBusy(): Promise<Set<string>>;
  filtering(): boolean;
  readFolderTimes(list: readonly Book[], active: () => boolean): Promise<boolean>;
  refreshCard(book: Book): void;
  openBook(book: Book): void;
  openIn(book: Book, place: OpenPlace): void;
  pageIn(book: Book, place: OpenPlace): Page | null;
  regain(book: Book): Promise<boolean>;
  pickCover(book: Book | null | undefined): void;
  canSetCover(player?: unknown): boolean;
  canSetVideoArt?(player?: unknown): boolean;
  bookPeek: BookPeekApi;
  virtual: VirtualApi;
  packPass: PackPassApi;
}

export interface PackPassApi {
  locked(book: Book): boolean;
  pending(book: Book): boolean;
  unlock(book: Book, ask?: boolean): Promise<boolean>;
  gate(book: Book | null, go: () => void, quiet?: boolean): boolean;
  candidates(src: Source, fingerprint: string): string[];
  clean(): Promise<void>;
}
