import type { DocBookmark } from '../types/model.ts';

export interface MarkBucket {
  from: number;
  end: number;
  fraction: number;
}
export function markBuckets(marks: readonly DocBookmark[], width: number, project: (at: number, i: number) => number) {
  const buckets: MarkBucket[] = [],
    resolution = Math.max(1, Math.floor(width / 6));
  let last = -1;
  for (let i = 0; i < marks.length; i++) {
    const fraction = Math.max(0, Math.min(1, project(marks[i].at, i))),
      key = Math.round(fraction * resolution);
    if (key !== last) buckets.push({ from: i, end: i + 1, fraction });
    else {
      const bucket = buckets[buckets.length - 1];
      bucket.end = i + 1;
      if (fraction === 1) bucket.fraction = 1;
    }
    last = key;
  }
  return buckets;
}
