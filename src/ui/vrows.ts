import { span } from '../core/rows.ts';

type TaggedRow<T extends string> = HTMLElement & { _vtype?: T };
export interface VRowsOptions<K, T extends string = string, E extends HTMLElement = HTMLElement> {
  host: HTMLElement;
  row: number;
  extra?: number;
  key(k: number): K;
  type?(k: number): T;
  build(type: T): E;
  fill(el: E, k: number): void;
}
export interface VRowsHandle<K, E extends HTMLElement = HTMLElement> {
  paint(n: number, top: number, height: number, pin?: number): void;
  rowOf(id: K): E | undefined;
  clear(): void;
}

const SPARE = 40;
export function vrows<K, T extends string = string, E extends HTMLElement = HTMLElement>({
  host,
  row,
  extra = 4,
  key,
  type = () => '' as T,
  build,
  fill,
}: VRowsOptions<K, T, E>): VRowsHandle<K, E> {
  const live = new Map<K, E>(),
    spare = new Map<T, E[]>();
  const keep = (el: E): void => {
    el.remove();
    const ty = (el as TaggedRow<T>)._vtype!;
    let list = spare.get(ty);
    if (!list) spare.set(ty, (list = []));
    if (list.length < SPARE) list.push(el);
  };
  function paint(n: number, top: number, height: number, pin = -1): void {
    const [from, to] = span(n, row, top, height, extra),
      used = new Set<E>();
    function mount(k: number) {
      const id = key(k);
      let el = live.get(id);
      if (!el) {
        const ty = type(k);
        el = spare.get(ty)?.pop() ?? build(ty);
        (el as TaggedRow<T>)._vtype = ty;
        live.set(id, el);
      }
      fill(el, k);
      el.style.transform = 'translateY(' + k * row + 'px)';
      used.add(el);
      if (el.parentNode !== host) host.append(el);
    }
    for (let k = from; k < to; k++) mount(k);
    if (pin >= 0 && pin < n && (pin < from || pin >= to)) mount(pin);
    for (const [id, el] of live)
      if (!used.has(el)) {
        live.delete(id);
        keep(el);
      }
  }
  return {
    paint,
    rowOf: (id) => live.get(id),
    clear() {
      for (const el of live.values()) keep(el);
      live.clear();
    },
  };
}
