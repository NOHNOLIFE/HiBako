import type { BackupImageEntry } from '../types/model.ts';
import type { LibraryRepository, ImageIdentity } from '../types/storage.ts';
import type { BackupLocationSession } from '../types/platform.ts';
import { imageName, imageSum } from './backup.ts';
import { imageBlob } from './backupEncode.ts';
import { isKeepsake } from './thumbkeys.ts';

export const INDEX = 'index.json';
type Images = BackupLocationSession['images'];
interface Cached {
  contentId: string;
  sum: string;
  type: string;
  size: number;
  modified: number;
}
type Index = Record<string, Cached>;
async function load(dir: NonNullable<Images>): Promise<Index> {
  try {
    const file = await dir.read(INDEX);
    if (file) {
      const { entries, checksum } = JSON.parse(await file.text());
      if (
        entries &&
        typeof entries === 'object' &&
        !Array.isArray(entries) &&
        (await imageSum(new Blob([JSON.stringify(entries)]))) === checksum
      )
        return entries;
    }
  } catch {
  }
  return {};
}

export async function syncImages(
  dir: Images,
  rows: readonly ImageIdentity[],
  read: LibraryRepository['readImage'],
  yieldTask: () => Promise<void>,
) {
  const refs: BackupImageEntry[] = [];
  if (!dir) {
    if (rows.length) throw new Error('Missing images folder');
    return { refs };
  }
  const cache = await load(dir),
    entries: Index = {},
    verified = new Map<string, number>();
  for (let i = 0; i < rows.length; i += 16) {
    const batch = await Promise.all(
      rows.slice(i, i + 16).map(async (row) => {
        const { key, contentId, size } = row,
          type = row.type || 'image/webp',
          old = cache[key];
        if (!contentId || !isKeepsake(key) || size <= 0) throw new Error('Invalid image identity');
        const hit =
          old?.contentId === contentId && old.type === type && old.size === size && /^[0-9a-f]{32}$/.test(old.sum);
        const blob = hit ? null : await imageBlob(read, row);
        const sum = blob ? await imageSum(blob) : old.sum;
        return { row, old, type, blob, sum };
      }),
    );
    const targets = new Set(batch.map(({ sum, type }) => imageName(sum, type)).filter((name) => !verified.has(name)));
    const files = new Map(await Promise.all([...targets].map(async (name) => [name, await dir.read(name)] as const)));
    for (const { row, old, type, blob, sum } of batch) {
      const { key, w, h, contentId, size } = row,
        name = imageName(sum, type);
      let modified = verified.get(name);
      if (modified === undefined) {
        let file = files.get(name);
        if (!file?.size) {
          const source = blob ?? (await imageBlob(read, row));
          if (!blob && (await imageSum(source)) !== sum) throw new Error('Invalid cached digest');
          await dir.write(name, source);
          file = await dir.read(name);
        } else if (old?.sum !== sum || old.type !== type || old.modified !== file.lastModified) {
          if ((await imageSum(file)) !== sum) throw new Error('Image digest mismatch');
        }
        if (file?.size !== size) throw new Error('Incomplete image');
        modified = file.lastModified;
        verified.set(name, modified);
      }
      entries[key] = { contentId, sum, type, size, modified };
      refs.push({ key, w, h, type, sum });
    }
    if (i + 16 < rows.length) await yieldTask();
  }
  return {
    refs,
    async save() {
      if (!rows.length && !Object.keys(cache).length) return;
      const json = JSON.stringify(entries);
      if (json === JSON.stringify(cache)) return;
      const checksum = await imageSum(new Blob([json]));
      await dir.write(
        INDEX,
        new Blob(['{"entries":', json, ',"checksum":"', checksum, '"}'], { type: 'application/json' }),
      );
    },
  };
}

export function checkedImages(dir: Pick<NonNullable<Images>, 'read'> | null) {
  const issues = { missing: 0, unreadable: 0, corrupt: 0 };
  return {
    issues,
    get omitted() {
      return issues.missing + issues.unreadable + issues.corrupt;
    },
    async read(name: string) {
      try {
        const file = await dir?.read(name);
        if (!file) issues.missing++;
        else if (!file.size || (await imageSum(file)) !== name.slice(0, 32)) issues.corrupt++;
        else return file;
      } catch {
        issues.unreadable++;
      }
      return null;
    },
  };
}
