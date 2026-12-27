import type { VirtualBook } from '../types/model.ts';
import { isNewerSchema } from './normalize.ts';
import { virtualRecord } from './sequence.ts';
import type { RawBook } from './normalize.ts';
import { isUserKey } from './library.ts';
import { REFERENCE_LOG } from './referenceLog.ts';
export const isBackupKey = (key: string) => key !== REFERENCE_LOG && isUserKey(key);
export function strip(book: object): RawBook {
  const raw = book as RawBook,
    { roots, _record, ...out } = raw;
  if (Array.isArray(raw.sources)) out.sources = raw.sources.map(({ dir, file, parent, missing, ...s }: RawBook) => s);
  if (out.virtual === true && (out.parked || out.order) && !isNewerSchema(out))
    return { ...virtualRecord(out as unknown as VirtualBook) };
  return out;
}
const isHandle = (v: unknown): boolean => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  const o = v as { kind?: unknown; name?: unknown };
  return (
    proto !== Object.prototype &&
    proto !== null &&
    (o.kind === 'file' || o.kind === 'directory') &&
    typeof o.name === 'string'
  );
};
export const noHandles = (_k: string, v: unknown) => (isHandle(v) || v instanceof Blob ? undefined : v);
