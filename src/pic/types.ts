import type { Book, BookId, Page } from '../types/model.ts';

export interface FoundPic {
  url: string;
  w: number;
  h: number;
  from?: { book: Book; page: Page };
}
export interface PicOptions {
  away?: number;
  frame?: 'pan' | 'whole';
  fog?: boolean;
  ready?(w?: number, h?: number): void;
  fail?(): void;
}
export interface PicApi {
  show(box: HTMLElement, book: Book, page?: Page | null, opts?: PicOptions): void;
  find(book: Book | null | undefined, page?: Page | null, signal?: AbortSignal): Promise<FoundPic | null>;
  ratio(book: Book, page?: Page | null): number;
  drop(box: Element): void;
  refresh(root: ParentNode): void;
}
export interface PicCtx {
  pic: PicApi;
  coverChanged(id: BookId): void;
}
