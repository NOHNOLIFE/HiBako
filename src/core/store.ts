import type { StorageAdapter } from '../types/storage.ts';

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
