import type { FileRef, SourceLocator } from '../types/model.ts';

export interface HibAt {
  at: 'folder' | 'pack';
  root: string;
}
export interface Placed {
  path?: string;
  locator?: SourceLocator;
  file?: FileRef[];
}
const trim = (s: string): string => s.replace(/^\/+|\/+$/g, '');
export const shallow = (rel: string | null): boolean => rel != null && !rel.includes('/');
export const joinDir = (a: string, b: string): string => (a && b ? a + '/' + b : a || b);
export const isPackPlaced = (s: Placed): boolean => s.locator?.provider === 'pack';
export const packFile = (s: Pick<Placed, 'locator' | 'file'>): string =>
  /^[^:]*:\d+:(.+)$/.exec(s.locator?.fingerprint ?? '')?.[1] ?? s.file?.[0]?.name ?? '';
export function under(p: string, root: string): string | null {
  if (!root) return p;
  if (p === root) return '';
  return p.startsWith(root + '/') ? p.slice(root.length + 1) : null;
}
export function packHome(s: Placed): string {
  const parts = (s.path ?? '').split('/').filter(Boolean),
    uri = trim(s.locator?.uri ?? ''),
    n = uri ? uri.split('/').length : 0;
  return parts.slice(0, Math.max(0, parts.length - n - 1)).join('/');
}
export const homeOf = (s: Placed): string => (isPackPlaced(s) ? packHome(s) : (s.path ?? ''));
export function packPath(s: Placed, root: string): string | null {
  const home = under(packHome(s), root);
  return home == null ? null : joinDir(home, packFile(s));
}
export function hibDir(s: Placed, h: HibAt): string {
  const uri = trim(s.locator?.uri ?? '');
  if (h.at === 'pack') return uri;
  if (isPackPlaced(s)) {
    const p = packPath(s, h.root);
    return p == null ? uri : joinDir(p, uri);
  }
  const p = s.path ?? '';
  return under(p, h.root) ?? p;
}
