import { MAX_RATIO } from '../core/imagecrop.ts';
import { make } from './dom.ts';

export type BlankKind = 'book' | 'audio' | 'video' | 'pdf' | 'txt' | 'md' | 'mark' | 'bad';
type PhEl = HTMLElement & { _key?: string };
export function blank(box: HTMLElement, kind: BlankKind | 'title', title?: Node): void {
  const key = kind + (title?.textContent ?? ''),
    old = box.querySelector<PhEl>(':scope > .pic-ph');
  if (old?._key === key) return;
  const el: PhEl = make('span', 'pic-ph');
  el._key = key;
  el.setAttribute('aria-hidden', 'true');
  if (title) el.append(title);
  old?.remove();
  box.classList.add('pic');
  box.dataset.ph = kind;
  box.prepend(el);
}

const asked = new WeakMap<Element, { url: string; img: Promise<HTMLImageElement | null> }>();
export const picUrl = (box: Element): string | undefined => asked.get(box)?.url;
export function setPic(
  box: Element,
  pic: HTMLImageElement | HTMLCanvasElement | null,
  w = pic?.width,
  h = pic?.height,
): void {
  asked.delete(box);
  box.querySelector(':scope > :is(img, canvas)')?.remove();
  box.classList.toggle('has-pic', !!pic);
  if (!pic) return box.removeAttribute('data-long');
  box.classList.add('pic');
  (box as HTMLElement).style.setProperty('--pic-ar', String(w! / h!));
  box.append(pic);
}
export function loadPic(
  box: Element,
  url: string | null | undefined,
  { mid = false } = {},
): Promise<HTMLImageElement | null> {
  const now = asked.get(box);
  if (now && now.url === url) return now.img;
  if (!url) {
    setPic(box, null);
    return Promise.resolve(null);
  }
  const img = new Image();
  img.alt = '';
  img.draggable = false;
  img.src = url;
  const job = {
    url,
    img: img
      .decode()
      .catch(() => {})
      .then(() => {
        if (asked.get(box) !== job) return null;
        const { naturalWidth: w, naturalHeight: h } = img,
          ok = w > 0 && h > 0;
        setPic(box, ok ? img : null, w, h);
        if (!ok) return null;
        asked.set(box, job);
        if (Math.max(w, h) >= Math.min(w, h) * (MAX_RATIO - 0.02)) box.setAttribute('data-long', mid ? 'mid' : '');
        else box.removeAttribute('data-long');
        return img;
      }),
  };
  asked.set(box, job);
  return job.img;
}
