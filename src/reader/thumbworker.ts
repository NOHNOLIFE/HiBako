import type { ImageReply, ImageRequest, ImageResult } from '../types/imagejob.ts';
import { renderImage } from './renderimage.ts';

async function convert({ file, task }: ImageRequest): Promise<ImageResult> {
  let full: ImageBitmap | undefined;
  try {
    full = await createImageBitmap(file);
    return renderImage(full, full.width, full.height, task);
  } catch {
    return { ok: false, reason: 'decode' };
  } finally {
    full?.close();
  }
}

self.onmessage = async ({ data }: MessageEvent<ImageRequest>) => {
  self.postMessage({ id: data.id, result: await convert(data) } satisfies ImageReply);
};
