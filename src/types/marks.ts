import type { Bookmark } from './model.ts';

export interface MarkItem {
  readonly i: number;
  readonly bm: Bookmark;
}

export interface PageMarkSummary {
  readonly n: number;
}
