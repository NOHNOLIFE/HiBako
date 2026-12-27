import type { Book, DirRef, FileRef, Source } from '../types/model.ts';
import type { FsDriver, PackIssue } from '../types/provider.ts';
import { timed } from '../core/handles.ts';
import { packHome } from '../core/hibpath.ts';
import { fileOf } from '../core/model.ts';
import { allPages, isWhole, keyOf, down } from '../core/sources.ts';
import { bindingKey, identify, nextBinding } from './binding.ts';
import { joinParts, packFingerprint, packName, packSize, samePack } from './fingerprint.ts';
import { isPackName, packTitle, verifiedPlans, volumeIssue } from './volumes.ts';
import { openZip } from './zip.ts';
import { packVersion } from './sessions.ts';
import { joinPath } from './tree.ts';

export interface CandidatePack {
  fp: string;
  refs: FileRef[];
  parent: DirRef;
  path: string;
  version: string;
  times: Map<string, number>;
  encrypted: boolean;
}
interface Link {
  book: Book;
  source: Source;
}
export const packLinks = (books: Iterable<Book>): Link[] =>
  [...books].flatMap((book) =>
    book.sources
      .filter((s) => s.locator?.provider === 'pack' && !!s.locator.fingerprint)
      .map((source) => ({ book, source })),
  );

export async function findPacks(
  dir: DirRef,
  lost: readonly Link[],
  io: FsDriver,
  problem: (x: PackIssue) => void,
): Promise<CandidatePack[]> {
  const fps = lost.map((x) => x.source.locator!.fingerprint!),
    sizes = new Set(fps.map(packSize)),
    names = new Set(fps.map((x) => packName(x)?.toLowerCase())),
    found: CandidatePack[] = [];
  const get = (r: FileRef) => io.getFile(r);
  async function walk(parent: DirRef, path: string): Promise<void> {
    const files: FileRef[] = [],
      kids: DirRef[] = [];
    try {
      const it = io.values(parent);
      for (;;) {
        const r = await timed(parent, () => it.next());
        if (r.done) break;
        const h = r.value;
        if (h.kind === 'directory') kids.push(h);
        else if (isPackName(h.name)) files.push(h);
      }
    } catch {
      return;
    }
    for (const plan of await verifiedPlans(files, get)) {
      const refs = plan.parts,
        named = names.has(plan.name.toLowerCase()),
        issue = volumeIssue(plan);
      if (issue) {
        if (named) problem(issue);
        continue;
      }
      let relevant = named;
      try {
        const parts: File[] = [];
        for (const r of refs) parts.push(await timed(r, () => get(r)));
        const size = parts.reduce((n, f) => n + f.size, 0);
        const fp = sizes.has(size) ? await packFingerprint(plan.name, joinParts(parts)) : null;
        const hit = fp && fps.some((x) => samePack(fp, x));
        if (!hit && !named) continue;
        relevant = true;
        const reader = await openZip(parts);
        try {
          if (!fp || !hit) continue;
          const modified = parts.reduce((n, f) => Math.max(n, f.lastModified), -Infinity);
          found.push({
            fp,
            refs,
            parent,
            path,
            version: packVersion(parts, reader),
            encrypted: reader.index.encrypted,
            times: new Map(reader.index.entries.map((e) => [e.path, e.lastModified ?? modified])),
          });
        } finally {
          reader.close();
        }
      } catch (e) {
        if (relevant) problem(volumeIssue(plan, e)!);
      }
    }
    for (const kid of kids) await walk(kid, joinPath(path, kid.name));
  }
  await walk(dir, dir.name);
  return found;
}

export function assignments<T, U>(left: readonly T[], right: readonly U[], score: (x: T, y: U) => number): Map<T, U> {
  const out = new Map<T, U>(),
    available = new Set(right);
  for (;;) {
    const choices = new Map<T, U>(),
      claims = new Map<U, { x: T; score: number; tied: boolean }>();
    for (const x of left) {
      if (out.has(x)) continue;
      let best = 0;
      for (const y of available) {
        const n = score(x, y);
        if (n <= 0) continue;
        const claim = claims.get(y);
        if (!claim || n > claim.score) claims.set(y, { x, score: n, tied: false });
        else if (n === claim.score) claim.tied = true;
        if (n > best) {
          best = n;
          choices.set(x, y);
        } else if (n === best) choices.delete(x);
      }
    }
    const before = out.size;
    for (const [y, { x, tied }] of claims)
      if (!tied && choices.get(x) === y) {
        out.set(x, y);
        available.delete(y);
      }
    if (out.size === before) return out;
  }
}

export async function recoverPacks(
  links: Link[],
  dir: DirRef,
  io: FsDriver,
  problem: (x: PackIssue) => void,
  live: (b: Book) => boolean,
): Promise<Set<Book>> {
  const done = new Set<Book>(),
    groups = new Map<string | Source, Link[]>(),
    lost = links.filter((x) => down(x.book, x.source));
  if (!lost.length) return done;
  for (const link of links) {
    const key = bindingKey(link.source.locator) ?? link.source;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = []));
    g.push(link);
  }
  const lostSet = new Set(lost),
    targets = [...groups.values()].filter((g) => g.some((x) => lostSet.has(x))),
    targetSet = new Set(targets),
    old = new Map(links.map(({ source: s }) => [s, { locator: s.locator, file: s.file }])),
    found = await findPacks(dir, lost, io, problem),
    free: CandidatePack[] = [];
  for (const hit of found) {
    let taken = false;
    for (const g of groups.values()) {
      const s = g[0].source;
      if (
        !targetSet.has(g) &&
        s.file?.[0]?.name === hit.refs[0].name &&
        (await identify(s.file, hit.refs, (a, b) => io.isSameEntry(a, b))) !== 'different'
      ) {
        taken = true;
        break;
      }
    }
    if (!taken) free.push(hit);
  }
  const pairs = assignments(targets, free, (g, c) => {
    const l = g[0].source.locator!;
    if (
      !g.every(({ source: s }) => {
        const old = s.locator?.version?.split('#')[1];
        return samePack(s.locator?.fingerprint, c.fp) && (!old || old === c.version.split('#')[1]);
      })
    )
      return 0;
    const named = packName(l.fingerprint!) === packName(c.fp),
      placed = g.some(({ source: s }) => packHome(s) === c.path);
    return 1 + Number(named) + 2 * Number(placed);
  });
  for (const [group, c] of pairs) {
    if (
      !group.every(
        ({ book, source: s }) =>
          live(book) &&
          book.sources.some((x) => x === s) &&
          old.get(s)?.locator === s.locator &&
          old.get(s)?.file === s.file,
      ) ||
      !group.some((x) => down(x.book, x.source))
    )
      continue;
    const binding = nextBinding(group[0].source.locator),
      title = packTitle(packName(c.fp)!);
    for (const { book, source: s } of group) {
      const uri = s.locator!.uri;
      s.locator = { provider: 'pack', uri, ...binding, fingerprint: c.fp, version: c.version };
      s.file = [...c.refs];
      s.parent = c.parent;
      s.path = joinPath(joinPath(c.path, title), uri).replace(/\/$/, '');
      if (isWhole(book, s)) book.path = s.path;
      if (c.encrypted) s.enc = true;
      else delete s.enc;
      delete s.missing;
      delete book.folderTime;
      for (const p of allPages(book)) if (keyOf(p) === s.key) p.lastModified = c.times.get(joinPath(uri, fileOf(p)));
      done.add(book);
    }
  }
  return done;
}
