import type { StorageAdapter } from '../../types/storage.ts';
import type { PlatformHost } from '../../types/platform.ts';
import { createIdbStore } from './idbStore.ts';
import { coordinate } from './operation.ts';
import { createSessionKv } from './localKv.ts';
import { createWebHost } from './webHost.ts';
import { createStatsDb } from './statsDb.ts';

export { createIdbStore } from './idbStore.ts';
export { createLocalKv, createSessionKv } from './localKv.ts';
export { createWebHost } from './webHost.ts';
export { createDataDir } from './datadir.ts';
export { createPackCache } from './packcache.ts';
export { createFsaDriver, createFsaProvider } from './fsaProvider.ts';
export { createStreamHost } from './packstream.ts';

export function createWebStorage(idb = createIdbStore()): StorageAdapter {
  return {
    books: idb.books,
    thumbs: idb.thumbs,
    library: idb.library,
    stats: createStatsDb(),
    ...coordinate(idb),
    session: createSessionKv(),
    freeze: idb.freeze,
    isFrozen: idb.isFrozen,
    onWrite: idb.onWrite,
    onBlocked: idb.onBlocked,
    onVersionChange: idb.onVersionChange,
  };
}

export interface WebPlatform {
  readonly storage: StorageAdapter;
  readonly host: PlatformHost;
}
export function createWebPlatform(): WebPlatform {
  const idb = createIdbStore();
  return { storage: createWebStorage(idb), host: createWebHost(idb.meta) };
}
