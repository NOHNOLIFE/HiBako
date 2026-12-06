import type { DirRef, FileRef, PageKind } from '../types/model.ts';
import type { FileHost } from '../types/platform.ts';
import { sameEntry } from '../core/handles.ts';
import { kindOf, isPbf } from '../core/model.ts';
import { isPackName } from '../pack/volumes.ts';

export type AddHandle = DirRef | FileRef;
export interface HandleAddItem {
  kind: 'directory' | 'file';
  name: string;
  handle: AddHandle;
  files?: undefined;
}
export interface FilesAddItem {
  kind: 'directory' | 'file';
  name: string;
  files: File[];
  handle?: undefined;
}
export type AddItem = HandleAddItem | FilesAddItem;
export type AddItemType = 'folder' | PageKind | 'file';
export interface DragCounter {
  enter(): number;
  leave(): boolean;
  reset(): number;
}

const VOLUMES = Array.from({ length: 99 }, (_, i) => String(i + 1).padStart(2, '0')).flatMap((n) => [
  '.0' + n,
  '.z' + n,
]);
export const PICK_TYPES: Record<string, string[]> = {
  'image/*': ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif', '.bmp', '.svg'],
  'video/*': ['.mp4', '.m4v', '.webm', '.mkv', '.mov', '.ogv'],
  'audio/*': ['.mp3', '.flac', '.wav', '.ogg', '.oga', '.opus', '.m4a', '.aac', '.weba'],
  'application/x-potplayer-bookmark': ['.pbf'],
  'text/plain': ['.srt', '.vtt', '.ass', '.ssa', '.lrc'],
  'application/zip': ['.zip', '.cbz', ...VOLUMES],
  'application/x-hibako-book': ['.hib'],
};
export const ACCEPT: string = Object.entries(PICK_TYPES)
  .flatMap(([type, exts]) => (type.endsWith('/*') ? [type] : exts))
  .join(',');
export const fromHandle = (h: AddHandle): HandleAddItem => ({ kind: h.kind, name: h.name, handle: h });
export function fromFiles(files: Iterable<File>): FilesAddItem[] {
  const dirs = new Map<string, FilesAddItem>(),
    out: FilesAddItem[] = [];
  for (const f of files) {
    const root = f.webkitRelativePath?.split('/')[0];
    if (!root) {
      out.push({ kind: 'file', name: f.name, files: [f] });
      continue;
    }
    if (!dirs.has(root)) {
      const it: FilesAddItem = { kind: 'directory', name: root, files: [] };
      dirs.set(root, it);
      out.push(it);
    }
    dirs.get(root)!.files.push(f);
  }
  return out;
}
export const typeOf = (it: AddItem): AddItemType =>
  it.kind === 'directory' ? 'folder' : (!isPbf(it.name) && kindOf(it.name)) || 'file';
const sig = (it: FilesAddItem): string =>
  it.files
    .map((f) => (f.webkitRelativePath || f.name) + ':' + f.size + ':' + f.lastModified)
    .sort()
    .join('|');
export async function same(a: AddItem, b: AddItem): Promise<boolean> {
  if (a.kind !== b.kind || a.name !== b.name) return false;
  if (a.handle && b.handle) return sameEntry(a.handle, b.handle);
  if (a.files && b.files) return sig(a) === sig(b);
  return false;
}
export async function append(
  list: AddItem[],
  incoming: Iterable<AddItem>,
): Promise<{ added: AddItem[]; dups: AddItem[] }> {
  const added: AddItem[] = [],
    dups: AddItem[] = [];
  for (const it of incoming) {
    let dup: AddItem | null = null;
    for (const x of list)
      if (await same(x, it)) {
        dup = x;
        break;
      }
    if (dup) {
      if (!dups.includes(dup)) dups.push(dup);
      continue;
    }
    list.push(it);
    added.push(it);
  }
  return { added, dups };
}
export function split(list: readonly AddItem[]): { handles: AddHandle[]; files: File[]; dirs: DirRef[] } {
  const handles: AddHandle[] = [],
    files: File[] = [];
  for (const it of list) {
    if (it.handle) handles.push(it.handle);
    else if (it.files) files.push(...it.files);
  }
  return { handles, files, dirs: handles.filter((h): h is DirRef => h.kind === 'directory') };
}
export const hasFolder = (list: readonly AddItem[]): boolean =>
  list.some((it) => it.kind === 'directory' || isPackName(it.name));
export const hasFiles = (e: DragEvent): boolean => !!e.dataTransfer?.types.includes('Files');
export function dragCounter(): DragCounter {
  let n = 0;
  return {
    enter: () => ++n,
    leave: () => (--n <= 0 ? ((n = 0), true) : false),
    reset: () => (n = 0),
  };
}
export function itemsOfDrop(e: DragEvent, host: Pick<FileHost, 'entriesOf'>): Promise<AddItem[]> {
  const dt = e.dataTransfer;
  if (!dt) return Promise.resolve([]);
  return host
    .entriesOf(dt)
    .then((picked) => ('handles' in picked ? picked.handles.map(fromHandle) : fromFiles(picked.files)));
}
