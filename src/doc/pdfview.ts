import type { PDFPageProxy, TextLayer } from 'pdfjs-dist';
import { extend } from '../core/lang.ts';
import { t } from '../core/locale.ts';
import {
  CACHE_PIXELS,
  evictions,
  locatePage,
  outputScale,
  pageOffset,
  renderPlan,
  stackPages,
  visiblePages,
} from '../core/pdflayout.ts';
import { SHORT } from '../core/readstate.ts';
import { make } from '../ui/dom.ts';
import { spinner } from '../ui/spinner.ts';
import type { DocHandle, DocMount } from '../types/doc.ts';
import type { LoadedPdf, PdfLib } from './pdflib.ts';
import { drawPage, releaseCanvas } from './pdfpage.ts';

extend({
  drPageLoading: ['Loading', '正在加载', '読み込み中', '불러오는 중'],
  drPageFailed: [
    'This page can’t be displayed',
    '该页无法显示',
    'このページを表示できません',
    '이 페이지를 표시할 수 없습니다',
  ],
});

const GAP = 8,
  MIN_ZOOM = 0.25,
  MAX_ZOOM = 5,
  SWEEP_BYTES = 64 << 20,
  SWEEP_PAGES = 2000;

interface TextAttempt {
  layer?: TextLayer;
  container?: HTMLDivElement;
}

interface Slot {
  el: HTMLDivElement;
  ratio: number;
  page?: PDFPageProxy;
  canvas?: HTMLCanvasElement;
  key: string;
  failed: string;
  used: number;
  mark?: HTMLElement;
  text?: TextAttempt;
}

export function pdfView(lib: PdfLib, loaded: LoadedPdf, first: PDFPageProxy, mount: DocMount, size: number): DocHandle {
  const { pdf } = loaded,
    { scroller, content } = mount,
    dead = new AbortController();
  const ratioOf = (page: PDFPageProxy) => {
    const v = page.getViewport({ scale: 1 });
    return v.height / v.width;
  };
  const estimate = ratioOf(first);
  const slots: Slot[] = Array.from({ length: pdf.numPages }, () => {
    const el = document.createElement('div');
    el.className = 'pdf-page';
    return { el, ratio: estimate, key: '', failed: '', used: 0 };
  });
  const active = new Set<number>(),
    cached = new Set<number>();
  let geometryVersion = 0,
    tick = 0,
    zoom = 1,
    invert = !!mount.invert,
    width = 1,
    pad = 0,
    stack = stackPages([estimate], width, GAP),
    wanted: number[] = [],
    job: { i: number; key: string; ctl: AbortController } | null = null,
    frame = 0,
    thumbs: Promise<unknown> = Promise.resolve();

  const keyOf = () => width + ':' + devicePixelRatio + ':' + invert;
  const scaleText = (slot: Slot) => {
    if (!slot.page) return;
    const v = slot.page.getViewport({ scale: 1 }),
      raw = v.rawDims as { pageWidth: number; pageHeight: number };
    slot.el.style.setProperty(
      '--total-scale-factor',
      String(width / (v.rotation % 180 ? raw.pageHeight : raw.pageWidth)),
    );
  };
  function place(): void {
    geometryVersion++;
    stack = stackPages(
      slots.map((s) => s.ratio),
      width,
      GAP,
    );
    slots.forEach((slot, i) => {
      slot.el.style.width = width + 'px';
      slot.el.style.height = stack.heights[i] + 'px';
    });
    content.classList.toggle('pdf-wide', width > scroller.clientWidth);
    for (const i of active) scaleText(slots[i]);
  }
  const topOf = (at: number, pages = stack, base = pad) => (at > 0 ? base + pageOffset(pages, at) : 0);
  const seen = (top: number, height: number) => visiblePages(stack, top - pad, height);
  function layout(): void {
    pad = parseFloat(getComputedStyle(content).paddingTop) || 0;
    const limit = parseFloat(getComputedStyle(scroller).getPropertyValue('--bar-w'));
    const measure = () => Math.max(1, Math.floor(Math.min(limit, scroller.clientWidth || 1) * zoom));
    width = measure();
    place();
    const again = measure();
    if (again !== width) {
      width = again;
      place();
    }
    if (job && job.key !== keyOf()) job.ctl.abort();
    schedule();
  }
  function measured(entries: [i: number, ratio: number][]): void {
    let changed = false;
    for (const [i, ratio] of entries)
      if (Math.abs(slots[i].ratio - ratio) > 1e-4) {
        slots[i].ratio = ratio;
        changed = true;
      }
    if (!changed) return;
    const top = scroller.scrollTop,
      from = top - pad,
      at = locatePage(stack, from);
    place();
    if (from > 0) scroller.scrollTop = topOf(at);
    schedule();
    mount.onGeometry?.();
  }
  async function pageOf(i: number): Promise<PDFPageProxy> {
    const page = await pdf.getPage(i + 1);
    dead.signal.throwIfAborted();
    measured([[i, ratioOf(page)]]);
    return page;
  }

  function setMark(slot: Slot, el?: HTMLElement): void {
    slot.mark?.remove();
    slot.mark = el;
    if (el) slot.el.append(el);
  }
  function failure(slot: Slot, key: string): void {
    slot.failed = key;
    setMark(slot, make('div', 'pdf-fail', t('drPageFailed')));
  }
  function dropText(slot: Slot): void {
    const attempt = slot.text;
    slot.text = undefined;
    attempt?.layer?.cancel();
    attempt?.container?.remove();
  }
  function release(i: number): void {
    const slot = slots[i];
    dropText(slot);
    if (slot.canvas) releaseCanvas(slot.canvas);
    slot.canvas = undefined;
    slot.key = slot.failed = '';
    setMark(slot);
    slot.page?.cleanup();
    slot.page = undefined;
    active.delete(i);
    cached.delete(i);
  }
  function park(i: number): void {
    const slot = slots[i];
    if (!slot.canvas) return release(i);
    dropText(slot);
    slot.canvas.remove();
    setMark(slot);
    slot.page?.cleanup();
    active.delete(i);
    cached.add(i);
  }
  function attach(i: number): void {
    const slot = slots[i];
    if (!slot.canvas || !slot.page) return release(i);
    cached.delete(i);
    active.add(i);
    scaleText(slot);
    slot.el.prepend(slot.canvas);
  }
  function trim(): void {
    const entries = [...active, ...cached].flatMap((i) => {
      const { canvas, used } = slots[i];
      return canvas ? [{ i, pixels: canvas.width * canvas.height, used, pinned: active.has(i) }] : [];
    });
    for (const i of evictions(entries, CACHE_PIXELS)) release(i);
  }
  function ensureText(slot: Slot): void {
    if (!slot.canvas || !slot.page || slot.text) return;
    const attempt: TextAttempt = {};
    slot.text = attempt;
    addText(slot, slot.page, attempt).catch(() => {
      if (slot.text === attempt) dropText(slot);
    });
  }
  async function addText(slot: Slot, page: PDFPageProxy, attempt: TextAttempt): Promise<void> {
    const source = await page.getTextContent();
    if (slot.text !== attempt) return;
    const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width }),
      container = document.createElement('div');
    container.className = 'textLayer';
    attempt.container = container;
    const layer = (attempt.layer = new lib.TextLayer({ textContentSource: source, container, viewport }));
    slot.el.append(container);
    await layer.render();
  }
  async function renderSlot(i: number, key: string, signal: AbortSignal): Promise<void> {
    const slot = slots[i],
      page = slot.page ?? (await pageOf(i));
    signal.throwIfAborted();
    slot.page = page;
    scaleText(slot);
    const css = width / page.getViewport({ scale: 1 }).width,
      scale = css * outputScale(width, stack.heights[i], devicePixelRatio),
      canvas = await drawPage(page, scale, { invert: invert ? lib.OPS : undefined, signal });
    if (signal.aborted || dead.signal.aborted || key !== keyOf() || !active.has(i)) return releaseCanvas(canvas);
    if (slot.canvas) releaseCanvas(slot.canvas);
    slot.canvas = canvas;
    slot.key = key;
    slot.used = ++tick;
    slot.failed = '';
    setMark(slot);
    slot.el.prepend(canvas);
    trim();
    ensureText(slot);
  }
  function pump(): void {
    if (job || dead.signal.aborted) return;
    const key = keyOf(),
      i = wanted.find((n) => slots[n].key !== key && slots[n].failed !== key);
    if (i === undefined) return;
    const ctl = new AbortController(),
      slot = slots[i];
    job = { i, key, ctl };
    active.add(i);
    if (!slot.canvas) setMark(slot, spinner({ text: t('drPageLoading') }));
    renderSlot(i, key, ctl.signal)
      .catch((e: unknown) => {
        if (ctl.signal.aborted || dead.signal.aborted || key !== keyOf()) return;
        console.warn(e);
        failure(slot, key);
      })
      .finally(() => {
        job = null;
        pump();
      });
  }
  function prepareView(start: number, end: number) {
    const h = scroller.clientHeight;
    const [first, last] = seen(Math.min(start, end), h + Math.abs(end - start));
    const key = keyOf();
    const pages = [];
    for (let i = first; i <= last; i++) pages.push(i);
    if (pages.every((i) => slots[i].key === key || slots[i].failed === key)) return true;
    if (!pages.every((i) => wanted.includes(i))) update(pages);
    return false;
  }
  function update(landing?: number[]): void {
    if (dead.signal.aborted || !scroller.clientHeight) return;
    const [from, to] = seen(scroller.scrollTop, scroller.clientHeight);
    wanted = landing
      ? [...new Set([...landing, ...slots.slice(from, to + 1).map((_, i) => from + i)])]
      : renderPlan(stack, width, devicePixelRatio, from, to);
    const keep = new Set(wanted),
      key = keyOf();
    if (job && (!keep.has(job.i) || job.key !== key)) job.ctl.abort();
    for (const i of active)
      if (!keep.has(i)) {
        if (!slots[i].failed && slots[i].key === key) park(i);
        else release(i);
      }
    for (const i of [...cached]) if (slots[i].key !== key) release(i);
    for (const i of wanted) {
      slots[i].used = ++tick;
      if (cached.has(i)) attach(i);
      if (active.has(i)) ensureText(slots[i]);
    }
    trim();
    pump();
  }
  function schedule(): void {
    frame ||= requestAnimationFrame(() => {
      frame = 0;
      update();
    });
  }

  async function sweep(): Promise<void> {
    for (let from = 1; from < slots.length; from += 32) {
      await new Promise((r) => setTimeout(r));
      const found: [number, number][] = [];
      for (let i = from; i < Math.min(from + 32, slots.length); i++) {
        const page = await pdf.getPage(i + 1);
        found.push([i, ratioOf(page)]);
      }
      dead.signal.throwIfAborted();
      measured(found);
    }
  }
  function thumb(i: number, w: number, signal?: AbortSignal): Promise<HTMLCanvasElement> {
    const stop = signal ? AbortSignal.any([signal, dead.signal]) : dead.signal;
    const run = thumbs.then(async () => {
      stop.throwIfAborted();
      const page = await pageOf(i),
        canvas = await drawPage(page, w / page.getViewport({ scale: 1 }).width, { signal: stop });
      if (!active.has(i) && job?.i !== i) page.cleanup();
      return canvas;
    });
    thumbs = run.catch(() => {});
    return run;
  }

  content.classList.add('pdf-doc');
  content.classList.toggle('pdf-invert', invert);
  content.replaceChildren(...slots.map((s) => s.el));
  layout();
  if (size <= SWEEP_BYTES && slots.length <= SWEEP_PAGES) sweep().catch(() => {});

  return {
    format: 'pdf',
    size: slots.length,
    short: slots.length <= SHORT.pdf,
    locate: (top) => locatePage(stack, top - pad),
    rowAt: (top) => locatePage(stack, top - pad),
    get geometryVersion() {
      return geometryVersion;
    },
    projection() {
      const pages = stack,
        base = pad;
      return (at) => topOf(at, pages, base);
    },
    prepareJump: (at) => topOf(at),
    prepareView,
    label: (at) => Math.min(slots.length, Math.floor(at) + 1) + ' / ' + slots.length,
    spot: (at) => slots[Math.floor(at)]?.el.getBoundingClientRect() ?? null,
    layout,
    update,
    get zoom() {
      return zoom;
    },
    setZoom(v) {
      zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v || 1));
      layout();
    },
    invert: {
      get on() {
        return invert;
      },
      set(on) {
        if (on === invert) return;
        invert = on;
        content.classList.toggle('pdf-invert', on);
        if (job) job.ctl.abort();
        schedule();
      },
    },
    pages: { count: slots.length, ratio: (i) => slots[i].ratio, thumb, drawn: (i) => slots[i].canvas },
    destroy() {
      if (dead.signal.aborted) return;
      dead.abort();
      job?.ctl.abort();
      cancelAnimationFrame(frame);
      for (const i of [...active, ...cached]) release(i);
      content.replaceChildren();
      content.classList.remove('pdf-doc', 'pdf-invert', 'pdf-wide');
      lib.TextLayer.cleanup();
      void loaded.close();
    },
  };
}
