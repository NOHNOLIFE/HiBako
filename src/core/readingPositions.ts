import type { BookId, ReadingAnchor } from '../types/model.ts';
import type { ReadingPosKey } from '../types/prefs.ts';
import { get, mutateUserData, prefix } from './prefs.ts';

const POS = 'pos:';
export const readingPosKey = (id: BookId): ReadingPosKey => `${POS}${id}`;
export const storedReadingPosKey = (id: BookId) => prefix + readingPosKey(id);
export const parseReadingPosKey = (key: string): BookId | null =>
  key.startsWith(POS) ? key.slice(POS.length) || null : null;
export const parseStoredReadingPosKey = (key: string): BookId | null =>
  key.startsWith(prefix) ? parseReadingPosKey(key.slice(prefix.length)) : null;

export function readingAnchor(value: unknown): ReadingAnchor | null {
  if (!value || typeof value !== 'object' || !('name' in value) || !('f' in value)) return null;
  const { name, f } = value,
    end = 'end' in value ? value.end : 0;
  return typeof name === 'string' && name && typeof f === 'number' && Number.isFinite(f) && f >= 0 && f <= 1
    ? {
        name,
        f,
        ...('x' in value && typeof value.x === 'number' && value.x >= 0 && value.x <= 1 ? { x: value.x } : {}),
        ...(typeof end === 'number' && Number.isSafeInteger(end) && end > 0 && { end }),
      }
    : null;
}
export const readingPositions = {
  get: (id: BookId) => readingAnchor(get(readingPosKey(id))),
  put(id: BookId, anchor: ReadingAnchor | null) {
    const value = readingAnchor(anchor);
    if (!id || (anchor !== null && !value)) throw new TypeError('reading position');
    return mutateUserData(readingPosKey(id), () => value);
  },
  remove: (id: BookId) => mutateUserData(readingPosKey(id), () => undefined),
};
