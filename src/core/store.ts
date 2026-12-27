import type { Drainer, StorageAdapter } from '../types/storage.ts';

let current: StorageAdapter | null = null;
export function initStorage(adapter: StorageAdapter): void {
  current = adapter;
}
export function storage(): StorageAdapter {
  if (!current) throw new Error('storage is not initialised: call initStorage() when assembling the app');
  return current;
}
export const freeze = (): void => storage().freeze();
export const isFrozen = (): boolean => current?.isFrozen() ?? false;

export const registerDrainer = (fn: Drainer) => storage().library.registerDrainer(fn);
export const drainPendingEdits = (): Promise<void> => storage().library.drain();
