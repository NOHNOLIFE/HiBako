import type { DirRef, FileRef } from '../types/model.ts';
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
const stuck = new WeakMap<object, number>(),
  dead = new WeakSet<object>();
let stalled = false;
export const isDead = (h: object | null | undefined): boolean => !!h && dead.has(h);
export const isStuck = (h: object | null | undefined): boolean =>
  !!h && (dead.has(h) || performance.now() - (stuck.get(h) ?? -Infinity) < limits.retry);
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
): Promise<void> {
  const ask = (list: Iterable<Ref | null | undefined>): Promise<unknown> =>
    Promise.all(
      [...new Set(list)]
        .filter((h): h is Ref => !!h && !dead.has(h))
        .map((h) =>
          withTimeout(fsOf(io).queryPermission(h), limits.probe).catch((e: unknown) => {
            if (errName(e) !== 'TimeoutError') return;
            dead.add(h);
            stalled = true;
          }),
        ),
    );
  const step = Math.max(1, Math.floor(files.length / 8)),
    sample = files.filter((_, i) => i % step === 0).slice(0, 8);
  await ask([...hs, ...sample]);
  if (sample.length && sample.every(isDead)) await ask(files);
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
export const sameEntry = async (a: Ref, b: Ref, io?: FsDriver): Promise<boolean> =>
  a === b || (await timed(a, () => fsOf(io).isSameEntry(a, b)).catch(() => false));
