import type { FileRef, Source } from '../types/model.ts';
import type { PackReader } from '../types/pack.ts';
import type { PackDeps } from './provider.ts';
import type { VolumePlan } from './volumes.ts';
import type { PackTree } from './tree.ts';
import type { Binding } from './binding.ts';
import { timed } from '../core/handles.ts';
import { aborted, errName, isBrokenPack, notFound, notReadable } from './errors.ts';
import { joinParts, packFingerprint, packIdentity } from './fingerprint.ts';
import { bindingKey, createBindings } from './binding.ts';
import { planVolumes } from './volumes.ts';
import { packTree } from './tree.ts';
import { openZip } from './zip.ts';
import { createSlices } from './slices.ts';

export interface Session {
  binding: Binding;
  key: string;
  fp: string;
  cacheKey: string;
  version: string;
  stamp: string;
  refs: FileRef[];
  modified: number;
  reader: PackReader;
  tree: PackTree;
  slices: ReturnType<typeof createSlices>;
  release: () => void;
  used: number;
  checked: number;
  pins: number;
  pw?: string;
  closed: boolean;
}

const stampOf = (files: readonly File[]): string => files.map((f) => f.size + ':' + f.lastModified).join('/');
export function packVersion(files: readonly File[], reader: PackReader): string {
  return stampOf(files) + '#' + (reader.index.directoryHash ?? '');
}
export function createSessions(deps: PackDeps, limits: { sessions: number; recheck: number }) {
  const sessions = new Map<string, Session>(),
    opening = new Map<string, Promise<Session>>(),
    retired = new Set<Session>(),
    register = createBindings(deps),
    open = deps.open ?? openZip;
  let epoch = 0;
  function shut(s: Session) {
    if (s.closed) return;
    if (sessions.get(s.key) === s) sessions.delete(s.key);
    retired.delete(s);
    s.closed = true;
    s.slices.close(s.cacheKey);
    s.reader.close();
    s.release();
  }
  function evict(keep?: Session) {
    while (sessions.size > limits.sessions) {
      let old: Session | undefined;
      for (const s of sessions.values()) if (s !== keep && !s.pins && (!old || old.used > s.used)) old = s;
      if (!old) return;
      shut(old);
    }
  }
  function unpin(s: Session) {
    if (!--s.pins && retired.has(s)) shut(s);
    evict();
  }
  const touch = (s: Session) => {
    s.used = performance.now();
    return s;
  };
  const filesOf = async (refs: FileRef[]) => {
    const files: File[] = [];
    for (const r of refs) files.push(await timed(r, () => deps.getFile(r)));
    return files;
  };
  function dedupe(key: string, fn: () => Promise<Session>) {
    const have = opening.get(key);
    if (have) return have;
    const p = fn().finally(() => {
      if (opening.get(key) === p) opening.delete(key);
    });
    opening.set(key, p);
    return p;
  }
  async function load(
    plan: VolumePlan<FileRef>,
    files: File[],
    fp: string,
    binding: Binding,
    at: number,
    reader: PackReader,
    signal?: AbortSignal,
  ) {
    const refs = plan.parts,
      key = binding.group + ':' + binding.generation,
      version = packVersion(files, reader),
      cacheKey = packIdentity(fp) + ':' + version,
      cache = await deps.cache().catch(() => null);
    if (epoch !== at || signal?.aborted) {
      reader.close();
      throw aborted();
    }
    if (plan.kind === 'span' && reader.index.volumes === 1) {
      reader.close();
      throw notReadable('standalone ZIP is not the last volume');
    }
    const old = sessions.get(key);
    if (old?.cacheKey === cacheKey) {
      reader.close();
      old.checked = performance.now();
      return touch(old);
    }
    if (old) {
      if (old.pins) retired.add(old);
      else shut(old);
      if (!old.pins && ![...sessions.values(), ...retired].some((x) => x.cacheKey === old.cacheKey))
        void cache?.drop(old.cacheKey).catch(() => {});
    }
    const s: Session = {
      binding,
      key,
      fp,
      cacheKey,
      version,
      refs,
      reader,
      stamp: stampOf(files),
      modified: files.reduce((n, f) => Math.max(n, f.lastModified), -Infinity),
      tree: packTree(reader.index, plan.title, key),
      slices: createSlices(),
      release: cache?.hold(cacheKey) ?? (() => {}),
      used: performance.now(),
      checked: performance.now(),
      pins: 0,
      closed: false,
    };
    sessions.set(key, s);
    evict(s);
    return s;
  }
  async function scan(plan: VolumePlan<FileRef>, allowMove: boolean, signal?: AbortSignal) {
    const at = epoch,
      files = await filesOf(plan.parts),
      fp = await packFingerprint(plan.name, joinParts(files)),
      reader = await open(files);
    let handed = false;
    try {
      signal?.throwIfAborted();
      const binding = await register(plan.parts, fp, allowMove, reader.index.directoryHash, signal);
      signal?.throwIfAborted();
      if (epoch !== at) throw aborted();
      const key = binding.group + ':' + binding.generation;
      return dedupe(key, () => {
        handed = true;
        return load(plan, files, fp, binding, at, reader, signal);
      });
    } finally {
      if (!handed) reader.close();
    }
  }
  async function sessionOf(src: Source, report = true, force = false) {
    const refs = src.file,
      l = src.locator,
      key = bindingKey(l),
      at = epoch;
    if (!refs?.length || !key || !l) throw notFound('not a bound pack');
    const valid = () => epoch === at && bindingKey(src.locator) === key && src.file === refs;
    const s = sessions.get(key);
    if (s && l.version !== s.version) force = true;
    let next: Session;
    try {
      next =
        !force && s && performance.now() - s.checked < limits.recheck
          ? touch(s)
          : await dedupe(key, async () => {
              const [plan, ...rest] = planVolumes(refs);
              if (
                !plan ||
                rest.length ||
                plan.ambiguous ||
                plan.missing.length ||
                plan.parts.length !== refs.length ||
                plan.parts.some((r, i) => refs[i] !== r)
              )
                throw notFound('invalid volumes');
              const files = await filesOf(refs);
              if (s && !s.closed && !force && stampOf(files) === s.stamp) {
                s.checked = performance.now();
                return touch(s);
              }
              const fp = await packFingerprint(plan.name, joinParts(files));
              return load(plan, files, fp, { group: l.group!, generation: l.generation! }, at, await open(files));
            });
    } catch (e) {
      if (!valid()) throw aborted();
      if (report && s && !s.closed && errName(e) === 'TimeoutError') return touch(s);
      if (isBrokenPack(e)) {
        if (s && !s.pins) shut(s);
        if (report) deps.broken?.(src);
      }
      throw e;
    }
    if (!valid() || next.closed || (src.locator !== l && src.locator?.version !== next.version)) throw aborted();
    if (src.locator?.fingerprint !== next.fp || src.locator.version !== next.version)
      deps.changed?.(src, next.fp, next.version, next.reader.index.encrypted);
    return next;
  }
  return {
    scan,
    sessionOf,
    unpin,
    forTree(tree: PackTree) {
      const s = sessions.get(tree.session);
      return s?.tree === tree ? s : undefined;
    },
    close() {
      epoch++;
      opening.clear();
      for (const s of [...sessions.values(), ...retired]) shut(s);
    },
  };
}
