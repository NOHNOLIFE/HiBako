import type { FileRef } from '../types/model.ts';
import type { PackIssue } from '../types/provider.ts';
import { errName, timed } from '../core/handles.ts';
import { zipVolumes } from './zip.ts';

export interface VolumePlan<T> {
  name: string;
  title: string;
  kind: 'single' | 'split' | 'span';
  parts: T[];
  missing: string[];
  ambiguous?: true;
}

const SINGLE = /^(.+)\.(zip|cbz)$/i;
const SPLIT = /^(.+\.(?:zip|cbz))\.(\d{3,})$/i;
const SPAN = /^(.+)\.z(\d{2,})$/i;
export const isPackName = (name: string): boolean => SINGLE.test(name) || SPLIT.test(name) || SPAN.test(name);
export const packTitle = (name: string): string => name.replace(/\.\d{3,}$/, '').replace(/\.(zip|cbz)$/i, '');
const pad = (n: number, w: number): string => String(n).padStart(w, '0');

export function planVolumes<T extends { name: string }>(entries: readonly T[]): VolumePlan<T>[] {
  type Group = { first: number; base: string; split: boolean; numbered: { entry: T; n: number; width: number }[] };
  const groups = new Map<string, Group>(),
    tails = new Map<string, number[]>(),
    singles = new Set<number>(),
    out: Array<[number, VolumePlan<T>]> = [];
  entries.forEach((entry, i) => {
    const { name } = entry,
      split = SPLIT.exec(name),
      m = split ?? SPAN.exec(name);
    if (m) {
      const base = m[1],
        key = (split ? 'split:' : 'span:') + base.toLowerCase();
      let g = groups.get(key);
      if (!g) groups.set(key, (g = { first: i, base, split: !!split, numbered: [] }));
      g.numbered.push({ entry, n: +m[2], width: m[2].length });
    } else if (SINGLE.test(name)) {
      singles.add(i);
      const key = name.toLowerCase();
      let list = tails.get(key);
      if (!list) tails.set(key, (list = []));
      list.push(i);
    }
  });
  for (const { first, base, split, numbered } of groups.values()) {
    const ends = split ? [] : (tails.get(base.toLowerCase() + '.zip') ?? []),
      name = split ? base : ends.length === 1 ? entries[ends[0]].name : base + '.zip',
      missing: string[] = [];
    numbered.sort((a, b) => a.n - b.n);
    let ambiguous =
        ends.length > 1 || numbered.some(({ entry }) => (split ? SPLIT : SPAN).exec(entry.name)?.[1] !== base),
      prev = 0;
    for (const { n, width } of numbered) {
      if (n <= prev || n > 65535) {
        ambiguous = true;
        continue;
      }
      if (n - prev > 1001) ambiguous = true;
      else for (let j = prev + 1; j < n; j++) missing.push(base + (split ? '.' : '.z') + pad(j, width));
      prev = n;
    }
    const parts = numbered.map((x) => x.entry);
    for (const i of ends) {
      singles.delete(i);
      parts.push(entries[i]);
    }
    if (!split && !ends.length) missing.push(name);
    out.push([
      Math.min(first, ends[0] ?? first),
      {
        name,
        title: packTitle(name),
        kind: split ? 'split' : 'span',
        parts,
        missing,
        ...(ambiguous && { ambiguous: true as const }),
      },
    ]);
  }
  for (const i of singles) {
    const entry = entries[i],
      name = entry.name;
    out.push([i, { name, title: packTitle(name), kind: 'single', parts: [entry], missing: [] }]);
  }
  return out.sort(([a], [b]) => a - b).map(([, v]) => v);
}

export async function verifiedPlans(
  entries: readonly FileRef[],
  getFile: (r: FileRef) => Promise<File>,
): Promise<VolumePlan<FileRef>[]> {
  const plans = planVolumes(entries),
    standalone = new Set<FileRef>(),
    unknown = new Set<FileRef>();
  for (const p of plans)
    if (p.kind === 'span') {
      for (const r of p.parts)
        if (SINGLE.test(r.name)) {
          try {
            if ((await timed(r, async () => zipVolumes(await getFile(r)))) === 1) standalone.add(r);
          } catch {
            p.ambiguous = true;
            unknown.add(r);
          }
        }
    }
  if (!standalone.size) return plans;
  const order = new Map(entries.map((x, i) => [x, i]));
  const first = (p: VolumePlan<FileRef>) => p.parts.reduce((n, x) => Math.min(n, order.get(x)!), Infinity);
  const result = [...planVolumes(entries.filter((x) => !standalone.has(x))), ...planVolumes([...standalone])];
  for (const p of result) if (p.parts.some((r) => unknown.has(r))) p.ambiguous = true;
  return result.sort((a, b) => first(a) - first(b));
}

export function spanMissing(name: string, present: readonly string[], count: number): string[] {
  const stem = name.replace(/\.(zip|cbz)$/i, ''),
    have = new Set(present.map((n) => n.toLowerCase())),
    out: string[] = [];
  for (let i = 1; i < count && i <= 65535 && out.length < 1000; i++) {
    const n = stem + '.z' + pad(i, 2);
    if (!have.has(n.toLowerCase())) out.push(n);
  }
  return out;
}
export function volumeIssue(plan: VolumePlan<FileRef>, failure?: unknown): PackIssue | null {
  const { name, parts, kind, missing, ambiguous } = plan;
  if (ambiguous) return { name, error: 'AmbiguousVolumes' };
  if (missing.length) return { name, missing };
  if (!failure) return null;
  const need =
      kind === 'split' ? 0 : Number(/pack volumes missing: \d+ of (\d+)/.exec((failure as Error)?.message ?? '')?.[1]),
    absent = need
      ? spanMissing(
          name,
          parts.map((x) => x.name),
          need,
        )
      : [];
  return absent.length ? { name, missing: absent } : { name, error: errName(failure) ?? 'Error' };
}
