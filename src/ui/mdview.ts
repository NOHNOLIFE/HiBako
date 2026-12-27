import { hrefScheme, isSafeHref, parseInline, parseMd } from '../core/md.ts';
import type { Align, Block, Inline } from '../core/md.ts';

export interface MdOptions {
  images?: boolean;
  linkOk?: (href: string) => boolean;
}

interface Policy {
  images: boolean;
  link: (href: string) => boolean;
  image: (src: string) => boolean;
}

const SCRIPTY = new Set(['javascript', 'vbscript', 'data']);

function policy(opts?: MdOptions): Policy {
  const ok = opts?.linkOk ?? isSafeHref;
  return {
    images: opts?.images === true,
    link: (href) => ok(href) && !SCRIPTY.has(hrefScheme(href)),
    image: (src) => ok(src) && hrefScheme(src) !== 'javascript' && hrefScheme(src) !== 'vbscript',
  };
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  return e;
}

function anchor(href: string, title: string | undefined): HTMLAnchorElement {
  const a = el('a', 'md-a');
  a.setAttribute('href', href);
  if (!href.startsWith('#')) {
    a.setAttribute('target', '_blank');
    a.setAttribute('rel', 'noopener noreferrer');
  }
  if (title) a.setAttribute('data-tip', title);
  return a;
}

function emitInline(parent: ParentNode, list: Inline[], p: Policy): void {
  for (const n of list) {
    switch (n.t) {
      case 'text':
        parent.append(n.v);
        break;
      case 'code': {
        const c = el('code', 'md-ic');
        c.textContent = n.v;
        parent.append(c);
        break;
      }
      case 'br':
        parent.append(document.createElement('br'));
        break;
      case 'em':
      case 'strong':
      case 'del': {
        const e = el(n.t, 'md-' + n.t);
        emitInline(e, n.c, p);
        parent.append(e);
        break;
      }
      case 'link':
        if (p.link(n.href)) {
          const a = anchor(n.href, n.title);
          emitInline(a, n.c, p);
          parent.append(a);
        } else emitInline(parent, n.c, p);
        break;
      case 'image':
        if (p.images && p.image(n.src)) {
          const img = el('img', 'md-img');
          img.setAttribute('src', n.src);
          img.setAttribute('alt', n.alt);
          if (n.title) img.setAttribute('data-tip', n.title);
          img.setAttribute('loading', 'lazy');
          img.setAttribute('decoding', 'async');
          img.setAttribute('referrerpolicy', 'no-referrer');
          parent.append(img);
        } else if (p.link(n.src)) {
          const a = anchor(n.src, n.title);
          a.append(n.alt || n.src);
          parent.append(a);
        } else parent.append(n.alt);
        break;
    }
  }
}

function cell(tag: 'th' | 'td', c: Inline[], align: Align, p: Policy): HTMLTableCellElement {
  const e = el(tag, align ? 'md-cell md-' + align : 'md-cell');
  emitInline(e, c, p);
  return e;
}

function makeBlock(b: Block, p: Policy): HTMLElement {
  switch (b.t) {
    case 'heading': {
      const h = el(('h' + b.level) as 'h1', 'md-h md-h' + b.level);
      emitInline(h, b.c, p);
      return h;
    }
    case 'para': {
      const e = el('p', 'md-p');
      emitInline(e, b.c, p);
      return e;
    }
    case 'quote': {
      const q = el('blockquote', 'md-quote');
      for (const x of b.c) q.append(makeBlock(x, p));
      return q;
    }
    case 'list': {
      const l = el(b.ordered ? 'ol' : 'ul', b.tight ? 'md-list md-tight' : 'md-list');
      if (b.ordered && b.start !== 1) l.setAttribute('start', String(b.start));
      for (const it of b.items) {
        const li = el('li', it.checked === null ? 'md-li' : 'md-li md-task');
        if (it.checked !== null) {
          const box = el('input', 'md-check');
          box.setAttribute('type', 'checkbox');
          box.setAttribute('disabled', '');
          if (it.checked) box.setAttribute('checked', '');
          li.append(box);
        }
        for (const x of it.c) {
          if (b.tight && x.t === 'para') emitInline(li, x.c, p);
          else li.append(makeBlock(x, p));
        }
        l.append(li);
      }
      return l;
    }
    case 'code': {
      const pre = el('pre', 'md-pre');
      const code = el('code', 'md-code');
      if (b.lang) code.setAttribute('data-lang', b.lang);
      code.textContent = b.v;
      pre.append(code);
      return pre;
    }
    case 'hr':
      return el('hr', 'md-hr');
    case 'table': {
      const wrap = el('div', 'md-tablewrap');
      const table = el('table', 'md-table');
      const head = el('thead', 'md-thead');
      const hr = el('tr', 'md-tr');
      b.head.forEach((c, i) => hr.append(cell('th', c, b.align[i] ?? null, p)));
      head.append(hr);
      table.append(head);
      const body = el('tbody', 'md-tbody');
      for (const r of b.rows) {
        const tr = el('tr', 'md-tr');
        r.forEach((c, i) => tr.append(cell('td', c, b.align[i] ?? null, p)));
        body.append(tr);
      }
      table.append(body);
      wrap.append(table);
      return wrap;
    }
  }
}

export function renderBlocks(blocks: Block[], opts?: MdOptions): DocumentFragment {
  const p = policy(opts);
  const frag = document.createDocumentFragment();
  for (const b of blocks) {
    const e = makeBlock(b, p);
    e.setAttribute('data-s', String(b.s));
    e.setAttribute('data-e', String(b.e));
    frag.append(e);
  }
  return frag;
}

export function renderMd(src: string, opts?: MdOptions): DocumentFragment {
  return renderBlocks(parseMd(src), opts);
}

export function renderInline(src: string, opts?: MdOptions): DocumentFragment {
  const frag = document.createDocumentFragment();
  emitInline(frag, parseInline(src), policy(opts));
  return frag;
}
