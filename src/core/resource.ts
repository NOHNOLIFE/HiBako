import type {
  FileStat,
  HeadResource,
  ImageBlobResource,
  ImageOpenOptions,
  MediaResource,
  ResourceInfo,
  TextResource,
} from '../types/provider.ts';

export const stampOf = (file: Pick<File, 'lastModified' | 'size'>): string => file.lastModified + ':' + file.size;

function infoOf(file: File): ResourceInfo {
  return {
    name: file.name,
    stamp: stampOf(file),
    size: file.size,
    lastModified: file.lastModified,
    ...(file.type ? { mime: file.type } : {}),
  };
}
export const statOf = (file: File): FileStat => ({ size: file.size, lastModified: file.lastModified });

export function mediaResource(file: File): MediaResource {
  let url: string | null = null;
  return {
    ...infoOf(file),
    url: () => (url ??= URL.createObjectURL(file)),
    release() {
      if (url === null) return;
      URL.revokeObjectURL(url);
      url = null;
    },
  };
}
export const imageResource = (file: File, _opts?: ImageOpenOptions): ImageBlobResource => ({
  ...infoOf(file),
  kind: 'blob',
  blob: file,
});
export const headResource = (file: File, n: number): HeadResource => ({
  ...infoOf(file),
  size: file.size,
  bytes: () => file.slice(0, n).arrayBuffer(),
});
export const textResource = (file: File): TextResource => ({ ...infoOf(file), bytes: () => file.arrayBuffer() });
