import type * as PdfJs from 'pdfjs-dist';
import type { DocMount } from '../types/doc.ts';

declare const __MV_PDFJS__: string;
export type PdfLib = typeof PdfJs;
const assets = () => new URL(__MV_PDFJS__, document.baseURI).href;
let loading: Promise<PdfLib> | null = null;
export function pdfLib(): Promise<PdfLib> {
  return (loading ??= (import(/* @vite-ignore */ assets() + 'pdf.min.mjs') as Promise<PdfLib>).then(
    (lib) => {
      lib.GlobalWorkerOptions.workerSrc = assets() + 'pdf.worker.min.mjs';
      return lib;
    },
    (e: unknown) => {
      loading = null;
      throw e;
    },
  ));
}

export interface LoadedPdf {
  pdf: PdfJs.PDFDocumentProxy;
  close(): Promise<void>;
}

export async function loadPdf(
  lib: PdfLib,
  blob: Blob,
  password?: DocMount['password'],
  worker?: PdfJs.PDFWorker,
  onError?: DocMount['onError'],
): Promise<LoadedPdf> {
  if (!blob.size) throw new lib.InvalidPDFException('empty file');
  const at = assets(),
    range = new lib.PDFDataRangeTransport(blob.size, null);
  let fail: (e: unknown) => void = () => {};
  const failed = new Promise<never>((_, reject) => (fail = reject));
  const task = lib.getDocument({
    range,
    rangeChunkSize: 1 << 17,
    disableAutoFetch: true,
    disableStream: true,
    disableWorkerRendering: true,
    cMapUrl: at + 'cmaps/',
    standardFontDataUrl: at + 'standard_fonts/',
    wasmUrl: at + 'wasm/',
    iccUrl: at + 'iccs/',
    enableXfa: false,
    canvasMaxAreaInBytes: 64 << 20,
    verbosity: lib.VerbosityLevel.ERRORS,
    worker,
  });
  const close = () => task.destroy();
  let opened = false;
  range.requestDataRange = (begin: number, end: number) => {
    blob
      .slice(begin, end)
      .arrayBuffer()
      .then(
        (data) => {
          if (!task.destroyed) range.onDataRange(begin, new Uint8Array(data));
        },
        (e: unknown) => {
          console.warn(e);
          fail(e);
          void close();
          if (opened) onError?.(e);
        },
      );
  };
  const abort = () => fail(new DOMException('', 'AbortError'));
  task.onPassword = (answer: (value: string) => void, reason: number) => {
    Promise.resolve(password?.(reason === lib.PasswordResponses.INCORRECT_PASSWORD) ?? null).then(
      (value) => (value === null ? abort() : answer(value)),
      abort,
    );
  };
  try {
    const pdf = await Promise.race([task.promise, failed]);
    opened = true;
    return { pdf, close };
  } catch (e) {
    await close();
    throw e;
  }
}
