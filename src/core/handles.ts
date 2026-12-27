import type { DirRef, FileRef, Page } from '../types/model.ts';
import type { FsDriver, RefPermission } from '../types/provider.ts';
import { withTimeout } from './async.ts';

type Ref = DirRef | FileRef;
let active: FsDriver | null = null;
export function useFs(driver: FsDriver | null): void {
  active = driver;
}
export function fsOf(io?: FsDriver): FsDriver {
  const d = io ?? active;
  if (!d)
    throw new Error('FsDriver not installed: call useFs() at startup (platform/web/fsaProvider.ts createFsaDriver)');
  return d;
}
export const errName = (e: unknown): string | undefined => (e as { name?: string } | null | undefined)?.name;

export const limits = { first: 20000, next: 3000, retry: 60000, probe: 3000 };
type Issue = 'prompt' | 'denied' | 'dead';
const stuck = new WeakMap<object, number>(),
  access = new WeakMap<object, { issue?: Issue; gone?: boolean }>();
let stalled = false;
export const isDead = (h: object | null | undefined): boolean => !!h && access.get(h)?.issue === 'dead';
export function unavailable(h: object | undefined): boolean {
  const state = h && access.get(h);
  return !!(state?.issue || state?.gone);
}
export function needsAccess(h: Ref): boolean {
  const issue = access.get(h)?.issue;
  return issue === 'prompt' || issue === 'denied';
}
export function watchAccess(h: Ref) {
  const before = access.get(h);
  return (issue?: Issue | 'gone') => {
    if (access.get(h) !== before || unavailable(h)) return false;
    if (issue) access.set(h, issue === 'gone' ? { gone: true } : { issue });
    return true;
  };
}
export const isStuck = (h: object | null | undefined): boolean =>
  !!h && (isDead(h) || performance.now() - (stuck.get(h) ?? -Infinity) < limits.retry);
export function timed<T>(h: object, fn: () => PromiseLike<T>): Promise<T> {
  if (isStuck(h)) return Promise.reject(new DOMException('', 'TimeoutError'));
  return withTimeout(fn(), stalled ? limits.next : limits.first).catch((e: unknown) => {
    if (errName(e) === 'TimeoutError') {
      stuck.set(h, performance.now());
      stalled = true;
    }
    throw e;
  });
}
export async function probe(
  hs: Iterable<DirRef | null | undefined>,
  files: readonly FileRef[] = [],
  io?: FsDriver,
  changed?: () => void,
): Promise<Set<Ref>> {
  const pending = new Set([...hs, ...files].filter((h): h is Ref => !!h && !isDead(h)));
  const refs = pending.values();
  async function next() {
    for (const h of refs) {
      const state = { ...access.get(h) };
      access.set(h, state);
      let issue: Issue | undefined;
      try {
        const result = await withTimeout(fsOf(io).queryPermission(h), limits.probe);
        if (result !== 'granted') issue = result;
      } catch (e) {
        const name = errName(e);
        if (name === 'TimeoutError') issue = 'dead';
        else if (name === 'NotAllowedError' || name === 'SecurityError') issue = 'denied';
        else continue;
      }
      if (access.get(h) === state) {
        pending.delete(h);
        if (state.issue !== issue) {
          if (issue === 'dead') stalled = true;
          access.set(h, { ...state, issue });
          changed?.();
        }
      }
      if (issue === 'dead') return;
    }
  }
  await Promise.all(Array.from({ length: Math.min(32, pending.size) }, next));
  return pending;
}
export async function retryMissing(pages: readonly Page[], io?: FsDriver): Promise<boolean> {
  let changed = false;
  for (const { handle: h } of pages) {
    if (!h) continue;
    const before = access.get(h);
    if (!before?.gone || before.issue) continue;
    const file = await timed(h, () => fsOf(io).getFile(h)).catch(() => null);
    if (!file || access.get(h) !== before) continue;
    access.set(h, {});
    changed = true;
  }
  return changed;
}
export const queryAccess = (ref: Ref, io?: FsDriver): Promise<RefPermission | null> =>
  timed(ref, () => fsOf(io).queryPermission(ref)).catch(() => null);
export const requestAccess = (ref: Ref, io?: FsDriver): Promise<RefPermission> =>
  fsOf(io)
    .requestPermission(ref)
    .catch((): RefPermission => 'denied');
export const fileIn = async (dir: DirRef, name: string, io?: FsDriver): Promise<File> => {
  const d = fsOf(io);
  return d.getFile(await d.child(dir, name));
};
export async function fileNames(dir: DirRef, io?: FsDriver): Promise<string[]> {
  const names: string[] = [];
  for await (const h of fsOf(io).values(dir)) if (h.kind === 'file') names.push(h.name);
  return names;
}
export const pathWithin = (dir: DirRef, ref: Ref, io?: FsDriver): Promise<string[] | null> =>
  timed(dir, () => fsOf(io).resolve(dir, ref)).catch(() => null);
export const sameEntry = async (a: Ref, b: Ref, io?: FsDriver): Promise<boolean> =>
  a === b || (await timed(a, () => fsOf(io).isSameEntry(a, b)).catch(() => false));
