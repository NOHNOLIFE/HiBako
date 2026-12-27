import type { PageName, PageRef, VirtualBook, VirtualPage } from '../types/model.ts';
import { fullOf, COPY } from './virtual.ts';
import type { ReorderAt } from './virtual.ts';

export type VirtualRecord = Omit<VirtualBook, 'order' | 'parked'> & { order?: never; parked?: never };
export function virtualRecord(book: VirtualBook): VirtualRecord {
  const { order, parked, ...rest } = book;
  return { ...rest, ordered: 'manual', pages: fullOf(book) };
}
export type VirtualEdit =
  | { kind: 'insert'; pages: VirtualPage[]; before: PageName[] }
  | { kind: 'move'; names: PageName[]; before: PageName[] }
  | { kind: 'remove'; names: PageName[] }
  | { kind: 'patch'; name: PageName; a?: number; b?: number }
  | { kind: 'remap'; refs: [PageName, PageRef][] };

export function placement(book: VirtualBook, at: ReorderAt, moving: readonly PageName[] = []): PageName[] {
  if (at === 'end') return [];
  const skip = new Set(moving),
    full = fullOf(book);
  if (at === 'start') return full.filter((p) => !skip.has(p.name)).map((p) => p.name);
  const anchor = book.pages.slice(Math.max(0, at)).find((p) => !skip.has(p.name));
  return anchor
    ? full
        .slice(full.indexOf(anchor))
        .filter((p) => !skip.has(p.name))
        .map((p) => p.name)
    : [];
}
export function moveEdit(book: VirtualBook, names: readonly PageName[], at: ReorderAt): VirtualEdit {
  const set = new Set(names);
  return {
    kind: 'move',
    names: fullOf(book)
      .filter((p) => set.has(p.name))
      .map((p) => p.name),
    before: placement(book, at, names),
  };
}
export function validRange(a?: number, b?: number): boolean {
  return (
    (a === undefined || (Number.isFinite(a) && a >= 0)) && (b === undefined || (Number.isFinite(b) && b > (a ?? 0)))
  );
}
export function replay(full: readonly VirtualPage[], edits: readonly VirtualEdit[]): VirtualPage[] {
  let pages = [...full];
  for (const edit of edits) {
    if (edit.kind === 'remap') {
      const refs = new Map(edit.refs);
      pages = pages.map((p) => (refs.has(p.name) ? { ...p, ref: refs.get(p.name)! } : p));
      continue;
    }
    if (edit.kind === 'patch') {
      const i = pages.findIndex((p) => p.name === edit.name);
      if (i < 0) continue;
      const old = pages[i];
      if (!validRange(edit.a, edit.b)) throw new RangeError('invalid virtual range');
      const { a, b, ...p } = old;
      pages[i] = { ...p, ...(edit.a && { a: edit.a }), ...(edit.b && { b: edit.b }) };
      continue;
    }
    if (edit.kind === 'remove') {
      const gone = new Set(edit.names);
      pages = pages.filter((p) => !gone.has(p.name));
      continue;
    }
    const byName = new Map(pages.map((p) => [p.name, p])),
      block: VirtualPage[] = [];
    if (edit.kind === 'insert') {
      for (const p of edit.pages)
        if (!byName.has(p.name)) {
          if (!validRange(p.a, p.b)) throw new RangeError('invalid virtual range');
          byName.set(p.name, p);
          block.push(p);
        }
    } else {
      for (const name of edit.names) {
        const p = byName.get(name);
        if (p) {
          block.push(p);
          byName.delete(name);
        }
      }
      pages = [...byName.values()];
    }
    const anchor = edit.before.find((n) => byName.has(n)),
      i = anchor ? pages.findIndex((p) => p.name === anchor) : -1;
    pages = i < 0 ? pages.concat(block) : pages.slice(0, i).concat(block, pages.slice(i));
  }
  return pages;
}
export function originsOf(edits: readonly VirtualEdit[]): Set<string> {
  const ids = new Set<string>();
  for (const e of edits) {
    if (e.kind === 'insert') for (const p of e.pages) ids.add(p.ref.book);
    if (e.kind === 'remap') for (const [, ref] of e.refs) ids.add(ref.book);
  }
  return ids;
}
export type GoneRef = (ref: VirtualPage['ref']) => boolean;
export function pagesOf(book: VirtualBook, gone: GoneRef): PageName[] {
  return fullOf(book)
    .filter((p) => gone(p.ref))
    .map((p) => p.name);
}

export type Measurements = Map<string, Partial<VirtualPage>>;
export function measured(pages: readonly VirtualPage[]): Measurements {
  const out: Measurements = new Map();
  for (const p of pages) {
    const values = Object.fromEntries(COPY.filter((k) => p[k] !== undefined).map((k) => [k, p[k]]));
    if (Object.keys(values).length) out.set(p.name, values);
  }
  return out;
}
export function withMeasures(pages: VirtualPage[], mine: readonly VirtualPage[], base: Measurements): VirtualPage[] {
  const local = new Map(mine.map((p) => [p.name, p]));
  return pages.map((p) => {
    const m = local.get(p.name),
      was = base.get(p.name);
    if (!m || (p.ref && (p.ref.book !== m.ref?.book || p.ref.page !== m.ref?.page))) return p;
    let out = p;
    for (const k of COPY)
      if (m[k] !== was?.[k] && m[k] !== p[k]) {
        if (out === p) out = { ...p };
        if (m[k] === undefined) delete out[k];
        else Object.assign(out, { [k]: m[k] });
      }
    return out;
  });
}
