import type { BookId, ThumbRecord } from '../../types/model.ts';
import type { KeyPrefix, StoreName, StoreWriteMethod } from '../../types/events.ts';
import type { LibraryPlan, LibraryVersion, StoredBook, ImageIdentity } from '../../types/storage.ts';
import { isKeepsake } from '../../core/thumbkeys.ts';
import { isLoose } from '../../core/sources.ts';
import { isNewerSchema } from '../../core/normalize.ts';
import { noHandles, strip } from '../../core/backupfields.ts';
import { isUserKey, LibraryError } from '../../core/library.ts';
import { request } from './idbTransaction.ts';

export interface Control extends LibraryVersion {
  sessionEpoch: number;
  loose?: BookId;
  operation?: { token: string; sealed: boolean };
  reason?: string;
  finished?: { token: string; reason: string };
}

export function version({
  instanceId,
  epoch,
  sessionEpoch,
  revision,
  backupRevision,
  userRevision,
}: Control): LibraryVersion {
  return { instanceId, epoch, sessionEpoch, revision, backupRevision, userRevision };
}

export type Write = [StoreName, StoreWriteMethod, string | KeyPrefix | null | undefined];
export const tables = ['books', 'thumbs', 'images', 'userData'];
const projection = (book?: StoredBook) => book && JSON.stringify(strip(book), noHandles);

export async function userValues(tx: IDBTransaction, keys?: readonly string[]): Promise<Map<string, string>> {
  const os = tx.objectStore('userData');
  if (!keys) {
    const [all, values] = await Promise.all([request(os.getAllKeys()), request(os.getAll())]);
    return new Map(all.map((k, i) => [String(k), values[i]]));
  }
  const out = new Map<string, string>();
  await Promise.all(
    keys.map(async (key) => {
      if (!isUserKey(key)) throw new TypeError(key);
      const value: unknown = await request(os.get(key));
      if (typeof value === 'string') out.set(key, value);
    }),
  );
  return out;
}

export class Changes {
  readonly writes: Write[] = [];
  readonly users = new Map<string, string | null>();
  backup = false;
  private tx: IDBTransaction;
  private state: Control;
  constructor(tx: IDBTransaction, state: Control) {
    this.tx = tx;
    this.state = state;
  }

  async books(
    ids: readonly BookId[],
    edit: (id: BookId, stored?: StoredBook) => StoredBook | undefined | null,
    mode?: 'progress',
  ) {
    const os = this.tx.objectStore('books');
    await Promise.all(
      ids.map(async (id) => {
        const stored: StoredBook | undefined = await request(os.get(id));
        const newer = isNewerSchema(stored),
          before = this.backup || mode === 'progress' ? undefined : projection(stored);
        const out = edit(id, stored);
        if (out === undefined) return;
        if (newer || isNewerSchema(out)) throw new LibraryError('conflict');
        if (out === null) {
          if (!stored) return;
          if (this.state.loose === id) delete this.state.loose;
          os.delete(id);
          this.backup = true;
          this.writes.push(['books', 'delete', id]);
          return;
        }
        if (out.id !== id || !id) throw new TypeError('book id');
        if (isLoose(out)) {
          if (this.state.loose && this.state.loose !== id) throw new LibraryError('conflict');
          this.state.loose = id;
        } else if (this.state.loose === id) delete this.state.loose;
        os.put(out);
        this.backup ||= mode === 'progress' || before !== projection(out);
        this.writes.push(['books', 'put', id]);
      }),
    );
  }

  thumb(key: string, value: ThumbRecord) {
    if (!(value.blob instanceof Blob) || !value.blob.size) throw new TypeError('invalid image');
    this.tx.objectStore('thumbs').put(value, key);
    if (isKeepsake(key)) {
      const { w, h, blob } = value;
      this.tx
        .objectStore('images')
        .put(
          { key, w, h, type: blob.type, size: blob.size, contentId: crypto.randomUUID() } satisfies ImageIdentity,
          key,
        );
      this.backup = true;
    }
    this.writes.push(['thumbs', 'put', key]);
  }

  private async removeThumbs(key: string | KeyPrefix | null) {
    const os = this.tx.objectStore('thumbs'),
      images = this.tx.objectStore('images');
    if (key === null) {
      this.backup ||= !!(await request(images.count()));
      images.clear();
      os.clear();
      this.writes.push(['thumbs', 'clear', null]);
      return;
    }
    let range: IDBValidKey | IDBKeyRange;
    if (typeof key === 'string') range = key;
    else {
      const s = key.prefix.replace(/\uffff+$/, '');
      range = s
        ? IDBKeyRange.bound(
            key.prefix,
            s.slice(0, -1) + String.fromCharCode(s.charCodeAt(s.length - 1) + 1),
            false,
            true,
          )
        : IDBKeyRange.lowerBound(key.prefix);
    }
    os.delete(range);
    if (typeof key !== 'string' || isKeepsake(key)) {
      this.backup ||= !!(await request(images.count(range)));
      images.delete(range);
    }
    this.writes.push(['thumbs', 'delete', key]);
  }

  userData(original: Map<string, string>, values: ReadonlyMap<string, string | null>) {
    const os = this.tx.objectStore('userData');
    for (const [key, value] of values) {
      if (!isUserKey(key) || (value !== null && typeof value !== 'string')) throw new TypeError(key);
      if ((original.get(key) ?? null) === value) continue;
      if (value === null) os.delete(key);
      else os.put(value, key);
      this.users.set(key, value);
      this.backup = true;
    }
  }

  async apply(plan: LibraryPlan) {
    if (plan.clearBooks) {
      const os = this.tx.objectStore('books');
      this.backup ||= !!(await request(os.count()));
      os.clear();
      delete this.state.loose;
      this.writes.push(['books', 'clear', null]);
    }
    if (plan.deleteBooks) await this.books(plan.deleteBooks, () => null);
    if (plan.books?.length) {
      const records = new Map(plan.books.map((b) => [b.id, b]));
      if (records.size !== plan.books.length) throw new TypeError('duplicate book');
      await this.books([...records.keys()], (id) => records.get(id));
    }
    if (plan.clearThumbs) await this.removeThumbs(null);
    for (const prefix of plan.deletePrefixes ?? []) await this.removeThumbs({ prefix });
    for (const key of plan.deleteThumbs ?? []) await this.removeThumbs(key);
    for (const { key, value } of plan.thumbs ?? []) this.thumb(key, value);
    if (plan.clearUserData || plan.userData) {
      const original = await userValues(this.tx, plan.clearUserData ? undefined : [...plan.userData!.keys()]);
      const changes = new Map(plan.userData);
      if (plan.clearUserData) for (const key of original.keys()) if (!changes.has(key)) changes.set(key, null);
      this.userData(original, changes);
    }
  }
}
