export interface OpenMediaOptions {
  el?: HTMLMediaElement;
  preload?: 'metadata' | 'auto';
  ms: number;
  signal?: AbortSignal;
}
export interface OpenMediaHandle {
  el: HTMLMediaElement;
  duration: number | null;
  close(): void;
}

export function until(
  el: HTMLMediaElement,
  type: 'loadedmetadata' | 'seeked' | 'canplay' | 'loadeddata',
  ms: number,
  signal?: AbortSignal,
  begin?: () => void,
): Promise<void> {
  return new Promise((ok, no) => {
    if (signal?.aborted) return no(new DOMException('', 'AbortError'));
    const done = (error?: unknown): void => {
      clearTimeout(timer);
      el.removeEventListener(type, ready);
      el.removeEventListener('error', bad);
      signal?.removeEventListener('abort', stop);
      if (error) no(error);
      else ok();
    };
    const ready = (): void => {
      if (type === 'seeked' ? !el.seeking : el.readyState >= (type === 'loadedmetadata' ? 1 : 2)) done();
    };
    const bad = (): void => {
      if (el.error) done(new DOMException('', 'EncodingError'));
    };
    const stop = (): void => done(new DOMException('', 'AbortError'));
    const timer = setTimeout(() => done(new DOMException('', 'TimeoutError')), ms);
    try {
      el.addEventListener(type, ready);
      el.addEventListener('error', bad);
      signal?.addEventListener('abort', stop);
      begin?.();
    } catch (e) {
      done(e);
    }
  });
}

export async function openMedia(
  url: string,
  kind: string,
  { el, preload = 'metadata', ms, signal }: OpenMediaOptions,
): Promise<OpenMediaHandle> {
  if (signal?.aborted) throw new DOMException('', 'AbortError');
  const media = el ?? document.createElement(kind === 'audio' ? 'audio' : 'video');
  let closed = false;
  const close = (): void => {
    if (closed) return;
    closed = true;
    media.removeAttribute('src');
    media.load();
  };
  try {
    Object.assign(media, { muted: true, preload, disableRemotePlayback: true });
    if (media.localName === 'video') (media as HTMLVideoElement).playsInline = true;
    await until(media, 'loadedmetadata', ms, signal, () => (media.src = url));
    if (signal?.aborted) throw new DOMException('', 'AbortError');
    const d = media.duration;
    return { el: media, duration: Number.isFinite(d) && d > 0 ? Math.round(d * 1000) / 1000 : null, close };
  } catch (e) {
    close();
    throw e;
  }
}
