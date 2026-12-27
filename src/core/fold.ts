import type { DocKind, PageKind } from '../types/model.ts';
import type { PlayMode } from '../types/prefs.ts';

export type FoldRun = [start: number, end: number];

export const foldOn = (mode: PlayMode | null | undefined): boolean => (mode ?? 'mixed') !== 'mixed';
export const keeps = (mode: PlayMode, kind: PageKind): boolean =>
  mode === 'comic' ? kind === 'image' : mode === 'media' ? kind === 'video' || kind === 'audio' : true;
export function folded({
  kinds,
  mode = 'mixed',
  gone = null,
}: {
  kinds: readonly PageKind[];
  mode?: PlayMode;
  gone?: ArrayLike<number> | null;
}): Uint8Array {
  const out = new Uint8Array(kinds.length);
  for (let j = 0; j < kinds.length; j++) if (gone?.[j] || !keeps(mode, kinds[j])) out[j] = 1;
  return out;
}
export function goneDocs(docs: readonly (DocKind | null)[], show: Record<DocKind, boolean>): Uint8Array | null {
  if ((show.pdf && show.text) || docs.every(Boolean)) return null;
  const out = Uint8Array.from(docs, (d) => (d && !show[d] ? 1 : 0));
  return out.includes(1) ? out : null;
}
export function runsOf(hide: ArrayLike<number>): FoldRun[] {
  const out: FoldRun[] = [];
  for (let j = 0; j < hide.length;) {
    if (!hide[j]) {
      j++;
      continue;
    }
    let e = j + 1;
    while (e < hide.length && hide[e]) e++;
    out.push([j, e]);
    j = e;
  }
  return out;
}
export function runAt(runs: readonly FoldRun[], i: number): FoldRun | null {
  let lo = 0,
    hi = runs.length - 1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1,
      r = runs[m];
    if (i < r[0]) hi = m - 1;
    else if (i >= r[1]) lo = m + 1;
    else return r;
  }
  return null;
}
export function unfolded(runs: readonly FoldRun[], n: number, i: number): number {
  const r = runAt(runs, i);
  if (!r) return i;
  if (r[1] < n) return r[1];
  return r[0] > 0 ? r[0] - 1 : r[0];
}
