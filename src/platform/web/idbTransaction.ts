export const request = <T>(req: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

export function transaction<T>(
  db: IDBDatabase,
  stores: string[],
  mode: IDBTransactionMode,
  run: (tx: IDBTransaction) => Promise<T>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    let value: T, failure: unknown;
    tx.oncomplete = () => resolve(value);
    tx.onabort = () => reject(failure ?? tx.error ?? new DOMException('Transaction aborted', 'AbortError'));
    const abort = (error: unknown) => {
      failure = error;
      try {
        tx.abort();
      } catch {
      }
    };
    try {
      void run(tx).then((result) => {
        value = result;
      }, abort);
    } catch (e) {
      abort(e);
    }
  });
}

export function listen<F>(set: Set<F>, fn: F) {
  set.add(fn);
  return () => {
    set.delete(fn);
  };
}
export function publish<A extends unknown[]>(set: Set<(...args: A) => void>, ...args: A) {
  for (const fn of [...set]) {
    try {
      fn(...args);
    } catch (e) {
      console.warn(e);
    }
  }
}
