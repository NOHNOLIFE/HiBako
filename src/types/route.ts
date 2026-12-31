import type { Book, Page } from './model.ts';

export type MainPage = 'library' | 'reader' | 'player' | 'text';
export type OverviewPage = 'marks' | 'thumbs';
export type PageId = MainPage | OverviewPage;
export interface PageLook {
  book?: Book | null;
  page?: Page | null;
  name?: string;
  place?: string;
  live?: boolean;
}
export interface SheetPage {
  can(): boolean;
  open(): void;
  close(): void;
  live(): boolean;
}
export interface RouteHost {
  look(page: PageId, base: MainPage): PageLook | null;
  cover(book: Book, page?: Page | null, signal?: AbortSignal): Promise<string | null>;
  draw(box: HTMLElement, book: Book, page?: Page | null): void;
  drop(box: Element): void;
  current(): PageId;
  go(page: PageId, base: MainPage): void;
  uncover(): void;
  can?(page: PageId, base: MainPage): boolean;
}
export interface Route extends Pick<RouteHost, 'cover' | 'draw' | 'drop'> {
  look(page: PageId): PageLook | null;
  readonly pages: readonly PageId[];
  current(): PageId;
  base(): MainPage;
  go(page: PageId): void;
  can(page: PageId): boolean;
  turn(overview: boolean, d: 1 | -1): void;
  back(): void;
  restore(run: () => boolean, over: OverviewPage | null, from: MainPage | null): void;
  sync(): void;
  on(fn: (page: PageId) => void): () => void;
  touch(page?: MainPage, cover?: Book): void;
  watch(fn: (page?: MainPage, cover?: Book) => void): () => void;
}
