import type { PDFWorker } from 'pdfjs-dist';
import { outputScale } from '../core/pdflayout.ts';
import type { OpenDoc } from '../types/doc.ts';
import { loadPdf, pdfLib } from './pdflib.ts';
import type { PdfLib } from './pdflib.ts';
import { drawPage, releaseCanvas } from './pdfpage.ts';
import { pdfView } from './pdfview.ts';

export const openPdf: OpenDoc = async (input, mount) => {
  const lib = await pdfLib(),
    loaded = await loadPdf(lib, input.blob, mount.password, undefined, (e) => mount.onError?.(e));
  try {
    return pdfView(lib, loaded, await loaded.pdf.getPage(1), mount, input.blob.size);
  } catch (e) {
    await loaded.close();
    throw e;
  }
};

const COVER_TIMEOUT = 20000,
  IDLE = 10000;
let queue: Promise<unknown> = Promise.resolve(),
  worker: PDFWorker | null = null,
  idle = 0;
function dropWorker(): void {
  worker?.destroy();
  worker = null;
}

async function cover(lib: PdfLib, blob: Blob, size: number): Promise<Blob | null> {
  const stop = new AbortController();
  let lost: unknown;
  clearTimeout(idle);
  worker ??= new lib.PDFWorker();
  const timer = setTimeout(() => {
    stop.abort();
    dropWorker();
  }, COVER_TIMEOUT);
  const job = (async () => {
    const loaded = await loadPdf(lib, blob, undefined, worker ?? undefined, (e) => (lost = e));
    try {
      const page = await loaded.pdf.getPage(1),
        base = page.getViewport({ scale: 1 }),
        fit = Math.max(size / base.width, (size * 4) / 3 / base.height),
        scale = fit * outputScale(base.width * fit, base.height * fit, 1),
        canvas = await drawPage(page, scale, { signal: stop.signal, intent: 'print' }),
        image = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.85));
      releaseCanvas(canvas);
      return image;
    } finally {
      await loaded.close();
    }
  })();
  try {
    const timedOut = new Promise<null>((done) => stop.signal.addEventListener('abort', () => done(null)));
    const image = await Promise.race([job, timedOut]);
    if (!image && lost) throw lost;
    return image;
  } catch (e) {
    throw lost ?? e;
  } finally {
    clearTimeout(timer);
    job.catch(() => {});
    idle = window.setTimeout(dropWorker, IDLE);
  }
}

const UNREADABLE = new Set(['NotReadableError', 'NotFoundError', 'NotAllowedError', 'SecurityError']);

export function pdfCover(blob: Blob, size: number): Promise<Blob | null> {
  const run = queue.then(async () => {
    const lib = await pdfLib();
    return cover(lib, blob, size).catch((e: unknown) => {
      if (UNREADABLE.has((e as { name?: string } | null)?.name ?? '')) throw e;
      return null;
    });
  });
  queue = run.catch(() => {});
  return run;
}
