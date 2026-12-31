import type { BookBase, Source } from '../types/model.ts';
import { COPY } from './virtual.ts';
import type { CopyPageKey } from './virtual.ts';

type Rec = object;
const at = (rec: Rec, k: string): unknown => (rec as Record<string, unknown>)[k];
export interface Print {
  l: number;
  s: number;
  v?: unknown[];
  e?: Map<string | number, Print>;
}
export type Base = Map<string, Print>;
type Entry = Record<string, unknown>;
const ids = new WeakMap<object, number>();
let seq = 0,
  a = 0,
  b = 0,
  sid = 0;
const plain = (v: object) => {
  const p = Object.getPrototypeOf(v);
  return p === Object.prototype || p === null;
};
export function copyFields<T>(value: T): T {
  if (Array.isArray(value)) return value.map(copyFields) as T;
  if (value && typeof value === 'object' && plain(value))
    return Object.fromEntries(Object.entries(value).map(([key, x]) => [key, copyFields(x)])) as T;
  return value;
}
function mix(c: number) {
  a = Math.imul(a ^ c, 2654435761);
  b = Math.imul(b ^ c, 1597334677);
}
function str(s: string) {
  mix(s.length);
  for (let i = 0; i < s.length; i++) mix(s.charCodeAt(i));
}
function walk(v: unknown, omit?: ReadonlySet<string>): void {
  switch (typeof v) {
    case 'string':
      mix(1);
      str(v);
      return;
    case 'number':
      mix(2);
      if (Number.isInteger(v) && Math.abs(v) < 2 ** 31) mix(v | 0);
      else str(String(v));
      return;
    case 'boolean':
      mix(v ? 3 : 4);
      return;
    case 'bigint':
      mix(6);
      str(String(v));
      return;
    case 'undefined':
    case 'function':
    case 'symbol':
      mix(5);
      return;
  }
  if (v === null) {
    mix(7);
    return;
  }
  if (Array.isArray(v)) {
    mix(8);
    mix(v.length);
    for (let i = 0; i < v.length; i++) walk(v[i], omit);
    return;
  }
  if (plain(v as object)) {
    mix(9);
    const pa = a,
      pb = b;
    let sa = 0,
      sb = 0;
    for (const k in v as object) {
      if (omit?.has(k)) continue;
      const x = (v as Record<string, unknown>)[k];
      if (x === undefined) continue;
      a = pa;
      b = pb;
      str(k);
      walk(x);
      sa = (sa + a) | 0;
      sb = (sb + b) | 0;
    }
    a = pa;
    b = pb;
    mix(sa);
    mix(sb);
    return;
  }
  mix(10);
  const o = v as object;
  if (o instanceof Date) str(String(o.getTime()));
  else {
    str(o.constructor?.name ?? '');
    for (const k of ['kind', 'name', 'size', 'type']) {
      const x = at(o, k);
      if (typeof x === 'string' || typeof x === 'number') str(String(x));
    }
  }
  let i = ids.get(o);
  if (i == null) ids.set(o, (i = ++seq));
  sid = (sid + Math.imul(i, 2654435761)) | 0;
}
const pack = (x: number, y: number) => (x >>> 0) * 2097152 + (y >>> 11);
export function print(v: unknown): Print {
  return fingerprint(v);
}
function fingerprint(v: unknown, omit?: ReadonlySet<string>): Print {
  a = 0x811c9dc5;
  b = 0x9e3779b9;
  sid = 0;
  walk(v, omit);
  const l = pack(a, b);
  if (!sid) return { l, s: l };
  mix(sid);
  return { l, s: pack(a, b) };
}
const NONE = print(undefined);
const idOf = (x: Entry) => (x.id ?? x.page ?? x.key) as string | number;
const keyed = (v: unknown): v is Entry[] =>
  Array.isArray(v) &&
  v.every(
    (x) => x && typeof x === 'object' && plain(x) && (typeof idOf(x) === 'string' || typeof idOf(x) === 'number'),
  ) &&
  new Set(v.map(idOf)).size === v.length;
const flat = (v: unknown): v is unknown[] => Array.isArray(v) && v.every((x) => x === null || typeof x !== 'object');
export function field(v: unknown): Print {
  const f = print(v);
  if (Array.isArray(v) && v.length) {
    if (flat(v)) f.v = [...v];
    else if (keyed(v)) f.e = new Map(v.map((x) => [idOf(x), print(x)]));
  }
  return f;
}
export function snap(rec: Rec): Base {
  const m: Base = new Map();
  for (const k of Object.keys(rec)) if (k !== 'id' && at(rec, k) !== undefined) m.set(k, field(at(rec, k)));
  return m;
}
export function refresh(base: Base, rec: Rec, keys: Iterable<string>): void {
  for (const k of keys) {
    if (at(rec, k) === undefined) base.delete(k);
    else base.set(k, field(at(rec, k)));
  }
}
const keysOf = (base: Base, ...recs: Rec[]) =>
  new Set([...base.keys(), ...recs.flatMap((r) => Object.keys(r))].filter((k) => k !== 'id'));
function union(base: unknown[], mine: unknown[], theirs: unknown[]) {
  const was = new Set(base),
    m = new Set(mine),
    t = new Set(theirs);
  return [...theirs.filter((x) => !was.has(x) || m.has(x)), ...mine.filter((x) => !was.has(x) && !t.has(x))];
}
function entries(base: Map<string | number, Print>, mine: Entry[], theirs: Entry[]) {
  const mm = new Map(mine.map((x) => [idOf(x), x])),
    out: Entry[] = [],
    seen = new Set();
  for (const x of theirs) {
    const m = mm.get(idOf(x)),
      was = base.get(idOf(x));
    if (!m) {
      if (!was) out.push(x);
      continue;
    }
    seen.add(idOf(x));
    out.push(!was || print(m).s !== was.s || print(x).l === print(m).l ? m : x);
  }
  for (const m of mine) if (!seen.has(idOf(m)) && !base.has(idOf(m))) out.push(m);
  return out;
}
const STRUCTURE = new Set(['pages', 'parked', 'order']);
const OPTIONAL = new Set(['docPos', 'encPick']);
export interface Merged {
  out: Record<string, unknown>;
  take: string[];
  joined: string[];
  edited: string[];
}
export function merge(base: Base, mine: Rec, theirs: Rec, keys: Iterable<string> = keysOf(base, mine, theirs)): Merged {
  const out: Record<string, unknown> = { ...theirs },
    take: string[] = [],
    joined: string[] = [],
    edited: string[] = [];
  for (const k of keys) {
    const was = base.get(k) ?? NONE,
      m = print(at(mine, k)),
      t = print(at(theirs, k));
    if (m.s === was.s) {
      if (t.l !== was.l) take.push(k);
      continue;
    }
    edited.push(k);
    let v = at(mine, k);
    if (!STRUCTURE.has(k) && t.l !== was.l && t.l !== m.l) {
      let tv = at(theirs, k);
      if (OPTIONAL.has(k)) {
        v ??= [];
        tv ??= [];
      }
      if (flat(v) && flat(tv)) v = union(was.v ?? [], v, tv);
      else if (keyed(v) && keyed(tv)) v = entries(was.e ?? new Map(), v, tv);
      if (v !== at(mine, k)) joined.push(k);
    }
    if (v === undefined) delete out[k];
    else out[k] = v;
  }
  return { out, take, joined, edited };
}
export function changes(base: Base, mine: Rec, theirs: Rec): string[] {
  const out: string[] = [];
  for (const k of keysOf(base, mine, theirs)) {
    const was = base.get(k) ?? NONE;
    if (print(at(mine, k)).s === was.s && print(at(theirs, k)).l !== was.l) out.push(k);
  }
  return out;
}
const measuredKeys = new Set<string>(COPY);
type PageTable = Pick<BookBase, 'sources' | 'pages'>;
const binding = ({ key, path, dir, file, locator }: Source) => [
  key,
  path,
  dir?.name,
  file?.map((f) => f.name),
  locator,
];
export function layout(table: PageTable): Print {
  const pages = fingerprint(table.pages, measuredKeys);
  return {
    l: print([pages.l, table.sources.map(binding)]).l,
    s: print([pages.s, table.sources.map((s) => [binding(s), s.dir, s.file])]).s,
  };
}
export interface PageBasis {
  layout: Print;
  values: Partial<Record<CopyPageKey, unknown[]>>;
}
export function pageBasis(table: PageTable, shape = layout(table)): PageBasis {
  const values: PageBasis['values'] = {};
  for (let i = 0; i < table.pages.length; i++) {
    const p = table.pages[i];
    for (const k of COPY) if (p[k] !== undefined) (values[k] ??= [])[i] = p[k];
  }
  return { layout: shape, values };
}
export function mergePages(
  base: PageBasis,
  local: object,
  remote: PageTable,
  rebound = false,
  shape = layout(local as PageTable),
) {
  const mine = local as PageTable,
    edited = shape.s !== base.layout.s;
  if (edited && (rebound || layout(remote).l !== base.layout.l)) return null;
  if (rebound) return remote.pages;
  const from = edited ? remote.pages : mine.pages,
    to = edited ? mine.pages : remote.pages;
  const left = new Map(mine.sources.map((s) => [s.key, print(binding(s)).l])),
    right = new Map(remote.sources.map((s) => [s.key, print(binding(s)).l]));
  let indices: Map<string, number> | undefined,
    out = to;
  for (let j = 0; j < to.length; j++) {
    const p = to[j];
    if (from[j]?.name !== p.name) indices ??= new Map(from.map((x, i) => [x.name, i]));
    const i = indices ? indices.get(p.name) : j;
    if (i === undefined) continue;
    const m = from[i];
    let next = p;
    for (const k of COPY) {
      const old = base.values[k]?.[i];
      if (m[k] === old || m[k] === p[k] || (edited && p[k] !== old)) continue;
      if (next === p) {
        if (
          left.get(p.src ?? '') !== right.get(p.src ?? '') ||
          fingerprint(p, measuredKeys).l !== fingerprint(m, measuredKeys).l ||
          (p.lastModified !== base.values.lastModified?.[i] && p.lastModified !== m.lastModified) ||
          (p.size !== base.values.size?.[i] && p.size !== m.size)
        )
          break;
        if (out === to) out = to.slice();
        next = out[j] = { ...p };
      }
      if (m[k] === undefined) delete next[k];
      else Reflect.set(next, k, m[k]);
    }
  }
  return out;
}
const PATCH: Record<string, readonly string[]> = { pages: [...COPY, 'subs', 'pbf'], sources: ['odd', 'missing'] };
function patch(old: Record<string, unknown>[], next: Record<string, unknown>[], keys: readonly string[]): boolean {
  if (old.length !== next.length) return false;
  const diff: number[] = [],
    omit = new Set(keys);
  for (let i = 0; i < old.length; i++) {
    if (print(old[i]).l === print(next[i]).l) continue;
    if (fingerprint(old[i], omit).l !== fingerprint(next[i], omit).l) return false;
    diff.push(i);
  }
  for (const i of diff)
    for (const k of keys) {
      if (k === 'missing') continue;
      if (next[i][k] === undefined) delete old[i][k];
      else old[i][k] = next[i][k];
    }
  return true;
}
export function adopt(target: Rec, k: string, value: unknown): void {
  const t = target as Record<string, unknown>,
    old = t[k];
  if (PATCH[k] && Array.isArray(old) && Array.isArray(value) && patch(old, value, PATCH[k])) return;
  if (value === undefined) {
    delete t[k];
    return;
  }
  if (Array.isArray(old) && Array.isArray(value)) {
    const pool = new Map<number, unknown[]>();
    for (const x of old)
      if (x && typeof x === 'object') {
        const l = print(x).l;
        if (!pool.has(l)) pool.set(l, []);
        pool.get(l)!.push(x);
      }
    t[k] = value.map((x: unknown) => {
      if (!x || typeof x !== 'object') return x;
      const list = pool.get(print(x).l);
      return list?.length ? list.shift() : x;
    });
  } else t[k] = value;
}
