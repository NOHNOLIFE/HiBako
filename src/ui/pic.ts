import { MAX_RATIO } from '../core/imagecrop.ts';
import { title } from '../core/locale.ts';
import { isVirtual } from '../core/virtual.ts';
import type { Book } from '../types/model.ts';
import { make } from './dom.ts';
import { fill, sample, shade, swatch } from './swatch.ts';
import type { Swatch } from './swatch.ts';
import { bookName } from './virtmark.ts';

export type BlankKind = 'book' | 'audio' | 'video' | 'pdf' | 'txt' | 'md' | 'mark' | 'bad';
type PhEl = HTMLElement & { _key?: string };
export function blank(box: HTMLElement, kind: Exclude<BlankKind, 'book'>): void;
export function blank(box: HTMLElement, kind: BlankKind, book: Book): void;
export function blank(box: HTMLElement, kind: BlankKind, book?: Book): void {
  const name = kind === 'book' && book ? title(book) : '',
    alt = !!book && book.id.charCodeAt(book.id.length - 1) % 2 === 1,
    key = kind + alt + name,
    old = box.querySelector<PhEl>(':scope > .pic-ph');
  if (old?._key === key) return;
  const el: PhEl = make('span', 'pic-ph');
  el._key = key;
  el.setAttribute('aria-hidden', 'true');
  if (name) {
    const text = make('span');
    bookName(text, name, isVirtual(book!), { icon: false });
    el.append(text);
  }
  old?.remove();
  box.classList.add('pic');
  box.dataset.ph = kind;
  box.dataset.alt = String(alt);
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
  for (const s of ['.pic-fill', ':is(img, canvas)']) box.querySelector(':scope > ' + s)?.remove();
  box.classList.toggle('has-pic', !!pic);
  box.classList.toggle('no-pic', !pic);
  if (!pic) return box.removeAttribute('data-long');
  box.classList.add('pic');
  (box as HTMLElement).style.setProperty('--pic-ar', String(w! / h!));
  box.append(pic);
  if (!box.classList.contains('t-bk')) return;
  const put = (dots: Swatch | null): void => {
    if (!dots || pic.parentNode !== box) return;
    dyes.set(box, dots);
    (box as HTMLElement).style.setProperty('--tone', shade(dots, w! / h!));
    pad(box as HTMLElement);
  };
  dyes.delete(box);
  if (pic instanceof HTMLCanvasElement) return put(pic.width ? sample(pic) : null);
  const dots = swatch(pic.src);
  if (dots instanceof Promise) void dots.then(put);
  else put(dots);
}
const dyes = new WeakMap<Element, Swatch>(),
  NEAR = 1.25;
export function pad(box: HTMLElement): void {
  const dots = dyes.get(box),
    has = box.querySelector(':scope > .pic-fill'),
    ar = +box.style.getPropertyValue('--pic-ar'),
    list = box.closest<HTMLElement>('.il'),
    off = ar / (+(list?.style.getPropertyValue('--box-ar') ?? 0) || 0.75),
    bare = list && !box.dataset.frame && (list.dataset.view !== 'fit' || Math.max(off, 1 / off) < NEAR);
  if (!dots || bare) return has?.remove();
  if (has) return;
  const image = fill(dots, ar),
    el = Object.assign(make('canvas', 'pic-fill'), { width: image.width, height: image.height });
  el.getContext('2d')!.putImageData(image, 0, 0);
  box.append(el);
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
    img: Promise.all([img.decode().catch(() => {}), box.classList.contains('t-bk') && swatch(url)]).then(() => {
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
