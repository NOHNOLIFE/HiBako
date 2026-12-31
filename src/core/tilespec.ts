import type { PageKind } from '../types/model.ts';

export type Tier = 's' | 'm' | 'l';
export type TileKind = 'book' | 'page' | 'mark';
export type ActiveShowMode = 'on' | 'hot';

export interface TileNameInfo {
  kind: TileKind;
  av?: PageKind;
  named?: boolean;
  name?: string | null;
  file?: string | null;
  title?: string | null;
}
export interface TileNameSpec {
  main: string;
  icon: 'bookmark' | null;
  when: ActiveShowMode;
}

const TIERS = ['s', 'm', 'l'] as const;
export const EDGES = { m: 92, l: 140 } as const;
export const HYST = 4;
const EDGE: readonly [number, number] = [EDGES.m, EDGES.l];
export function tierOf(width: number, prev?: string): Tier {
  const p0 = TIERS.indexOf(prev as Tier);
  if (!(width > 0)) return p0 < 0 ? 's' : (prev as Tier);
  if (p0 < 0) return TIERS[EDGE.filter((e) => width >= e).length];
  let p = p0;
  while (p < 2 && width >= EDGE[p] + HYST) p++;
  while (p > 0 && width < EDGE[p - 1] - HYST) p--;
  return TIERS[p];
}

export const ACTIONS_MAX: Record<Tier, number> = { s: 2, m: 3, l: 5 };

export const STATE = { hot: 'is-hot', cur: 'is-cur', picked: 'is-picked', bad: 'is-bad', load: 'is-load' } as const;

export function nameOf({ kind, av = 'image', named, name, file, title }: TileNameInfo): TileNameSpec | null {
  const own = kind === 'mark' && named,
    main = kind === 'book' ? title : own ? name : av === 'image' ? null : file;
  return main ? { main, icon: own ? 'bookmark' : null, when: kind === 'book' ? 'on' : 'hot' } : null;
}
