import type { DirRef, FileRef } from '../../types/model.ts';
import type { FsDriver, RefPermission } from '../../types/provider.ts';
import { createSourceProvider } from '../../core/provider.ts';
import type { CoreSourceProvider } from '../../core/provider.ts';

type Handle = DirRef | FileRef;
interface PermissionHandle {
  queryPermission?(desc: { mode: 'read' }): Promise<RefPermission>;
  requestPermission(desc: { mode: 'read' }): Promise<RefPermission>;
  isSameEntry?(other: unknown): Promise<boolean>;
}
interface FsaDir extends DirRef, PermissionHandle {
  resolve?(ref: unknown): Promise<string[] | null>;
  values(): AsyncIterableIterator<DirRef | FileRef>;
  getFileHandle(name: string): Promise<FileRef>;
}
interface FsaFile extends FileRef, PermissionHandle {
  getFile?(): Promise<File>;
}
const dirOf = (ref: DirRef): FsaDir => ref as unknown as FsaDir;
const fileOf = (ref: FileRef): FsaFile => ref as unknown as FsaFile;
const permOf = (ref: Handle): PermissionHandle => ref as unknown as PermissionHandle;

export function createFsaDriver(): FsDriver {
  return {
    values: (dir) => dirOf(dir).values(),
    child: (dir, name) => dirOf(dir).getFileHandle(name),
    getFile: (ref) => {
      const h = fileOf(ref);
      if (!h.getFile) return Promise.reject(new DOMException('', 'NotFoundError'));
      return h.getFile();
    },
    queryPermission: (ref) => {
      const h = permOf(ref);
      return h.queryPermission ? h.queryPermission({ mode: 'read' }) : Promise.resolve('granted');
    },
    requestPermission: (ref) => permOf(ref).requestPermission({ mode: 'read' }),
    isSameEntry: (a, b) => {
      const h = permOf(a);
      return h.isSameEntry ? h.isSameEntry(b) : Promise.resolve(false);
    },
    resolve: (dir, ref) => dirOf(dir).resolve?.(ref) ?? Promise.resolve(null),
    readable: (ref) => typeof (ref as unknown as FsaFile).getFile === 'function',
  };
}

export function createFsaProvider(): CoreSourceProvider {
  return createSourceProvider('fsa', createFsaDriver());
}
