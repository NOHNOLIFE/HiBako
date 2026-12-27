import type { Book, LooseBook, Page } from '../types/model.ts';
import { unavailable } from './handles.ts';

export const live = new WeakMap<Page, File>(),
  pbfLive = new WeakMap<Page, File>(),
  subLive = new WeakMap<Page, Map<string, File>>();

export const isLoose = (book: Book): book is LooseBook => !book.virtual && !book.sources?.length;
export const readablePage = (p: Page): boolean => live.has(p) || (!!p.handle && !unavailable(p.handle));
