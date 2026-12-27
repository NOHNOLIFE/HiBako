import type { StatsMap, StatsStore } from '../../types/storage.ts';
import { request, transaction } from './idbTransaction.ts';

const STORE = 'stats';
export function createStatsDb(name = 'hibako-stats'): StatsStore {
  let db: Promise<IDBDatabase> | undefined;
  const open = () =>
    (db ??= new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(name, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => {
        req.result.onversionchange = () => {
          req.result.close();
          db = undefined;
        };
        resolve(req.result);
      };
      req.onerror = () => {
        db = undefined;
        reject(req.error);
      };
    }));
  async function run<T>(mode: IDBTransactionMode, fn: (os: IDBObjectStore) => Promise<T>) {
    return transaction(await open(), [STORE], mode, (tx) => fn(tx.objectStore(STORE)));
  }
  async function read(os: IDBObjectStore): Promise<StatsMap> {
    const [keys, values] = await Promise.all([request(os.getAllKeys()), request(os.getAll())]);
    return new Map(keys.map((k, i) => [String(k), values[i]]));
  }
  return {
    keys: () => run('readonly', async (os) => (await request(os.getAllKeys())).map(String)),
    all: () => run('readonly', read),
    put: (key, value) =>
      run('readwrite', async (os) => {
        os.put(value, key);
        os.transaction.commit();
      }),
    edit: (fn) =>
      run('readwrite', async (os) => {
        const old = await read(os),
          next = new Map(old);
        fn(next);
        for (const key of old.keys()) if (!next.has(key)) os.delete(key);
        for (const [key, value] of next) if (value !== old.get(key)) os.put(value, key);
      }),
  };
}
