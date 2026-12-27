import type { Book, BookBase, Bookmark, MediaBookmark, Page, PageName, Seconds } from '../types/model.ts';

import type { FileRef, ListSource } from '../types/panes.ts';
import type * as Shared from '../types/marks.ts';
export type MarkItem = Shared.MarkItem;
export type PageMarkSummary = Shared.PageMarkSummary;

export interface MarkRef {
  book: Book;
  id: string;
}
export interface RangeFront {
  book: Book;
  page: Page;
  f?: number;
  t?: Seconds;
}
export type MarkPos = { f: number; x?: number; t?: undefined } | { t: Seconds; f?: undefined };
export interface HerePos {
  i: number;
  x?: number;
  f: number;
  page: PageName;
  h: number;
  player?: undefined;
  t?: undefined;
}
export interface MediaTargetPos {
  i: number;
  page: PageName;
  t: Seconds;
  player: object;
  f?: undefined;
  h?: undefined;
}
export type TargetPos = HerePos | MediaTargetPos;
export interface OriginLook {
  shown: boolean;
  why: string;
  label: string;
}
export interface AddToItem {
  book: Book;
  page: Page;
  a?: Seconds;
  b?: Seconds;
}
export interface AddToOptions {
  title?: string;
}
export interface MarksApi {
  list(book: Pick<BookBase, 'pages' | 'bookmarks'>): MarkItem[];
  pages(book: Book): ReadonlyMap<number, PageMarkSummary>;
  thumbKey(book: Pick<BookBase, 'id'>, bm: Pick<Bookmark, 'id'>): string;
  isMedia: {
    (m: Bookmark | null | undefined): m is MediaBookmark;
    (m: MarkPos | null | undefined): m is { t: Seconds; f?: undefined };
    (m: { t?: unknown } | null | undefined): m is { t: Seconds };
  };
  face(tile: HTMLElement, book: Book, x: MarkItem, profile?: 'lite' | 'full'): void;
  shape(): number;
  nearest(): MarkRef | null;
  drawBar(
    bar: HTMLElement,
    book: Book | null,
    page: Page | null,
    d: Seconds | null | undefined,
    seek: ((t: Seconds, file?: { book?: Book | null; page: Page } | null) => void) | null,
    tl?: unknown,
  ): void;
  attachPlayer(player: unknown): void;
  playing(file: () => FileRef | null): ListSource;
  where(book: Book, x: MarkItem): string;
  name(book: Book | null | undefined, bm: Bookmark | null | undefined): string;
  changed(book: Book): void;
  add(player?: unknown): Promise<boolean>;
  markRange(player?: unknown): Promise<boolean> | undefined;
  target(player?: unknown): TargetPos | null;
  spotHere(player?: unknown): (() => DOMRect | null) | null;
  spotFile(file: FileRef): (() => DOMRect | null) | null;
  here(): HerePos | null;
  seat(i: number, pos: MarkPos | Bookmark): number;
  starts(): boolean;
  originLook(book: Book | null | undefined, page: Page): OriginLook;
  showOrigin(book: Book | null | undefined, page: Page, player?: unknown): boolean;
}
export interface RangeApi {
  mark(player?: unknown): Promise<boolean>;
  front(): RangeFront | null;
  clear(): void;
  jump(): void;
}

export interface AddToApi {
  open(items: AddToItem[], opts?: AddToOptions): Promise<Book | null>;
  pick(): Promise<Book | null>;
  file(item: AddToItem): Promise<Book | null>;
  label(): string;
}

export interface MarksCtx {
  marks: MarksApi;
  range: RangeApi;
  addTo: AddToApi;
  pbf: { check(books: readonly (Book | null | undefined)[] | null | undefined, fresh?: boolean): void };
}
