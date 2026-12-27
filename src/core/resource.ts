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

export function mediaLease(source: MediaResource): MediaResource {
  let closed = false;
  return {
    ...source,
    url() {
      if (closed) throw new DOMException('Media released', 'InvalidStateError');
      return source.url();
    },
    release() {
      if (closed) return;
      closed = true;
      source.release();
    },
  };
}
export function mediaResource(file: File): MediaResource {
  return blobMedia(infoOf(file), file);
}
export function blobMedia(info: ResourceInfo, blob: Blob): MediaResource {
  let url: string | null = null;
  return mediaLease({
    ...info,
    url: () => (url ??= URL.createObjectURL(blob)),
    release() {
      if (url !== null) URL.revokeObjectURL(url);
    },
  });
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
