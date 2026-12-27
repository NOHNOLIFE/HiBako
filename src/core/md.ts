export type Inline =
  | { t: 'text'; v: string }
  | { t: 'code'; v: string }
  | { t: 'br' }
  | { t: 'em' | 'strong' | 'del'; c: Inline[] }
  | { t: 'link'; href: string; title?: string; c: Inline[] }
  | { t: 'image'; src: string; alt: string; title?: string };

export interface ListItem {
  checked: boolean | null;
  c: Block[];
}
export type Align = 'left' | 'center' | 'right' | null;
export type Block =
  | { t: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; c: Inline[]; s: number; e: number }
  | { t: 'para'; c: Inline[]; s: number; e: number }
  | { t: 'quote'; c: Block[]; s: number; e: number }
  | { t: 'list'; ordered: boolean; start: number; tight: boolean; items: ListItem[]; s: number; e: number }
  | { t: 'code'; lang: string; v: string; s: number; e: number }
  | { t: 'hr'; s: number; e: number }
  | { t: 'table'; align: Align[]; head: Inline[][]; rows: Inline[][][]; s: number; e: number };

const MAX_DEPTH = 20;
const MAX_DEST = 2048;
const MAX_TITLE = 1024;

const ESCAPABLE = /\\([!-/:-@[-`{-~])/g;
const unescape = (s: string): string => (s.includes('\\') ? s.replace(ESCAPABLE, '$1') : s);

function normalizeHref(href: string): string {
  return href.replace(/[\u0000-\u0020\u007f-\u009f\u00ad\u200b-\u200f\u2028\u2029\u2060\ufeff]/g, '').toLowerCase();
}
export function hrefScheme(href: string): string {
  const m = /^([a-z][a-z0-9+.-]*):/.exec(normalizeHref(href));
  return m ? m[1]! : '';
}
export function isSafeHref(href: string): boolean {
  const s = normalizeHref(href);
  return s.startsWith('#') || /^(?:https?|mailto):/.test(s);
}

interface Line {
  t: string;
  o: number;
  end: number;
}

function splitLines(src: string): Line[] {
  const lines: Line[] = [];
  let start = src.charCodeAt(0) === 0xfeff ? 1 : 0;
  for (let i = start; i <= src.length; i++) {
    const c = i < src.length ? src.charCodeAt(i) : 10;
    if (c !== 10 && c !== 13) continue;
    lines.push({ t: src.slice(start, i), o: start, end: i });
    if (c === 13 && src.charCodeAt(i + 1) === 10) i++;
    start = i + 1;
  }
  return lines;
}

function lead(t: string): [number, number] {
  let col = 0,
    i = 0;
  for (; i < t.length; i++) {
    const c = t.charCodeAt(i);
    if (c === 32) col++;
    else if (c === 9) col += 4 - (col % 4);
    else break;
  }
  return [col, i];
}
const isBlank = (t: string): boolean => lead(t)[1] >= t.length;

function strip(L: Line, idx: number, col: number, target: number): Line {
  const s = L.t;
  while (idx < s.length && col < target) {
    const c = s.charCodeAt(idx);
    if (c === 32) {
      col++;
      idx++;
    } else if (c === 9) {
      const w = 4 - (col % 4);
      idx++;
      if (col + w > target) return { t: ' '.repeat(col + w - target) + s.slice(idx), o: L.o + idx, end: L.end };
      col += w;
    } else break;
  }
  return { t: s.slice(idx), o: L.o + idx, end: L.end };
}
const stripIndent = (L: Line, n: number): Line => strip(L, 0, 0, n);

function atx(t: string, i: number): { level: 1 | 2 | 3 | 4 | 5 | 6; text: string } | null {
  let k = i;
  while (t.charCodeAt(k) === 35 && k - i < 7) k++;
  const level = k - i;
  if (level < 1 || level > 6) return null;
  if (k < t.length && t.charCodeAt(k) !== 32 && t.charCodeAt(k) !== 9) return null;
  let text = t.slice(k).trim();
  let e = text.length;
  while (e > 0 && text.charCodeAt(e - 1) === 35) e--;
  if (e < text.length && (e === 0 || text[e - 1] === ' ' || text[e - 1] === '\t')) text = text.slice(0, e).trimEnd();
  return { level: level as 1 | 2 | 3 | 4 | 5 | 6, text };
}

function isHr(t: string, i: number): boolean {
  const ch = t.charCodeAt(i);
  if (ch !== 45 && ch !== 42 && ch !== 95) return false;
  let cnt = 0;
  for (let k = i; k < t.length; k++) {
    const c = t.charCodeAt(k);
    if (c === ch) cnt++;
    else if (c !== 32 && c !== 9) return false;
  }
  return cnt >= 3;
}

function setextLevel(t: string): 0 | 1 | 2 {
  const [ind, i] = lead(t);
  const ch = t.charCodeAt(i);
  if (ind >= 4 || (ch !== 61 && ch !== 45)) return 0;
  let k = i;
  while (t.charCodeAt(k) === ch) k++;
  return lead(t.slice(k))[1] >= t.length - k ? (ch === 61 ? 1 : 2) : 0;
}

interface Fence {
  ch: number;
  len: number;
  info: string;
}
function fenceOpen(t: string, i: number): Fence | null {
  const ch = t.charCodeAt(i);
  if (ch !== 96 && ch !== 126) return null;
  let k = i;
  while (t.charCodeAt(k) === ch) k++;
  if (k - i < 3) return null;
  const info = t.slice(k).trim();
  return ch === 96 && info.includes('`') ? null : { ch, len: k - i, info };
}
function isFenceClose(t: string, f: Fence): boolean {
  const [ind, i] = lead(t);
  if (ind >= 4 || t.charCodeAt(i) !== f.ch) return false;
  let k = i;
  while (t.charCodeAt(k) === f.ch) k++;
  return k - i >= f.len && lead(t.slice(k))[1] >= t.length - k;
}
function fenceNext(f: Fence | null, t: string): Fence | null {
  if (f) return isFenceClose(t, f) ? null : f;
  const [ind, i] = lead(t);
  return ind < 4 ? fenceOpen(t, i) : null;
}

interface Marker {
  ordered: boolean;
  ch: string;
  num: number;
  empty: boolean;
  content: number;
  at: number;
  col: number;
}
function marker(t: string, ind: number, i: number): Marker | null {
  const c = t.charCodeAt(i);
  let k = i,
    ordered = false,
    num = 0,
    ch = '';
  if (c === 45 || c === 43 || c === 42) {
    ch = t[i]!;
    k = i + 1;
  } else if (c >= 48 && c <= 57) {
    while (k < t.length && t.charCodeAt(k) >= 48 && t.charCodeAt(k) <= 57 && k - i < 10) k++;
    const d = t[k];
    if (k - i > 9 || (d !== '.' && d !== ')')) return null;
    ordered = true;
    num = parseInt(t.slice(i, k), 10);
    ch = d;
    k++;
  } else return null;
  const nx = t.charCodeAt(k);
  if (k < t.length && nx !== 32 && nx !== 9) return null;
  const col = ind + (k - i);
  let cc = col,
    j = k;
  while (j < t.length) {
    const x = t.charCodeAt(j);
    if (x === 32) cc++;
    else if (x === 9) cc += 4 - (cc % 4);
    else break;
    j++;
  }
  const empty = j >= t.length;
  return { ordered, ch, num, empty, content: empty || cc - col >= 5 ? col + 1 : cc, at: k, col };
}
const markerLine = (t: string): Marker | null => {
  const [ind, i] = lead(t);
  return ind < 4 ? marker(t, ind, i) : null;
};

function startsBlock(t: string, depth: number): boolean {
  const [ind, i] = lead(t);
  if (ind >= 4 || i >= t.length) return false;
  const c = t.charCodeAt(i);
  if ((c === 35 && atx(t, i)) || isHr(t, i) || fenceOpen(t, i)) return true;
  if (depth >= MAX_DEPTH) return false;
  if (c === 62) return true;
  const m = marker(t, ind, i);
  return !!m && !m.empty && (!m.ordered || m.num === 1);
}
function lazyOk(prev: string): boolean {
  const [ind, i] = lead(prev);
  if (i >= prev.length) return false;
  if (ind >= 4) return true;
  const c = prev.charCodeAt(i);
  return !(c === 35 && atx(prev, i)) && !isHr(prev, i) && !fenceOpen(prev, i) && !(c === 96 || c === 126);
}

function splitCells(row: string): string[] {
  const s = row.trim();
  const cells: string[] = [];
  let cur = '',
    i = s.charCodeAt(0) === 124 ? 1 : 0,
    ended = false;
  for (; i < s.length; i++) {
    const c = s.charCodeAt(i);
    ended = false;
    if (c === 92 && i + 1 < s.length) {
      const d = s[i + 1]!;
      cur += d === '|' ? '|' : '\\' + d;
      i++;
    } else if (c === 124) {
      cells.push(cur);
      cur = '';
      ended = true;
    } else cur += s[i];
  }
  if (!ended) cells.push(cur);
  return cells;
}
function delimAlign(cells: string[]): Align[] | null {
  const out: Align[] = [];
  for (const raw of cells) {
    const c = raw.trim();
    const l = c.startsWith(':'),
      r = c.endsWith(':') && c.length > 1;
    const dashes = c.slice(l ? 1 : 0, r ? -1 : undefined);
    if (!dashes || dashes.replace(/-/g, '') !== '') return null;
    out.push(l && r ? 'center' : r ? 'right' : l ? 'left' : null);
  }
  return out.length ? out : null;
}
function tableAt(lines: Line[], i: number, depth: number): { block: Block; next: number } | null {
  const H = lines[i]!,
    D = lines[i + 1];
  if (!D || !H.t.includes('|') || lead(H.t)[0] >= 4 || lead(D.t)[0] >= 4) return null;
  const head = splitCells(H.t);
  const align = delimAlign(splitCells(D.t));
  if (!align || align.length !== head.length || (head.length === 1 && !D.t.includes('|'))) return null;
  const rows: Inline[][][] = [];
  let j = i + 2;
  for (; j < lines.length; j++) {
    const R = lines[j]!;
    if (isBlank(R.t) || startsBlock(R.t, depth)) break;
    const cells = splitCells(R.t);
    rows.push(align.map((_, k) => parseInline((cells[k] ?? '').trim())));
  }
  return {
    block: { t: 'table', align, head: head.map((c) => parseInline(c.trim())), rows, s: H.o, e: lines[j - 1]!.end },
    next: j,
  };
}

function parseBlocks(lines: Line[], depth: number): { blocks: Block[]; loose: boolean } {
  const out: Block[] = [];
  const n = lines.length;
  let loose = false,
    gap = false,
    i = 0;
  const push = (b: Block): void => {
    if (gap && out.length) loose = true;
    gap = false;
    out.push(b);
  };
  while (i < n) {
    const L = lines[i]!;
    const [ind, k] = lead(L.t);
    if (k >= L.t.length) {
      gap = true;
      i++;
      continue;
    }
    if (ind >= 4) {
      let last = i,
        j = i;
      for (; j < n; j++) {
        const [mi, mk] = lead(lines[j]!.t);
        if (mk >= lines[j]!.t.length) continue;
        if (mi < 4) break;
        last = j;
      }
      const v = lines
        .slice(i, last + 1)
        .map((M) => stripIndent(M, 4).t)
        .join('\n');
      push({ t: 'code', lang: '', v, s: L.o, e: lines[last]!.end });
      i = last + 1;
      continue;
    }
    const c = L.t.charCodeAt(k);
    const f = c === 96 || c === 126 ? fenceOpen(L.t, k) : null;
    if (f) {
      const body: string[] = [];
      let j = i + 1,
        closed = false;
      for (; j < n; j++) {
        if (isFenceClose(lines[j]!.t, f)) {
          closed = true;
          j++;
          break;
        }
        body.push(stripIndent(lines[j]!, ind).t);
      }
      if (!closed) while (body.length && isBlank(body[body.length - 1]!)) body.pop();
      const e = closed ? lines[j - 1]!.end : lines[i + body.length]!.end;
      const sp = f.info.search(/\s/);
      push({ t: 'code', lang: sp < 0 ? f.info : f.info.slice(0, sp), v: body.join('\n'), s: L.o, e });
      i = closed ? j : i + body.length + 1;
      continue;
    }
    const h = c === 35 ? atx(L.t, k) : null;
    if (h) {
      push({ t: 'heading', level: h.level, c: parseInline(h.text), s: L.o, e: L.end });
      i++;
      continue;
    }
    if (isHr(L.t, k)) {
      push({ t: 'hr', s: L.o, e: L.end });
      i++;
      continue;
    }
    if (depth < MAX_DEPTH && c === 62) {
      const inner: Line[] = [];
      let fence: Fence | null = null,
        j = i;
      for (; j < n; j++) {
        const M = lines[j]!;
        const [mi, mk] = lead(M.t);
        if (mi < 4 && M.t.charCodeAt(mk) === 62) {
          const nx = M.t.charCodeAt(mk + 1);
          const S = strip(M, mk + 1, mi + 1, mi + 1 + (nx === 32 || nx === 9 ? 1 : 0));
          inner.push(S);
          fence = fenceNext(fence, S.t);
        } else if (mk < M.t.length && !fence && lazyOk(inner[inner.length - 1]!.t) && !startsBlock(M.t, depth)) {
          inner.push({ t: M.t.slice(mk), o: M.o + mk, end: M.end });
        } else break;
      }
      push({ t: 'quote', c: parseBlocks(inner, depth + 1).blocks, s: L.o, e: lines[j - 1]!.end });
      i = j;
      continue;
    }
    const m0 = depth < MAX_DEPTH ? marker(L.t, ind, k) : null;
    if (m0) {
      const r = parseList(lines, i, m0, depth);
      push(r.block);
      i = r.next;
      continue;
    }
    const tb = tableAt(lines, i, depth);
    if (tb) {
      push(tb.block);
      i = tb.next;
      continue;
    }
    let j = i + 1,
      setext = 0;
    for (; j < n; j++) {
      const M = lines[j]!;
      if (isBlank(M.t)) break;
      const sl = setextLevel(M.t);
      if (sl) {
        setext = sl;
        break;
      }
      if (startsBlock(M.t, depth) || (M.t.includes('|') && tableAt(lines, j, depth))) break;
    }
    const text = lines
      .slice(i, j)
      .map((M) => M.t.trimStart())
      .join('\n')
      .trimEnd();
    if (setext) {
      push({ t: 'heading', level: setext as 1 | 2, c: parseInline(text), s: L.o, e: lines[j]!.end });
      i = j + 1;
    } else {
      push({ t: 'para', c: parseInline(text), s: L.o, e: lines[j - 1]!.end });
      i = j;
    }
  }
  return { blocks: out, loose };
}

function parseList(lines: Line[], i: number, first: Marker, depth: number): { block: Block; next: number } {
  const n = lines.length;
  const items: ListItem[] = [];
  const s = lines[i]!.o;
  let loose = false,
    j = i,
    lastNb = i;
  while (j < n) {
    const L = lines[j]!;
    const [ind, k] = lead(L.t);
    const m = ind < 4 ? marker(L.t, ind, k) : null;
    if (!m || m.ordered !== first.ordered || m.ch !== first.ch || isHr(L.t, k)) break;
    const itemLines: Line[] = [strip(L, m.at, m.col, m.content)];
    let fence: Fence | null = fenceNext(null, itemLines[0]!.t);
    let q = j + 1;
    lastNb = j;
    while (q < n) {
      const M = lines[q]!;
      if (isBlank(M.t)) {
        let r = q;
        while (r < n && isBlank(lines[r]!.t)) r++;
        if (r >= n || (itemLines.length === 1 && isBlank(itemLines[0]!.t)) || lead(lines[r]!.t)[0] < m.content) break;
        for (; q < r; q++) itemLines.push(stripIndent(lines[q]!, m.content));
        continue;
      }
      let S: Line;
      if (lead(M.t)[0] >= m.content) S = stripIndent(M, m.content);
      else if (!fence && !markerLine(M.t) && lazyOk(itemLines[itemLines.length - 1]!.t) && !startsBlock(M.t, depth))
        S = { t: M.t.trimStart(), o: M.o + lead(M.t)[1], end: M.end };
      else break;
      itemLines.push(S);
      fence = fenceNext(fence, S.t);
      lastNb = q;
      q++;
    }
    let checked: boolean | null = null;
    const head = itemLines[0]!;
    const [hi, hk] = lead(head.t);
    const tm = /^\[([ xX])\](?:[ \t]|$)/.exec(head.t.slice(hk));
    if (hi < 4 && tm) {
      checked = tm[1] !== ' ';
      itemLines[0] = strip(head, hk + 3, hi + 3, hi + 4);
    }
    const r = parseBlocks(itemLines, depth + 1);
    if (r.loose) loose = true;
    items.push({ checked, c: r.blocks });
    j = q;
    let b = j;
    while (b < n && isBlank(lines[b]!.t)) b++;
    const nm = b < n ? markerLine(lines[b]!.t) : null;
    if (nm && nm.ordered === first.ordered && nm.ch === first.ch && !isHr(lines[b]!.t, lead(lines[b]!.t)[1])) {
      if (b > j) loose = true;
      j = b;
    } else break;
  }
  return {
    block: {
      t: 'list',
      ordered: first.ordered,
      start: first.ordered ? first.num : 1,
      tight: !loose,
      items,
      s,
      e: lines[lastNb]!.end,
    },
    next: lastNb + 1,
  };
}

export function parseMd(src: string): Block[] {
  return parseBlocks(splitLines(src), 0).blocks;
}

interface Tk {
  p: Tk | null;
  n: Tk | null;
  node: Inline | null;
  ch: string;
  cnt: number;
  orig: number;
  open: boolean;
  close: boolean;
  h: number;
  dp: Tk | null;
  dn: Tk | null;
  base: Tk | null;
}
const tk = (node: Inline | null = null, h = 0, ch = '', cnt = 0): Tk => ({
  p: null,
  n: null,
  node,
  ch,
  cnt,
  orig: cnt,
  open: false,
  close: false,
  h,
  dp: null,
  dn: null,
  base: null,
});

const RE_WS = /\s/;
const RE_PUNCT = /[\p{P}\p{S}]/u;
const RE_CJK = /[\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/;
function charBefore(s: string, i: number): string {
  if (i <= 0) return ' ';
  const lo = s.charCodeAt(i - 1);
  return lo >= 0xdc00 && lo <= 0xdfff && i >= 2 ? s.slice(i - 2, i) : s[i - 1]!;
}
function charAt(s: string, i: number): string {
  if (i >= s.length) return ' ';
  const hi = s.charCodeAt(i);
  return hi >= 0xd800 && hi <= 0xdbff && i + 1 < s.length ? s.slice(i, i + 2) : s[i]!;
}
function flank(src: string, i: number, len: number, ch: string): [boolean, boolean] {
  const b = charBefore(src, i),
    a = charAt(src, i + len);
  const wb = RE_WS.test(b),
    wa = RE_WS.test(a);
  const pb = RE_PUNCT.test(b),
    pa = RE_PUNCT.test(a);
  const cb = ch === '*' && RE_CJK.test(b),
    ca = ch === '*' && RE_CJK.test(a);
  const left = !wa && (!pa || wb || pb || cb);
  const right = !wb && (!pb || wa || pa || ca);
  return ch === '_' ? [left && (!right || pb), right && (!left || pa)] : [left, right];
}

const isAsciiPunct = (c: number): boolean =>
  (c >= 33 && c <= 47) || (c >= 58 && c <= 64) || (c >= 91 && c <= 96) || (c >= 123 && c <= 126);
const RE_URI = /^[A-Za-z][A-Za-z0-9+.-]{1,31}:[^\s<>]*$/;
const RE_MAIL =
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/;

function plain(c: Inline[]): string {
  let s = '';
  for (const x of c)
    s += x.t === 'text' || x.t === 'code' ? x.v : x.t === 'br' ? ' ' : x.t === 'image' ? x.alt : plain(x.c);
  return s;
}

function parseTail(src: string, p: number): { href: string; title?: string; end: number } | null {
  const n = src.length;
  const ws = (i: number): number => {
    while (i < n && (src.charCodeAt(i) === 32 || src.charCodeAt(i) === 9 || src.charCodeAt(i) === 10)) i++;
    return i;
  };
  if (src.charCodeAt(p) !== 40) return null;
  let i = ws(p + 1);
  let raw: string;
  if (src.charCodeAt(i) === 60) {
    let j = i + 1;
    while (j < n && j - i < MAX_DEST) {
      const c = src.charCodeAt(j);
      if (c === 62 || c === 10 || c === 60) break;
      j += c === 92 ? 2 : 1;
    }
    if (src.charCodeAt(j) !== 62) return null;
    raw = src.slice(i + 1, j);
    i = j + 1;
  } else {
    let j = i,
      depth = 0;
    while (j < n && j - i < MAX_DEST) {
      const c = src.charCodeAt(j);
      if (c <= 32 || c === 127) break;
      if (c === 92 && isAsciiPunct(src.charCodeAt(j + 1))) j++;
      else if (c === 40) {
        if (++depth > 32) return null;
      } else if (c === 41) {
        if (depth === 0) break;
        depth--;
      }
      j++;
    }
    if (depth !== 0 || j - i >= MAX_DEST) return null;
    raw = src.slice(i, j);
    i = j;
  }
  const href = unescape(raw);
  const t0 = ws(i);
  let title: string | undefined;
  const q = src[t0];
  if (t0 > i && (q === '"' || q === "'" || q === '(')) {
    const close = q === '(' ? ')' : q;
    let j = t0 + 1;
    while (j < n && j - t0 < MAX_TITLE && src[j] !== close) {
      if (q === '(' && src[j] === '(') return null;
      j += src.charCodeAt(j) === 92 ? 2 : 1;
    }
    if (src[j] !== close) return null;
    title = unescape(src.slice(t0 + 1, j));
    i = ws(j + 1);
  } else i = t0;
  if (src.charCodeAt(i) !== 41) return null;
  return title === undefined ? { href, end: i + 1 } : { href, title, end: i + 1 };
}

export function parseInline(src: string): Inline[] {
  const n = src.length;
  const root = tk();
  let tail = root;
  const dRoot = tk();
  let dTail = dRoot;
  const brackets: Tk[] = [];
  let inactiveUpTo = 0,
    linkOpen = 0,
    buf = '',
    ticks: Map<number, number[]> | null = null;

  const append = (t: Tk): void => {
    t.p = tail;
    tail.n = t;
    tail = t;
  };
  const flush = (): void => {
    if (buf) {
      append(tk({ t: 'text', v: buf }));
      buf = '';
    }
  };
  const unlink = (x: Tk): void => {
    x.p!.n = x.n;
    if (x.n) x.n.p = x.p;
    else tail = x.p!;
  };
  const dRemove = (x: Tk): void => {
    x.dp!.dn = x.dn;
    if (x.dn) x.dn.dp = x.dp;
    else dTail = x.dp!;
  };
  const collect = (from: Tk | null, stop: Tk | null): { c: Inline[]; h: number } => {
    const c: Inline[] = [];
    let h = 0;
    for (let x = from; x && x !== stop; x = x.n) {
      const v = x.node ? x.node : x.cnt > 0 ? ({ t: 'text', v: x.ch.repeat(x.cnt) } as const) : null;
      if (!v) continue;
      const last = c[c.length - 1];
      if (v.t === 'text' && last && last.t === 'text') last.v += v.v;
      else c.push(v.t === 'text' ? { t: 'text', v: v.v } : v);
      if (x.h > h) h = x.h;
    }
    return { c, h };
  };

  const capped = (r: { c: Inline[]; h: number }): { c: Inline[]; h: number } =>
    r.h + 1 > MAX_DEPTH ? { c: [{ t: 'text', v: plain(r.c) }], h: 0 } : r;

  const processEmphasis = (base: Tk): void => {
    const bottoms = new Map<string, Tk>();
    let cur = base.dn;
    while (cur) {
      if (!cur.close) {
        cur = cur.dn;
        continue;
      }
      const tilde = cur.ch === '~';
      const key = cur.ch + (cur.open ? 1 : 0) + (tilde ? 0 : cur.orig % 3);
      const bottom = bottoms.get(key) ?? base;
      let op = cur.dp,
        found: Tk | null = null;
      while (op && op !== bottom && op !== base) {
        if (
          op.ch === cur.ch &&
          op.open &&
          (tilde ||
            !((op.close || cur.open) && (op.orig + cur.orig) % 3 === 0 && !(op.orig % 3 === 0 && cur.orig % 3 === 0)))
        ) {
          found = op;
          break;
        }
        op = op.dp;
      }
      if (found) {
        const { c, h } = capped(collect(found.n, cur));
        const use = tilde || (found.cnt >= 2 && cur.cnt >= 2) ? 2 : 1;
        const node: Inline = tilde ? { t: 'del', c } : { t: use === 2 ? 'strong' : 'em', c };
        const T = tk(node, h + 1);
        T.p = found;
        T.n = cur;
        found.n = T;
        cur.p = T;
        found.cnt -= use;
        cur.cnt -= use;
        found.dn = cur;
        cur.dp = found;
        if (found.cnt === 0) {
          unlink(found);
          dRemove(found);
        }
        if (cur.cnt === 0) {
          const nx: Tk | null = cur.dn;
          unlink(cur);
          dRemove(cur);
          cur = nx;
        }
        continue;
      }
      if (!cur) break;
      bottoms.set(key, cur.dp!);
      const nx: Tk | null = cur.dn;
      if (!cur.open) dRemove(cur);
      cur = nx;
    }
    base.dn = null;
    dTail = base;
  };

  const tickRuns = (): Map<number, number[]> => {
    const m = new Map<number, number[]>();
    for (let k = 0; k < n;) {
      if (src.charCodeAt(k) !== 96) {
        k++;
        continue;
      }
      let e = k;
      while (src.charCodeAt(e) === 96) e++;
      const arr = m.get(e - k);
      if (arr) arr.push(k);
      else m.set(e - k, [k]);
      k = e;
    }
    return m;
  };
  const findTick = (from: number, len: number): number => {
    const arr = (ticks ??= tickRuns()).get(len);
    if (!arr) return -1;
    let lo = 0,
      hi = arr.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (arr[mid]! < from) lo = mid + 1;
      else hi = mid;
    }
    return lo < arr.length ? arr[lo]! : -1;
  };

  const urlEnd = (i: number): number => {
    let j = i;
    while (j < n) {
      const c = src.charCodeAt(j);
      if (c <= 32 || c === 60 || c >= 0x2e80) break;
      j++;
    }
    for (;;) {
      const c = src[j - 1];
      if (c && '?!.,:*_~\'";'.includes(c)) j--;
      else if (c === ')' || c === ']') {
        const o = c === ')' ? '(' : '[';
        let bal = 0;
        for (let k = i; k < j; k++) {
          if (src[k] === o) bal++;
          else if (src[k] === c) bal--;
        }
        if (bal < 0) j--;
        else break;
      } else break;
    }
    return j;
  };

  let i = 0;
  while (i < n) {
    const c = src.charCodeAt(i);
    if (c === 92) {
      const d = src.charCodeAt(i + 1);
      if (d === 10) {
        flush();
        append(tk({ t: 'br' }));
        i += 2;
        while (src.charCodeAt(i) === 32 || src.charCodeAt(i) === 9) i++;
      } else if (isAsciiPunct(d)) {
        buf += src[i + 1];
        i += 2;
      } else {
        buf += '\\';
        i++;
      }
    } else if (c === 96) {
      let j = i;
      while (src.charCodeAt(j) === 96) j++;
      const len = j - i;
      const close = findTick(j, len);
      if (close < 0) {
        buf += src.slice(i, j);
        i = j;
        continue;
      }
      let v = src.slice(j, close).replace(/\n/g, ' ');
      if (v.length >= 2 && v[0] === ' ' && v[v.length - 1] === ' ' && /[^ ]/.test(v)) v = v.slice(1, -1);
      flush();
      append(tk({ t: 'code', v }));
      i = close + len;
    } else if (c === 42 || c === 95 || c === 126) {
      let j = i;
      while (src.charCodeAt(j) === c) j++;
      const len = j - i,
        ch = src[i]!;
      const [open, close] = c === 126 && len !== 2 ? [false, false] : flank(src, i, len, ch);
      if (open || close) {
        flush();
        const t = tk(null, 0, ch, len);
        t.open = open;
        t.close = close;
        append(t);
        t.dp = dTail;
        dTail.dn = t;
        dTail = t;
      } else buf += src.slice(i, j);
      i = j;
    } else if (c === 91 || (c === 33 && src.charCodeAt(i + 1) === 91)) {
      flush();
      const img = c === 33;
      const t = tk(null, 0, img ? '![' : '[', 1);
      t.base = dTail;
      append(t);
      brackets.push(t);
      if (!img) linkOpen++;
      i += img ? 2 : 1;
    } else if (c === 93) {
      const op = brackets.pop();
      if (!op) {
        buf += ']';
        i++;
        continue;
      }
      const isLink = op.ch === '[';
      const dead = isLink && brackets.length < inactiveUpTo;
      if (inactiveUpTo > brackets.length) inactiveUpTo = brackets.length;
      if (isLink) linkOpen--;
      const tail0 = dead ? null : parseTail(src, i + 1);
      if (!tail0) {
        buf += ']';
        i++;
        continue;
      }
      flush();
      processEmphasis(op.base!);
      const { c: kids, h } = capped(collect(op.n, null));
      const node: Inline = isLink
        ? { t: 'link', href: tail0.href, c: kids }
        : { t: 'image', src: tail0.href, alt: plain(kids) };
      if (tail0.title !== undefined) node.title = tail0.title;
      const T = tk(node, h + 1);
      T.p = op.p;
      op.p!.n = T;
      tail = T;
      if (isLink) inactiveUpTo = brackets.length;
      i = tail0.end;
    } else if (c === 60) {
      let j = i + 1;
      while (j < n && j - i < MAX_DEST) {
        const x = src.charCodeAt(j);
        if (x === 62 || x <= 32 || x === 60) break;
        j++;
      }
      const body = src.charCodeAt(j) === 62 ? src.slice(i + 1, j) : '';
      const href = linkOpen > 0 || !body ? '' : RE_URI.test(body) ? body : RE_MAIL.test(body) ? 'mailto:' + body : '';
      if (href) {
        flush();
        append(tk({ t: 'link', href, c: [{ t: 'text', v: body }] }, 1));
        i = j + 1;
      } else {
        buf += '<';
        i++;
      }
    } else if (c === 10) {
      let e = buf.length;
      while (e > 0 && buf.charCodeAt(e - 1) === 32) e--;
      const hard = buf.length - e >= 2;
      buf = buf.slice(0, e);
      if (hard) {
        flush();
        append(tk({ t: 'br' }));
      } else buf += '\n';
      i++;
      while (src.charCodeAt(i) === 32 || src.charCodeAt(i) === 9) i++;
    } else if (
      c === 104 &&
      linkOpen === 0 &&
      /^https?:\/\/[A-Za-z0-9]/.test(src.slice(i, i + 9)) &&
      !/[A-Za-z0-9]/.test(charBefore(src, i))
    ) {
      const j = urlEnd(i);
      const href = src.slice(i, j);
      flush();
      append(tk({ t: 'link', href, c: [{ t: 'text', v: href }] }, 1));
      i = j;
    } else {
      let j = i + 1;
      while (j < n && !'\\`*_~[]!<\nh'.includes(src[j]!)) j++;
      buf += src.slice(i, j);
      i = j;
    }
  }
  flush();
  processEmphasis(dRoot);
  return collect(root.n, null).c;
}
