import { MD_MAX_CHARS, mdExcerpt, mdPreview, mdRows, splitMd } from '../core/mdblocks.ts';
import type { MdBlocks } from '../core/mdblocks.ts';
import { textLeading } from '../core/docreader.ts';
import { shortText } from '../core/readstate.ts';
import { extOf } from '../core/model.ts';
import { decodeText } from '../core/textdecode.ts';
import type { Decoded } from '../core/textdecode.ts';
import { renderBlocks } from '../ui/mdview.ts';
import {
  Heights,
  blockAt,
  estimateRows,
  excerptAt,
  normalizeText,
  PASSAGE,
  passageAt,
  percentLabel,
  PREVIEW,
  remapOffset,
  splitBlocks,
  textProjection,
  textScale,
} from '../core/textblocks.ts';
import type { TextBlocks } from '../core/textblocks.ts';
import type { DocHandle, DocMount, OpenDoc } from '../types/doc.ts';
import { mdLine } from './mdline.ts';
import type { MdLine } from './mdline.ts';

const FONT = 17,
  MEASURE = 50,
  EDGE = 3,
  KEEP = 200,
  SCROLL_MAX = 8e6;

const div = (cls: string): HTMLDivElement => {
  const el = document.createElement('div');
  el.className = cls;
  return el;
};
const indexOf = (el: HTMLElement): number => Number(el.dataset.i);

function view(bytes: Uint8Array, mount: DocMount, ext: 'md' | 'txt'): DocHandle {
  const { scroller, content } = mount,
    spacing = textLeading(ext, mount.leading);
  const root = div('doc-text'),
    head = div('doc-space'),
    tail = div('doc-space');
  head.append(div('doc-paper'));
  root.append(head, tail);
  const anchoring = scroller.style.overflowAnchor;
  scroller.style.overflowAnchor = 'none';

  let text = '',
    encoding = '',
    ink = 0,
    blocks: TextBlocks = splitBlocks(''),
    md: MdBlocks | null = null,
    heights = new Heights([]),
    zoom = 1,
    leading = spacing.value,
    geometryVersion = 0,
    lineHeight = 0,
    pin: { at: number; top: number } | null = null;
  const shown = new Map<number, HTMLDivElement>();

  const load = (d: Decoded): void => {
    text = normalizeText(d.text);
    encoding = d.encoding;
    ink = Math.max(0, text.trimEnd().length - 1);
    root.lang = d.lang;
    md = ext === 'md' && text.length <= MD_MAX_CHARS ? splitMd(text) : null;
    blocks = md ?? splitBlocks(text);
  };
  const origin = (): number =>
    head.getBoundingClientRect().top - scroller.getBoundingClientRect().top - scroller.clientTop + scroller.scrollTop;

  const make = (i: number): HTMLDivElement => {
    const el = div('doc-block');
    el.dataset.i = String(i);
    const node = md?.md[i];
    if (node) {
      el.classList.add('doc-md');
      el.append(renderBlocks([node], { images: false }));
    } else el.textContent = text.slice(blocks.starts[i], blocks.starts[i + 1]);
    return el;
  };
  const rendered = (): [number, number] => [Math.min(...shown.keys()), Math.max(...shown.keys())];
  let scale = textScale(0, 0, 1),
    spacedEnd = 0;
  const space = (first: number, last: number): void => {
    const total = heights.total,
      a = heights.top(first),
      b = heights.top(last + 1);
    const next = textScale(a, b, Math.min(1, SCROLL_MAX / total));
    if (scale.k !== next.k || (next.k < 1 && (scale.a !== a || scale.b !== b))) geometryVersion++;
    spacedEnd = last + 1;
    scale = next;
    head.style.height = a * scale.k + 'px';
    tail.style.height = (total - b) * scale.k + 'px';
  };

  const blockOf = (node: Node | null): HTMLElement | null => {
    const el = node instanceof Element ? node : (node?.parentElement ?? null);
    const block = el?.closest<HTMLElement>('.doc-block') ?? null;
    return block && root.contains(block) ? block : null;
  };

  const keep = (i: number, el: HTMLElement): void => {
    const h = el.getBoundingClientRect().height;
    if (h && heights.get(i) !== h) {
      heights.set(i, h);
      geometryVersion++;
    }
  };

  const fill = (first: number, last: number): void => {
    for (const [i, el] of shown)
      if (i < first || i > last) {
        el.remove();
        shown.delete(i);
      }
    let next: HTMLElement = tail;
    for (let i = last; i >= first; i--) {
      let el = shown.get(i);
      if (!el) {
        el = make(i);
        root.insertBefore(el, next);
        shown.set(i, el);
      }
      next = el;
    }
    for (const [i, el] of shown) keep(i, el);
    space(first, last);
  };

  const render = (first: number, last: number): void => {
    const base = origin(),
      y = scale.toLayout(scroller.scrollTop - base),
      pinned = pin !== null && Math.abs(scroller.scrollTop - pin.top) <= 1,
      anchor = heights.indexAt(y),
      inside = y - heights.top(anchor),
      before = heights.get(anchor);
    fill(first, last);
    if (y <= 0) return;
    const after = heights.get(anchor);
    let kept = inside;
    if (before !== after) kept = inside >= before ? inside - before + after : (inside * after) / before;
    const top = base + scale.toScroll(heights.top(anchor) + kept);
    if (Math.abs(scroller.scrollTop - top) >= 0.5) scroller.scrollTop = top;
    if (pinned) pin!.top = scroller.scrollTop;
  };

  const update = (): void => {
    if (!blocks.count) return;
    const height = scroller.clientHeight;
    for (let pass = 0; pass < 4; pass++) {
      if (
        scale.k < 1 &&
        spacedEnd < blocks.count &&
        scroller.scrollTop >= scroller.scrollHeight - height - 1 &&
        height
      ) {
        fill(heights.indexAt(heights.total - height * 2), blocks.count - 1);
        scroller.scrollTop = scroller.scrollHeight;
      }
      const y = scale.toLayout(scroller.scrollTop - origin());
      let first = heights.indexAt(y - height),
        last = heights.indexAt(y + height * 2);
      const sel = document.getSelection();
      if (sel && !sel.isCollapsed) {
        const a = blockOf(sel.anchorNode),
          b = blockOf(sel.focusNode);
        if (a && b) {
          const lo = Math.min(first, indexOf(a), indexOf(b)),
            hi = Math.max(last, indexOf(a), indexOf(b));
          if (hi - lo < KEEP) [first, last] = [lo, hi];
        }
      }
      if (shown.size === last - first + 1 && shown.has(first) && shown.has(last)) return;
      render(first, last);
    }
  };

  const layout = (): void => {
    pin = null;
    geometryVersion++;
    for (const el of shown.values()) el.remove();
    shown.clear();
    const font = FONT * zoom;
    lineHeight = Math.round(font * leading);
    root.style.fontSize = font + 'px';
    root.style.lineHeight = lineHeight + 'px';
    root.style.width = '';
    const style = getComputedStyle(root),
      pad = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight),
      width = Math.min(
        root.clientWidth || Infinity,
        parseFloat(style.getPropertyValue('--bar-w')),
        MEASURE * font + pad,
      );
    root.style.width = width + 'px';
    const perLine = Math.max(1, Math.floor((width - pad) / font));
    heights = new Heights(
      blocks.units.map(
        (u, i) => (md ? mdRows(md, i, perLine) : estimateRows(u, blocks.lines[i], perLine)) * lineHeight,
      ),
    );
    space(0, -1);
    update();
  };

  const measure = <T>(i: number, read: (el: HTMLDivElement) => T): T => {
    const live = shown.get(i);
    if (live) return read(live);
    const probe = make(i);
    probe.classList.add('doc-probe');
    root.append(probe);
    const result = read(probe);
    probe.remove();
    return result;
  };
  const rows = (el: HTMLDivElement): ((k: number) => number) => {
    const node = el.firstChild as Text,
      top = el.getBoundingClientRect().top,
      range = document.createRange();
    return (k) => {
      const code = node.data.charCodeAt(k);
      const from = code >= 0xdc00 && code <= 0xdfff && k > 0 ? k - 1 : k;
      range.setStart(node, from);
      range.setEnd(node, Math.min(node.length, from + (node.data.codePointAt(from)! > 0xffff ? 2 : 1)));
      const rects = range.getClientRects(),
        rect = rects[rects.length - 1] ?? range.getBoundingClientRect();
      return Math.floor((rect.top + rect.height / 2 - top) / lineHeight);
    };
  };

  const rowStart = (i: number, row: number): number => {
    const start = blocks.starts[i];
    const k = measure(i, (el) => {
      const rowOf = rows(el);
      let lo = 0,
        hi = blocks.starts[i + 1] - start;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (rowOf(mid) < row) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    });
    return Math.min(start + k, text.length - 1);
  };
  const find = (top: number, bias: number): number => {
    const y = scale.toLayout(top - origin());
    if (y <= 0 || !blocks.count) return 0;
    const i = heights.indexAt(y),
      start = blocks.starts[i];
    if (md?.md[i]) {
      const frac = Math.min(1, Math.max(0, (y - heights.top(i)) / (heights.get(i) || 1)));
      return Math.min(start + Math.round(frac * (blocks.starts[i + 1] - start)), text.length - 1);
    }
    return rowStart(i, Math.floor((y - heights.top(i)) / lineHeight + bias));
  };
  const locate = (top: number): number => (pin && Math.abs(top - pin.top) <= 1 ? pin.at : find(top, 0.5));
  const rowAt = (top: number): number => {
    const at = find(top, 0);
    if (md || at <= ink) return at;
    const i = blockAt(blocks, ink);
    return rowStart(
      i,
      measure(i, (el) => rows(el)(ink - blocks.starts[i])),
    );
  };

  const projection = () => textProjection(blocks, heights, scale.toScroll, origin());

  const targetTop = (i: number, target: number) =>
    md?.md[i]
      ? projection()(target)
      : origin() +
        scale.toScroll(heights.top(i) + measure(i, (el) => rows(el)(target - blocks.starts[i])) * lineHeight);
  const prepareJump = (at: number): number => {
    const target = Math.min(Math.floor(at) || 0, text.length - 1);
    if (target <= 0) {
      pin = { at: 0, top: 0 };
      return 0;
    }
    const i = blockAt(blocks, target);
    if (scale.k < 1) {
      const y = heights.top(i),
        h = scroller.clientHeight;
      fill(heights.indexAt(y - h), heights.indexAt(y + h * 2));
    }
    const [first, last] = rendered();
    if (i < first && md?.md[i]) measure(i, (el) => keep(i, el));
    for (let k = i, sum = 0; k < blocks.count && sum < scroller.clientHeight * 2; k++) {
      if (k > last) measure(k, (el) => keep(k, el));
      sum += heights.get(k);
    }
    space(first, last);
    const top = targetTop(i, target);
    pin = { at: target, top };
    return top;
  };

  const solid = (at: number): number | null => {
    const from = Math.min(Math.max(0, Math.floor(at)), text.length - 1),
      blank = text.slice(from).search(/\S/);
    return blank < 0 ? null : from + blank;
  };
  const lineIn = (el: HTMLElement, i: number, at: number): MdLine | null => {
    const r = el.getBoundingClientRect(),
      start = blocks.starts[i];
    return mdLine(el, r.top + ((at - start) / (blocks.starts[i + 1] - start)) * r.height);
  };
  const mdFrom = (at: number): { head: string; next: number } => {
    const target = solid(at) ?? at,
      i = blockAt(blocks, target),
      head = md?.md[i] ? measure(i, (el) => lineIn(el, i, target)?.text(PREVIEW)) : '';
    return head ? { head, next: blocks.starts[i + 1] } : { head: '', next: target };
  };

  const offsetAt = (node: Node, offset: number): number | null => {
    const el = blockOf(node);
    if (el) {
      if (node.nodeType === Node.TEXT_NODE) return blocks.starts[indexOf(el)] + offset;
      return blocks.starts[indexOf(el) + (offset ? 1 : 0)];
    }
    if (node !== root || !shown.size) return null;
    const next = root.children[offset];
    if (next instanceof HTMLElement && next.dataset.i) return blocks.starts[indexOf(next)];
    const [first, last] = rendered();
    return blocks.starts[offset <= 1 ? first : last + 1];
  };
  root.addEventListener('copy', (e) => {
    if (md) return;
    const sel = document.getSelection();
    if (!sel?.rangeCount || sel.isCollapsed || !e.clipboardData) return;
    const range = sel.getRangeAt(0),
      from = offsetAt(range.startContainer, range.startOffset),
      to = offsetAt(range.endContainer, range.endOffset);
    if (from === null || to === null) return;
    e.clipboardData.setData('text/plain', text.slice(from, to));
    e.preventDefault();
  });

  root.addEventListener('click', (e) => {
    const link = e.target instanceof Element ? e.target.closest('a') : null;
    if (link?.getAttribute('href')?.startsWith('#')) e.preventDefault();
  });

  load(decodeText(bytes, mount.decode));
  content.append(root);
  layout();

  return {
    format: 'text',
    jumpTop(at) {
      if (scale.k < 1) return null;
      const target = Math.min(Math.floor(at), text.length - 1);
      return target <= 0 ? 0 : targetTop(blockAt(blocks, target), target);
    },
    get size() {
      return text.length;
    },
    get short() {
      return shortText(text);
    },
    locate,
    rowAt,
    get line() {
      return lineHeight;
    },
    get geometryVersion() {
      return geometryVersion;
    },
    projection,
    prepareJump,
    label: (at) => percentLabel(at, text.length),
    excerpt(at) {
      if (!md) return excerptAt(text, at);
      const { head, next } = mdFrom(at);
      return excerptAt(head, 0) || mdExcerpt(md, text, next);
    },
    passage: (at) => (md ? mdExcerpt(md, text, at, PASSAGE) : passageAt(text, at)),
    preview(at) {
      if (!md) return text.slice(at, at + PREVIEW).replace(/^\s*\n/, '');
      const { head, next } = mdFrom(at);
      return (head.trimEnd() + '\n' + mdPreview(md, text, next)).trimStart().slice(0, PREVIEW);
    },
    spot(at) {
      const target = solid(at);
      if (target === null) return null;
      const i = blockAt(blocks, target),
        el = shown.get(i);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      if (!md?.md[i])
        return new DOMRect(r.left, r.top + rows(el)(target - blocks.starts[i]) * lineHeight, r.width, lineHeight);
      const line = lineIn(el, i, target)?.rect;
      return line ? new DOMRect(r.left, line.top - EDGE, r.width, line.height + EDGE * 2) : r;
    },
    layout,
    update,
    get zoom() {
      return zoom;
    },
    setZoom(v) {
      zoom = Math.min(3, Math.max(0.5, v || 1));
      layout();
    },
    leading: spacing.adjustable
      ? {
          get value() {
            return leading;
          },
          set(v) {
            leading = textLeading(ext, v).value;
            layout();
          },
        }
      : undefined,
    encoding: {
      get value() {
        return encoding;
      },
      set(v) {
        const old = text,
          at = locate(scroller.scrollTop);
        load(decodeText(bytes, { ...mount.decode, encoding: v }));
        layout();
        scroller.scrollTop = prepareJump(remapOffset(old, text, at));
        update();
      },
    },
    destroy() {
      scroller.style.overflowAnchor = anchoring;
      shown.clear();
      root.remove();
    },
  };
}

export const openText: OpenDoc = async (input, mount) =>
  view(new Uint8Array(await input.blob.arrayBuffer()), mount, extOf(input.name) === 'md' ? 'md' : 'txt');
