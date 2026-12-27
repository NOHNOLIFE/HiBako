import type { Book, BookId, PageKind } from '../types/model.ts';
import { pageKind, pageList } from './model.ts';
import { allPages } from './sources.ts';
import { isVirtual } from './virtual.ts';

export function bookStats(book: Book) {
  const visibleKinds: Record<PageKind, number> = { image: 0, video: 0, audio: 0, doc: 0 };
  for (const page of pageList(book)) visibleKinds[pageKind(page)]++;
  if (!isVirtual(book)) return { visibleKinds, originBooks: 0 };

  const origins = new Set<BookId>();
  for (const page of allPages(book)) if (page.ref?.book) origins.add(page.ref.book);
  return { visibleKinds, originBooks: origins.size };
}
