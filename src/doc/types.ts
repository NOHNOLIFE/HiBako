import type { Book, BookId, Page, PageName, PlaylistRun } from '../types/model.ts';
import type { DocFormat, DocHandle, DocIntent, DocExt, DocItem } from '../types/doc.ts';
import type { BookArrange, FileArrange, ListEdge, ListSwitchApi } from '../types/lists.ts';

export interface DocFacts {
  text: string;
  ratio: number;
  count?: number;
  size?: number;
  encoding?: string;
}
export interface DocView {
  readonly book: Book | null;
  readonly page: Page | null;
  readonly handle: DocHandle | null;
  readonly usable: boolean;
  readonly format: DocFormat;
  readonly zoom: number;
  readonly facts: DocFacts;
  whenReady(run: (handle: DocHandle) => void): void;
  readonly scroller: HTMLElement;
  here(): number;
  row(y?: number): number;
  markRatio(at: number, top: number): number;
  spot(at: number): DOMRect | null;
  readonly goal: number | null;
  jump(at: number, how?: 'page' | 'mark' | 'restore'): void;
  open(book: Book, i: number, at?: number): void;
  focus(): void;
}
export interface DocFilterApi {
  readonly types: DocExt[];
  readonly marked: boolean;
  readonly query: string;
  filtering(): boolean;
  passes(item: DocItem): boolean;
  setTypes(types: readonly DocExt[]): void;
  setMarked(on: boolean): void;
  setQuery(query: string): void;
  clear(): void;
}
export interface DocListApi extends ListSwitchApi {
  readonly filter: DocFilterApi;
  items(): DocItem[];
  includesBook(book: Book): boolean;
  index(book: Book, page: Page): number;
  neighbors(book: Book, page: Page): { prev: DocItem | null; next: DocItem | null };
  live(item: DocItem): DocItem | null;
  firstMatch(): DocItem | undefined;
  resolve(runs: readonly PlaylistRun[]): DocItem[];
  source(): string | null;
  addBooks(books: readonly Book[]): number;
  opened(book: Book, pageIndex: number): void;
  opening(book: Book, pageIndex: number): void;
  removeAll(list: readonly DocItem[]): void;
  clear(): void;
  move(list: readonly DocItem[], to: ListEdge | number): void;
  arrangeBooks(kind: BookArrange, picked?: readonly DocItem[]): Promise<unknown>;
  arrangeFiles(kind: FileArrange, picked?: readonly DocItem[]): Promise<unknown>;
  remap(book: BookId, map: ReadonlyMap<PageName, PageName | null>): void;
}

export interface DocBoot extends DocIntent {
  book: BookId;
}

export interface DocApi {
  list: DocListApi;
  open(book: Book, pageIndex: number, at?: number, fresh?: boolean): void;
  readonly on: boolean;
  stop(): void;
  readonly current: DocBoot | null;
  readonly position: { book: BookId; page: PageName; text: string; ratio: number } | null;
  restore(target: DocBoot): void;
  exit(): void;
  boot(target: DocBoot, opened: boolean): void;
  leaving(book: Book | null, opts?: { auto?: boolean; keep?: boolean; quiet?: boolean }): void;
}

export interface DocCtx {
  doc: DocApi;
}
