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
  'application/pdf': ['.pdf'],
  'application/x-potplayer-bookmark': ['.pbf'],
  'text/plain': ['.txt', '.md', '.srt', '.vtt', '.ass', '.ssa', '.lrc'],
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
const signatures = new WeakMap<FilesAddItem, string>();
function sig(it: FilesAddItem) {
  let value = signatures.get(it);
  if (value === undefined) {
    value = JSON.stringify(
      it.files.map((f) => JSON.stringify([f.webkitRelativePath || f.name, f.size, f.lastModified])).sort(),
    );
    signatures.set(it, value);
  }
  return value;
}
export async function same(a: AddItem, b: AddItem): Promise<boolean> {
  if (a.kind !== b.kind || a.name !== b.name) return false;
  if (a.handle && b.handle) return sameEntry(a.handle, b.handle);
  if (a.files && b.files) {
    if (a.files.some((f) => isPackName(f.name)))
      return a.files.length === b.files.length && a.files.every((f, i) => f === b.files[i]);
    return sig(a) === sig(b);
  }
  return false;
}
const key = (x: AddItem) => x.kind + ':' + x.name;
function buckets(list: readonly AddItem[]) {
  const map = new Map<string, Set<AddItem>>();
  const put = (x: AddItem) => {
    const k = key(x);
    let a = map.get(k);
    if (!a) map.set(k, (a = new Set()));
    a.add(x);
  };
  for (const x of list) put(x);
  async function find(it: AddItem) {
    const entries = map.get(key(it));
    if (!entries) return;
    let n = 0;
    for (const x of entries) {
      if (await same(x, it)) return x;
      if (++n % 64 === 0) await new Promise((ok) => setTimeout(ok, 0));
    }
  }
  return { put, find, remove: (it: AddItem) => map.get(key(it))?.delete(it) };
}
export function selection(list: AddItem[] = []) {
  const index = buckets(list);
  return {
    list,
    remove(it: AddItem) {
      const i = list.indexOf(it);
      if (i >= 0) {
        index.remove(it);
        list.splice(i, 1);
      }
      return i;
    },
    async append(incoming: Iterable<AddItem>) {
      const added: AddItem[] = [],
        dups = new Set<AddItem>();
      for (const it of incoming) {
        const dup = await index.find(it);
        if (dup) dups.add(dup);
        else {
          index.put(it);
          list.push(it);
          added.push(it);
        }
      }
      return { added, dups: [...dups] };
    },
  };
}
export const append = (list: AddItem[], incoming: Iterable<AddItem>) => selection(list).append(incoming);
export async function sameBatch(a: readonly AddItem[], b: readonly AddItem[]) {
  if (a.length !== b.length) return false;
  const index = buckets(a.map((it) => ({ ...it })));
  for (const it of b) {
    const hit = await index.find(it);
    if (!hit) return false;
    index.remove(hit);
  }
  return true;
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
