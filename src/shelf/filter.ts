import type { Ctx } from '../types/ctx.ts';
import type { Book, SearchHandoff, ShelfFilter, TempSearch } from '../types/model.ts';
import type { SessionSchema } from '../types/prefs.ts';
import type { ShelfViewTab } from './types.ts';
import type { FilterPart, SetFilterOptions, ShelfState } from './state.ts';
import { extend } from '../core/lang.ts';
import {
  EMPTY,
  clean,
  same,
  KIND_LABEL,
  STATE_LABEL,
  parts,
  filtering as isFiltering,
  compileFilter,
} from './criteria.ts';
import { readState } from '../reader/session.ts';
import { presetStore, cleanList } from './presetstore.ts';
import { cleanTempSearches, inScope } from '../core/shelfdata.ts';
import { createTempStore } from '../core/tempstore.ts';
import { storage } from '../core/store.ts';
import { isLost } from '../core/status.ts';
import { $ } from '../ui/dom.ts';

extend({
  pagesFrom: ['≥ {n} pages', '≥ {n} 页', '{n} ページ以上', '{n}쪽 이상'],
  pagesTo: ['≤ {n} pages', '≤ {n} 页', '{n} ページ以下', '{n}쪽 이하'],
  pagesRange: ['{a}–{b} pages', '{a}–{b} 页', '{a}〜{b} ページ', '{a}–{b}쪽'],
  rateFrom: ['Rating ≥ {n}', '评分 ≥ {n}', '評価 {n} 以上', '평점 {n} 이상'],
  rateTo: ['Rating ≤ {n}', '评分 ≤ {n}', '評価 {n} 以下', '평점 {n} 이하'],
  rateRange: ['Rating {a}–{b}', '评分 {a}–{b}', '評価 {a}〜{b}', '평점 {a}–{b}'],
});
const byId = <T extends HTMLElement = HTMLElement>(id: string) => $(id) as T;
export function install(ctx: Ctx, S: ShelfState, from: SearchHandoff | null = null): void {
  const { books, t, fmt, get, put } = ctx;
  const draw = (reason?: string) => S.draw(reason);
  const inOrder = (list: Book[]) => S.inOrder(list);
  const inView = (b: Book, v: ShelfViewTab = S.view, expired: (book: Book) => boolean = isLost): boolean =>
    v === 'expired' ? expired(b) : v === 'shelf' ? ctx.shelves.has(b.id) : inScope(b, S.scope);

  type OwnSearch = SessionSchema['mv2:tempSearch'];
  ctx.prefs.add('shelfPreset', undefined, true);
  S.presets = presetStore(ctx, {
    key: 'shelfPresets',
    currentKey: 'shelfPreset',
    clean: (v: unknown) => cleanList(v, (p) => ({ f: clean(p.f) })),
  });
  if (from) {
    const preset = S.presets.items().some((p) => p.id === from.preset) ? from.preset : null;
    S.presets.setCurrent(preset);
    put('shelfFilter', clean(preset ? from.f : from.temp));
  }
  const tempSearch = createTempStore<ShelfFilter, TempSearch>({
    sessionKey: 'mv2:tempSearch',
    key: 'tempSearches',
    host: ctx.host.windows,
    clean: cleanTempSearches,
    failed: () => ctx.sayKey('storage'),
    changed() {
      if (!S.presets.current()) setFilter(tempSearch.get());
    },
    empty: () => clean(EMPTY),
    isEmpty: (f) => !isFiltering(f),
    same,
    clone: (f) => clean(f),
    valueOf: (e) => e.f,
    entry: (id, f, updatedAt) => ({ id, f, updatedAt }),
    pack: (o): OwnSearch => ({ id: o.id, f: o.value, fresh: o.fresh }),
    keepEmpty: true,
    from: from ? clean(from.temp) : null,
    unpack(raw) {
      const o = raw as Partial<OwnSearch> | null;
      return o && typeof o.id === 'string' ? { id: o.id, value: clean(o.f), fresh: o.fresh === true } : null;
    },
  });
  S.tempSearch = tempSearch;
  ctx.tempSearchBusy = () => tempSearch.busyIds();
  ctx.searchHandoff = () => ({ f: clean(S.F), temp: clean(tempSearch.get()), preset: S.presets.current() });

  const cold = !from && !tempSearch.recalled;
  const initPreset = S.presets.current();
  const savedFilter = get('shelfFilter');
  if (cold && !initPreset && savedFilter && isFiltering(tempSearch.get())) {
    const last = clean(savedFilter);
    if (!isFiltering(last)) tempSearch.clear();
    else if (!same(last, tempSearch.get())) tempSearch.replace(last, true);
  }
  if (initPreset) {
    S.F = savedFilter ? clean(savedFilter) : clean(S.presets.items().find((p) => p.id === initPreset)?.f);
  } else if (isFiltering(tempSearch.get())) {
    S.F = clean(tempSearch.get());
  } else if (cold && savedFilter && isFiltering(clean(savedFilter))) {
    S.F = clean(savedFilter);
    tempSearch.set(S.F);
  } else {
    S.F = clean(EMPTY);
  }

  let saveTimer = 0;
  const storeFilter = (): void => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flushFilter, 600);
  };
  function flushFilter() {
    tempSearch.flush();
    saveFilter();
  }
  function saveFilter() {
    if (!saveTimer) return;
    clearTimeout(saveTimer);
    saveTimer = 0;
    put('shelfFilter', S.F);
  }
  storage().library.registerDrainer(saveFilter);
  ctx.host.windows.onPageHide(flushFilter);
  ctx.host.windows.onVisibility((hidden) => {
    if (hidden) flushFilter();
  });
  let test = compileFilter(S.F, readState);
  const matches = (b: Book): boolean => test(b, ctx.title);
  ctx.matchFilter = matches;
  const filtering = (): boolean => isFiltering(S.F);
  ctx.filtering = filtering;
  const extraFilters = (): number => parts(S.F).length;
  function setFilter(
    next: Partial<ShelfFilter> | null | undefined,
    { preset, inputs = true, soon = false }: SetFilterOptions = {},
  ): void {
    tempSearch.cancelOpen();
    S.reveal = undefined;
    S.F = clean(next);
    if (preset !== undefined) S.presets.setCurrent(preset);
    if (!S.presets.current() && !same(S.F, tempSearch.get())) tempSearch.set(S.F);
    test = compileFilter(S.F, readState);
    storeFilter();
    ctx.emit('reading');
    if (inputs) syncInputs();
    if (soon) S.drawSoon('filter');
    else draw('filter');
  }
  function syncInputs(): void {
    byId<HTMLInputElement>('query').value = S.F.q;
    byId<HTMLInputElement>('min').value = S.F.min;
    byId<HTMLInputElement>('max').value = S.F.max;
    byId<HTMLInputElement>('rmin').value = S.F.rmin;
    byId<HTMLInputElement>('rmax').value = S.F.rmax;
  }
  syncInputs();
  function filtered(expired?: (book: Book) => boolean): Book[] {
    if (S.view === 'shelf')
      return ctx.shelves
        .ids()
        .map((id) => books.get(id))
        .filter((b): b is Book => !!b && inView(b, 'shelf', expired) && matches(b));
    return inOrder([...books.values()].filter((b) => inView(b, S.view, expired) && (b.id === S.reveal || matches(b))));
  }
  const range = (lo: string, hi: string, both: string, from: string, to: string): string =>
    lo && hi ? fmt(both, { a: lo, b: hi }) : lo ? fmt(from, { n: lo }) : hi ? fmt(to, { n: hi }) : '';
  function partText(p: FilterPart, f: ShelfFilter = S.F): string {
    switch (p.type) {
      case 'tag':
        return '#' + p.tag;
      case 'pages':
        return range(f.min, f.max, 'pagesRange', 'pagesFrom', 'pagesTo');
      case 'rate':
        return range(f.rmin, f.rmax, 'rateRange', 'rateFrom', 'rateTo');
      case 'marked':
        return t('hasBookmarks');
      case 'kinds':
        return f.kinds.map((k) => t(KIND_LABEL[k])).join(' / ');
      case 'states':
        return (f.states ?? []).map((k) => t(STATE_LABEL[k])).join(' / ');
    }
  }
  const describe = (f: ShelfFilter): string =>
    [f.q.trim() && '“' + f.q.trim() + '”', ...parts(f).map((p) => partText(p, f))].filter(Boolean).join(' · ');
  S.inView = inView;
  S.storeFilter = storeFilter;
  S.flushFilter = flushFilter;
  S.filtering = filtering;
  S.extraFilters = extraFilters;
  S.setFilter = setFilter;
  S.filtered = filtered;
  S.partText = partText;
  S.describe = describe;
}
