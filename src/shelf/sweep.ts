import { idle } from '../core/async.ts';
import type { Book } from '../types/model.ts';

export const repointing = new WeakSet<Book>();
const SLICE = 10,
  DELAY = 1000;
export interface Slicer {
  tick(): Promise<void>;
  rest(): void;
}
export const slicer = (): Slicer => {
  let at = performance.now();
  return {
    async tick() {
      if (performance.now() - at < SLICE) return;
      await idle(2000, 50);
      at = performance.now();
    },
    rest() {
      at = performance.now();
    },
  };
};
let chain: Promise<unknown> = Promise.resolve();
export const queue = <T>(fn: () => T | PromiseLike<T>): Promise<T | void> => {
  const next = chain.then(fn).catch(() => {});
  chain = next;
  return next;
};
const jobs = new Map<string, () => unknown>(),
  dirty = new Set<string>();
let timer = 0;
export const onSweep = (name: string, fn: () => unknown): Map<string, () => unknown> => jobs.set(name, fn);
export function wake(...names: string[]): void {
  for (const n of names) dirty.add(n);
  timer ||= setTimeout(() => {
    timer = 0;
    const todo = [...dirty];
    dirty.clear();
    for (const n of todo) jobs.get(n)?.();
  }, DELAY);
}
