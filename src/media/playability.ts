import type { Book, Page } from '../types/model.ts';
import { isAvPage } from '../core/model.ts';
import { mediaVersion, observedStamp } from '../core/mediasource.ts';

export type MediaFailure = 'decode' | 'known' | 'read' | 'timeout' | 'pack';

export function playability() {
  const failures = new WeakMap<Page, { book: Book; version: string; bad?: string; why: MediaFailure }>();
  function failed(book: Book, page: Page, why: MediaFailure): void {
    failures.set(page, { book, version: mediaVersion(book, page), bad: page.bad, why });
  }
  function reason(page: Page): MediaFailure | null {
    const f = failures.get(page);
    if (f && f.bad === page.bad) {
      if (f.version !== mediaVersion(f.book, page)) return null;
      if (f.why !== 'known') return f.why;
    }
    if (!page.bad) return null;
    const stamp = observedStamp(page);
    return stamp && stamp !== page.bad ? null : 'known';
  }
  return {
    failed,
    reason,
    playable: (page: Page | null | undefined): page is Page => !!page && isAvPage(page) && !reason(page),
    ready(page: Page): boolean {
      return failures.delete(page);
    },
  };
}
