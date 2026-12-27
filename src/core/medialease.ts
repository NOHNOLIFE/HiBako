import type { Book, Page } from '../types/model.ts';
import type { MediaResource, ResourceResolver } from '../types/provider.ts';

interface MediaRef {
  book: Book;
  page: Page;
}
interface Budget {
  purpose: 'play' | 'frame' | 'duration' | 'peek' | 'art';
  timeout: number;
  signal?: AbortSignal;
}
export type BorrowedMedia = Omit<MediaResource, 'release'>;

export function acquireMedia(
  resolver: ResourceResolver,
  { book, page }: MediaRef,
  { purpose, signal, timeout }: Budget,
): Promise<MediaResource> {
  return acquireWithin(
    (request) => resolver.openMedia(book, page, { play: purpose === 'play', signal: request }),
    (res) => res.release(),
    timeout,
    signal,
  );
}

export function acquireWithin<T>(
  open: (signal: AbortSignal) => Promise<T>,
  discard: (value: T) => void,
  timeout: number,
  signal?: AbortSignal,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const ctl = new AbortController();
    const cancel = (name: 'AbortError' | 'TimeoutError'): void => {
      if (ctl.signal.aborted) return;
      const error = new DOMException('', name);
      cleanup();
      reject(error);
      ctl.abort(error);
    };
    const abort = (): void => cancel('AbortError');
    const timer = setTimeout(() => cancel('TimeoutError'), timeout);
    function cleanup(): void {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
    if (signal?.aborted) return abort();
    signal?.addEventListener('abort', abort);
    try {
      const request = signal ? AbortSignal.any([signal, ctl.signal]) : ctl.signal;
      open(request).then(
        (res) => {
          cleanup();
          if (ctl.signal.aborted) discard(res);
          else resolve(res);
        },
        (e) => {
          cleanup();
          reject(e);
        },
      );
    } catch (e) {
      cleanup();
      reject(e);
    }
  });
}

export async function withMedia<T>(
  resolver: ResourceResolver,
  ref: MediaRef,
  budget: Budget,
  use: (media: BorrowedMedia) => Promise<T>,
): Promise<T> {
  const res = await acquireMedia(resolver, ref, budget);
  try {
    if (budget.signal?.aborted) throw new DOMException('', 'AbortError');
    return await use(res);
  } finally {
    res.release();
  }
}
