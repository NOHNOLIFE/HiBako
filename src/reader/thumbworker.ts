interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface ThumbWorkerRequest {
  id: number;
  file: Blob;
  maxW: number;
  maxH?: number;
  crop?: CropRect | null;
  quality?: number;
  blobOnly?: boolean;
}
interface ThumbWorkerSuccess {
  id: number;
  bitmap: ImageBitmap | null;
  blob: Blob | null;
  w: number;
  h: number;
  tw: number;
  th: number;
}
interface ThumbWorkerFailure {
  id: number;
  error: string;
}
type ThumbWorkerResponse = ThumbWorkerSuccess | ThumbWorkerFailure;

const reply = (message: ThumbWorkerResponse, transfer: Transferable[] = []): void =>
  self.postMessage(message, transfer);

self.onmessage = async ({
  data: { id, file, maxW, maxH = Infinity, crop = null, quality = 0.8, blobOnly },
}: MessageEvent<ThumbWorkerRequest>) => {
  try {
    const full = await createImageBitmap(file),
      w = full.width,
      h = full.height,
      sx = crop?.x ?? 0,
      sy = crop?.y ?? 0,
      sw = crop?.w ?? w,
      sh = crop?.h ?? h,
      scale = Math.min(1, maxW / sw, maxH / sh),
      canvas = new OffscreenCanvas(Math.max(1, Math.round(sw * scale)), Math.max(1, Math.round(sh * scale)));
    canvas.getContext('2d')!.drawImage(full, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    full.close();
    const tw = canvas.width,
      th = canvas.height,
      blob = await canvas.convertToBlob({ type: 'image/webp', quality }).catch(() => null),
      bitmap = blobOnly ? null : canvas.transferToImageBitmap();
    reply({ id, bitmap, blob, w, h, tw, th }, bitmap ? [bitmap] : []);
  } catch (e) {
    reply({ id, error: (e as { name?: string } | null)?.name || 'Error' });
  }
};

export {};
