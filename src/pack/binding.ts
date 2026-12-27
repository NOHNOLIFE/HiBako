import type { FileRef, Source, SourceLocator } from '../types/model.ts';
import { errName, isStuck, timed } from '../core/handles.ts';
import { samePack } from './fingerprint.ts';

export type CompareFiles = (a: FileRef, b: FileRef) => Promise<boolean>;
export type Identity = 'same' | 'different' | 'unknown';
export async function identify(
  a: readonly FileRef[],
  b: readonly FileRef[],
  compare?: CompareFiles,
): Promise<Identity> {
  if (!a.length || !b.length) return 'unknown';
  if (a.length !== b.length || a.some((r, i) => r.name !== b[i].name || r.kind !== b[i].kind)) return 'different';
  let unknown = false;
  for (const [i, r] of a.entries()) {
    const other = b[i];
    if (r === other) continue;
    if (!compare || isStuck(r) || isStuck(other)) {
      unknown = true;
      continue;
    }
    try {
      if (!(await timed(r, () => compare(r, other)))) return 'different';
    } catch {
      unknown = true;
    }
  }
  return unknown ? 'unknown' : 'same';
}
async function availability(
  refs: readonly FileRef[],
  getFile: (r: FileRef) => Promise<File>,
): Promise<'present' | 'absent' | 'unknown'> {
  let found = 0;
  for (const r of refs) {
    try {
      await timed(r, () => getFile(r));
      found++;
    } catch (e) {
      if (errName(e) !== 'NotFoundError') return 'unknown';
    }
  }
  return found === refs.length ? 'present' : found ? 'unknown' : 'absent';
}

export type Binding = { group: string; generation: number };
export const bindingKey = (l: SourceLocator | undefined): string | undefined =>
  l?.provider === 'pack' && l.group && l.generation != null ? l.group + ':' + l.generation : undefined;
export const nextBinding = (l?: SourceLocator): Binding => ({
  group: l?.group ?? crypto.randomUUID(),
  generation: Math.max(Date.now(), (l?.generation ?? 0) + 1),
});
interface RecordRef extends Binding {
  refs: FileRef[];
}
interface RegistryDeps {
  compare?: CompareFiles;
  getFile(r: FileRef): Promise<File>;
  sources?(): Iterable<Source>;
}
export function createBindings(deps: RegistryDeps) {
  const recent = new Map<string, RecordRef>();
  let tail = Promise.resolve();
  async function resolve(refs: FileRef[], fp: string, allowMove: boolean, directoryHash?: string): Promise<Binding> {
    if (refs.some((r) => r.temporary)) return nextBinding();
    const linked = new Map<string, Source>();
    for (const s of deps.sources?.() ?? []) {
      const l = s.locator;
      if (!l?.group || !s.file?.length || s.file[0].temporary || !bindingKey(l)) continue;
      if (recent.has(l.group) || s.file[0].name === refs[0].name || samePack(l.fingerprint, fp)) linked.set(l.group, s);
    }
    for (const s of linked.values()) {
      const l = s.locator!,
        parts = s.file!;
      if (parts[0].name !== refs[0].name) continue;
      const result = await identify(parts, refs, deps.compare);
      if (s.locator !== l || s.file !== parts || result === 'unknown') allowMove = false;
      else if (result === 'same') return { group: l.group!, generation: l.generation! };
    }
    for (const rec of recent.values()) {
      if (rec.refs[0].name !== refs[0].name) continue;
      const bound = linked.get(rec.group);
      if (bound && bound.locator!.generation! >= rec.generation) continue;
      if ((await identify(rec.refs, refs, deps.compare)) === 'same')
        return { group: rec.group, generation: rec.generation };
    }
    const copies = [...linked.values()].filter(
      (s) =>
        samePack(s.locator!.fingerprint, fp) &&
        (!directoryHash || !s.locator!.version || s.locator!.version.endsWith('#' + directoryHash)),
    );
    if (!allowMove) return nextBinding();
    let missing: SourceLocator | undefined;
    for (const old of copies) {
      const l = old.locator!,
        prev = recent.get(l.group!),
        parts = old.file!;
      if (prev && prev.generation > l.generation!) return nextBinding();
      const status = await availability(parts, deps.getFile);
      if (status === 'unknown' || old.locator !== l || old.file !== parts) return nextBinding();
      if (status === 'absent') {
        if (missing) return nextBinding();
        missing = l;
      }
    }
    return nextBinding(missing);
  }
  return (
    refs: FileRef[],
    fp: string,
    allowMove: boolean,
    directoryHash?: string,
    signal?: AbortSignal,
  ): Promise<Binding> => {
    const run = tail.then(async () => {
      signal?.throwIfAborted();
      const binding = await resolve(refs, fp, allowMove, directoryHash);
      signal?.throwIfAborted();
      if (refs[0].temporary) return binding;
      recent.delete(binding.group);
      recent.set(binding.group, { ...binding, refs });
      if (recent.size > 64) recent.delete(recent.keys().next().value!);
      return binding;
    });
    tail = run.then(
      () => {},
      () => {},
    );
    return run;
  };
}
