export interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export type ImageTask =
  | { kind: 'copy' }
  | { kind: 'thumb'; size: number; crop?: CropRect | null; whole?: number; quality?: number };
export interface ImageRequest {
  id: number;
  file: Blob;
  task: ImageTask;
}
export interface ConvertedImage {
  ok: true;
  blob: Blob;
  whole?: Blob | null;
  dots?: Uint8Array;
  w: number;
  h: number;
  tw: number;
  th: number;
}
export type ImageResult =
  ConvertedImage | { ok: false; reason: 'decode' | 'encode' | 'timeout' | 'unavailable' | 'busy' | 'large' };
export interface ImageReply {
  id: number;
  result: ImageResult;
}
