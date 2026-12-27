import type { LooseBook, LoosePage } from '../types/model.ts';
import { fileOf } from './model.ts';

export type AlbumPage = LoosePage & { looseId?: string; looseAliases?: string[] };

function origins(p: AlbumPage, album?: string) {
  if (p.looseAliases !== undefined && !Array.isArray(p.looseAliases)) throw new RangeError('invalid origin aliases');
  const id = p.looseId ?? (album && JSON.stringify([album, p.name, fileOf(p), p.path, p.size, p.lastModified]));
  const ids = [...(id !== undefined ? [id] : []), ...(Array.isArray(p.looseAliases) ? p.looseAliases : [])];
  if (ids.some((x) => typeof x !== 'string' || !x) || ids.length !== new Set(ids).size)
    throw new RangeError('ambiguous source identity');
  return ids;
}

export function looseNames(names: Set<string>) {
  const next = new Map<string, number>();
  return (page: LoosePage) => {
    const base = (page.path ? page.path + '/' : '') + fileOf(page);
    let name = base;
    if (names.has(base)) {
      let n = next.get(base) ?? 2;
      do {
        name = base + ' (' + n + ')';
        n++;
      } while (names.has(name));
      next.set(base, n);
    }
    names.add(name);
    return name;
  };
}

export function sameLooseMeta(
  a: Pick<LoosePage, 'size' | 'lastModified'>,
  b: Pick<LoosePage, 'size' | 'lastModified'>,
) {
  return (
    Number.isFinite(a.lastModified) &&
    a.lastModified === b.lastModified &&
    (a.size == null || b.size == null || a.size === b.size)
  );
}

function fingerprint(p: LoosePage): string | undefined {
  if (!Number.isSafeInteger(p.size) || !(p.size! > 0) || !Number.isFinite(p.lastModified) || !(p.lastModified! > 0))
    return;
  return JSON.stringify([fileOf(p), p.path ?? '', p.size, p.lastModified]);
}

export function planLooseMerge(local: LooseBook | undefined, incoming: LooseBook) {
  const names = new Set<string>(),
    allocate = looseNames(names),
    identities = new Map<string, number>(),
    meta = new Map<string, number | null>(),
    pages: AlbumPage[] = [],
    mapping = new Map<string, string>(),
    used = new Set<number>();
  for (const p of local?.pages ?? []) {
    if (!p.name || names.has(p.name)) throw new RangeError('ambiguous local album');
    names.add(p.name);
    for (const id of origins(p)) {
      if (identities.has(id)) throw new RangeError('ambiguous local origin');
      identities.set(id, pages.length);
    }
    const key = fingerprint(p);
    if (key) meta.set(key, meta.has(key) ? null : pages.length);
    pages.push(p);
  }
  const ids = new Set<string>(),
    reserved = new Set<number>(),
    candidates = new Set<string>();
  const matches = incoming.pages.map((p) => {
    const source = origins(p, incoming.id),
      key = fingerprint(p);
    if (key) {
      if (candidates.has(key)) meta.delete(key);
      candidates.add(key);
    }
    let hit: number | undefined;
    for (const id of source) {
      if (ids.has(id)) throw new RangeError('duplicate source identity');
      ids.add(id);
      const index = identities.get(id);
      if (index === undefined) continue;
      if (hit !== undefined && hit !== index) throw new RangeError('ambiguous origin');
      reserved.add(index);
      hit = index;
    }
    return { p, source, hit, key };
  });
  let aliases = false;
  for (const { p, source, hit, key } of matches) {
    const file = fileOf(p);
    if (!p.name || mapping.has(p.name) || typeof file !== 'string' || !file)
      throw new RangeError('ambiguous source page');
    const byId = hit !== undefined && pages[hit],
      byMeta = key ? meta.get(key) : null;
    if (
      byId &&
      (fileOf(byId) !== file ||
        (byId.path ?? '') !== (p.path ?? '') ||
        (Number.isFinite(p.size) && Number.isFinite(byId.size) && byId.size !== p.size) ||
        (Number.isFinite(p.lastModified) && Number.isFinite(byId.lastModified) && byId.lastModified !== p.lastModified))
    )
      throw new RangeError('inconsistent source identity');
    const index = hit ?? (byMeta != null && !reserved.has(byMeta) ? byMeta : null);
    if (index != null && !used.has(index)) {
      const same = pages[index],
        more = source.filter((id) => !identities.has(id));
      if (more.length) {
        const [looseId, ...looseAliases] = [...origins(same), ...more];
        pages[index] = { ...same, looseId, ...(looseAliases.length && { looseAliases }) };
        aliases = true;
      }
      mapping.set(p.name, same.name);
      used.add(index);
      continue;
    }
    if (hit !== undefined) throw new RangeError('ambiguous page mapping');
    const name = names.has(p.name) ? allocate(p) : p.name;
    names.add(name);
    pages.push({ ...p, name, looseId: source[0], ...(name !== file && { file }) });
    mapping.set(p.name, name);
  }
  return { pages, mapping, aliases };
}
