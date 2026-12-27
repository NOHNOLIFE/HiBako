import { parseMd } from './md.ts';
import type { Block, Inline } from './md.ts';
import { blockAt, estimateRows, PREVIEW, splitBlocks, unitsOf } from './textblocks.ts';
import type { TextBlocks } from './textblocks.ts';

export const MD_MAX_CHARS = 8e6;
export const MD_BLOCK_CHARS = 5e4;

export interface MdBlocks extends TextBlocks {
  readonly md: readonly (Block | null)[];
}

const lineCount = (text: string, from: number, to: number): number => {
  let end = to,
    n = 1;
  while (end > from && text.charCodeAt(end - 1) === 10) end--;
  for (let i = text.indexOf('\n', from); i >= 0 && i < end; i = text.indexOf('\n', i + 1)) n++;
  return n;
};

export function splitMd(text: string): MdBlocks {
  const starts: number[] = [],
    units: number[] = [],
    lines: number[] = [],
    md: (Block | null)[] = [];
  const raw = (from: number, to: number): void => {
    const part = splitBlocks(text.slice(from, to));
    for (let i = 0; i < part.count; i++) {
      starts.push(from + part.starts[i]);
      units.push(part.units[i]);
      lines.push(part.lines[i]);
      md.push(null);
    }
  };
  const kept: Block[] = [];
  for (const b of text ? parseMd(text) : [])
    if (b.s < text.length && (!kept.length || b.s > kept[kept.length - 1].s)) kept.push(b);
  if (!kept.length) {
    if (text) raw(0, text.length);
  } else {
    kept.forEach((b, i) => {
      const from = i ? b.s : 0,
        to = i + 1 < kept.length ? kept[i + 1].s : text.length;
      if (to - from > MD_BLOCK_CHARS) return raw(from, to);
      starts.push(from);
      units.push(unitsOf(text, from, to));
      lines.push(lineCount(text, from, to));
      md.push(b);
    });
  }
  const count = starts.length;
  starts.push(text.length);
  return { count, starts, units, lines, md };
}

export function mdRows(b: MdBlocks, i: number, perLine: number): number {
  const node = b.md[i],
    units = b.units[i],
    lines = b.lines[i];
  if (!node) return estimateRows(units, lines, perLine);
  const wrap = Math.max(1, Math.ceil(units / perLine));
  switch (node.t) {
    case 'heading':
      return Math.max(1, Math.ceil((units * 1.3) / perLine)) * 0.9 + 1;
    case 'para':
      return wrap + 0.5;
    case 'code':
      return lines * 0.75 + 1.4;
    case 'table':
      return lines * 1.3 + 0.5;
    case 'hr':
      return 1.5;
    default:
      return Math.max(lines, wrap) + 0.5;
  }
}

export function inlineText(list: readonly Inline[]): string {
  let out = '';
  for (const n of list) {
    if (n.t === 'text' || n.t === 'code') out += n.v;
    else if (n.t === 'br') out += '\n';
    else if (n.t === 'image') out += n.alt;
    else out += inlineText(n.c);
  }
  return out;
}

export function blockText(b: Block): string {
  switch (b.t) {
    case 'heading':
    case 'para':
      return inlineText(b.c);
    case 'code':
      return b.v;
    case 'hr':
      return '';
    case 'quote':
      return b.c.map(blockText).filter(Boolean).join('\n');
    case 'list':
      return b.items
        .flatMap((it) => it.c.map(blockText))
        .filter(Boolean)
        .join('\n');
    case 'table':
      return [b.head, ...b.rows]
        .map((row) => row.map(inlineText).join(' ').trim())
        .filter(Boolean)
        .join('\n');
  }
}

const WORD = /[A-Za-z0-9_'-]/;
const firstLine = (s: string, max: number): string =>
  Array.from(s.trimStart().split('\n', 1)[0].replace(/\s+/g, ' ').trim()).slice(0, max).join('');

function* plainFrom(b: MdBlocks, text: string, at: number): Generator<string> {
  if (at >= text.length) return;
  const pos = Math.max(0, at),
    first = blockAt(b, pos);
  for (let i = first; i < b.count && i < first + 6; i++) {
    const node = b.md[i],
      from = Math.max(pos, b.starts[i]),
      end = b.starts[i + 1];
    if (!node) {
      yield text.slice(from, end);
      continue;
    }
    const plain = blockText(node);
    let k = Math.floor(((from - b.starts[i]) / (end - b.starts[i])) * plain.length);
    if (k > 0 && WORD.test(plain[k - 1]) && WORD.test(plain[k])) {
      let j = k;
      while (j > 0 && k - j < 24 && WORD.test(plain[j - 1])) j--;
      if (k - j < 24) k = j;
    }
    yield plain.slice(k);
  }
}
export function mdExcerpt(b: MdBlocks, text: string, at: number, max = 40): string {
  for (const plain of plainFrom(b, text, at)) {
    const line = firstLine(plain, max);
    if (line) return line;
  }
  return '';
}
export const mdPreview = (b: MdBlocks, text: string, at: number): string =>
  [...plainFrom(b, text, at)]
    .map((s) => s.trim())
    .filter(Boolean)
    .join('\n')
    .slice(0, PREVIEW);
