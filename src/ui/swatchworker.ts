import { sample } from './sample.ts';

self.onmessage = async ({ data: [id, blob] }: MessageEvent<[number, Blob]>) => {
  const image = await createImageBitmap(blob).catch(() => null);
  self.postMessage([id, image && sample(image)]);
  image?.close();
};
