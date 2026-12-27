import type { PageKind } from '../types/model.ts';

export type Tier = 's' | 'm' | 'l';
export type TileKind = 'book' | 'page' | 'mark';
export type ShowMode = 'on' | 'hot' | '';
export type ActiveShowMode = 'on' | 'hot';

export interface TileNameInfo {
  kind: TileKind;
  av?: PageKind;
  named?: boolean;
  name?: string | null;
  file?: string | null;
  title?: string | null;
}
export type TileNameId = 'title' | 'markname' | 'fnameImg' | 'fname';
export interface TileNameSpec {
  id: TileNameId;
  main: string;
  icon: 'bookmark' | null;
  when: ActiveShowMode;
}

const TIERS = ['s', 'm', 'l'] as const;
export const EDGES = { m: 100, l: 150 } as const;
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

const SHOW: Record<TileNameId, Record<Tier, ShowMode>> = {
  title: { s: '', m: 'on', l: 'on' },
  markname: { s: '', m: 'on', l: 'on' },
  fname: { s: '', m: 'on', l: 'on' },
  fnameImg: { s: '', m: '', l: 'hot' },
};

export function nameOf(info: TileNameInfo, tier: Tier): TileNameSpec | null {
  const { kind, av = 'image' } = info;
  let id: TileNameId,
    main: string | null | undefined,
    icon: 'bookmark' | null = null;
  if (kind === 'book') {
    id = 'title';
    main = info.title;
  } else if (kind === 'mark' && info.named) {
    id = 'markname';
    main = info.name;
    icon = 'bookmark';
  } else if (av === 'image') {
    if (kind !== 'page') return null;
    id = 'fnameImg';
    main = info.file;
  } else {
    id = 'fname';
    main = info.file;
  }
  const when = SHOW[id][tier];
  if (!when || !main) return null;
  return { id, main, icon, when };
}
