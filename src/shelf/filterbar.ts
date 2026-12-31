import type { Ctx } from '../types/ctx.ts';
import type { Book, ReadState, ShelfFilter } from '../types/model.ts';
import type { ShelfState, TagCount } from './state.ts';
import { norm } from '../core/match.ts';
import { extend } from '../core/lang.ts';
import { EMPTY, PART_RESET, parts, normTag, KIND_LABEL, STATE_LABEL, FLAG_LABEL } from './criteria.ts';
import { kindIcon } from '../core/model.ts';
import { $, icon, iconButton, say, setLabel } from '../ui/dom.ts';
import { morePop } from '../ui/hoverpop.ts';
import { readRing } from '../ui/tilekit.ts';
import { openPopovers } from '../ui/noticelayer.ts';

extend({
  moreTags: ['{n} more', '更多 {n}', 'ほか {n} 個', '{n}개 더'],
  lessTags: ['Show less', '收起', '閉じる', '접기'],
  filtersHide: ['Hide filters', '收起筛选', '絞り込みを閉じる', '필터 접기'],
  fPages: ['Pages', '页数', 'ページ数', '쪽수'],
  fRating: ['Rating', '评分', '評価', '평점'],
  fProgress: ['Progress', '阅读进度', '読書の進捗', '읽기 진행'],
  fOther: ['Other', '其他选项', 'その他', '기타'],
  noTags: ['No tags', '未包含标签', 'タグなし', '태그 없음'],
  fTags: ['Tags', '标签', 'タグ', '태그'],
  shelfNoFilters: ['No filters to clear', '没有可清除的筛选', '解除する絞り込みはありません', '지울 필터가 없습니다'],
  filterOn: ['Filtered', '筛选中', '絞り込み中', '필터 적용 중'],
});
const FLAG_ICON: Record<string, string> = {
  virtual: 'folder-heart',
  loose: 'files',
  marked: 'bookmark',
  unrated: 'star',
  untagged: 'tag',
};
const GROUPS: Array<{
  field: 'kinds' | 'states' | 'flags';
  icon: string;
  name: string;
  labels: Record<string, string>;
  pic(k: string): Element;
}> = [
  { field: 'kinds', icon: 'filter-kind', name: 'fileTypes', labels: KIND_LABEL, pic: (k) => icon(kindIcon(k)) },
  {
    field: 'states',
    icon: 'filter-read',
    name: 'fProgress',
    labels: STATE_LABEL,
    pic: (k) => readRing(k as ReadState, k === 'on' ? 0.6 : 0),
  },
  { field: 'flags', icon: 'filter-plus', name: 'fOther', labels: FLAG_LABEL, pic: (k) => icon(FLAG_ICON[k]) },
];
const target = (e: Event): HTMLElement => e.target as HTMLElement;
const byId = <T extends HTMLElement = HTMLElement>(id: string) => $(id) as T;
export function install(ctx: Ctx, S: ShelfState): void {
  const { t, fmt, make, get, put, shelf } = ctx;
  const setFilter: ShelfState['setFilter'] = (next, opts) => S.setFilter(next, opts);
  const extraFilters = () => S.extraFilters();
  const allTags: ShelfState['allTags'] = (filter) => S.allTags(filter);
  const inView = (b: Book) => S.inView(b);
  const chip: ShelfState['chip'] = (tag, opts) => S.chip(tag, opts);
  const partText: ShelfState['partText'] = (part, filter) => S.partText(part, filter);
  const setActive: ShelfState['setActive'] = (id, opts) => S.setActive(id, opts);
  const panel = byId('filterPanel'),
    toggle = byId('filterToggle'),
    clear = byId('clearBtn');
  let tagsOpen = false;
  function showPanel(open: boolean): void {
    panel.hidden = !open;
    put('shelfPanel', open);
    drawFilterUI();
  }
  toggle.onclick = () => showPanel(!!panel.hidden);
  panel.hidden = !get('shelfPanel');
  const without = (flag: string) => S.F.flags?.filter((x) => x !== flag);
  function toggleItem(field: (typeof GROUPS)[number]['field'], k: string): void {
    const now: readonly string[] = S.F[field] ?? [],
      on = !now.includes(k);
    setFilter({
      ...S.F,
      ...(on && k === 'unrated' && PART_RESET.rate),
      ...(on && k === 'untagged' && { tags: [] }),
      [field]: on ? [...now, k] : now.filter((x) => x !== k),
    } as ShelfFilter);
  }
  const groups = GROUPS.map(({ field, icon: face, name, labels, pic }) => {
    const btn = iconButton(face, '', () => {}, 'filter-key'),
      badge = make('span', 'nbadge'),
      pop = make('div', 'menu-pop fp-pop');
    btn.append(badge);
    pop.id = field + 'Filter';
    pop.setAttribute('role', 'group');
    const items = Object.entries(labels).map(([k, label]) => {
      const el = make('button', 'cm-item keep-pop'),
        text = make('span');
      el.dataset.key = k;
      el.append(pic(k), text);
      el.onclick = () => toggleItem(field, k);
      pop.append(el);
      return { el, text, k, label };
    });
    morePop(btn, pop, () => t(name));
    byId('filterGroups').append(btn, pop);
    return () => {
      const on: readonly string[] = S.F[field] ?? [];
      setLabel(btn, t(name));
      pop.setAttribute('aria-label', t(name));
      badge.textContent = on.length ? String(on.length) : '';
      btn.classList.toggle('on', on.length > 0);
      for (const x of items) {
        x.text.textContent = t(x.label);
        x.el.setAttribute('aria-pressed', String(on.includes(x.k)));
      }
    };
  });
  function toggleTag(tag: string): void {
    const k = norm(tag),
      has = S.F.tags.some((x) => norm(x) === k);
    setFilter(
      has
        ? { ...S.F, tags: S.F.tags.filter((x) => norm(x) !== k) }
        : { ...S.F, tags: [...S.F.tags, tag], flags: without('untagged') },
      { inputs: false },
    );
  }
  function drawTags(): void {
    const tags = allTags((b) => inView(b)),
      counts = new Map(tags),
      on = new Set(S.F.tags.map(normTag)),
      q = norm(byId<HTMLInputElement>('tagQuery').value);
    const items: Array<[string, TagCount]> = [
      ...S.F.tags.map((x): [string, TagCount] => [normTag(x), { tag: x, n: counts.get(normTag(x))?.n ?? 0 }]),
      ...tags.filter(([k]) => !on.has(k)),
    ].filter(([k]) => !q || k.includes(q));
    byId('tagSection').hidden = !tags.length && !S.F.tags.length;
    const bar = byId('tagBar');
    bar.classList.toggle('collapsed', !tagsOpen && !q);
    bar.replaceChildren(
      ...items
        .slice(0, 300)
        .map(([k, { tag, n }]) => chip(tag, { count: n, pressed: on.has(k), onclick: () => toggleTag(tag) })),
    );
    const more = byId('tagMore');
    more.hidden = true;
    if (!q) {
      const kids = [...bar.children] as HTMLElement[],
        top = kids[0]?.offsetTop ?? 0,
        hidden = tagsOpen ? 0 : kids.filter((c) => c.offsetTop > top + 4).length + Math.max(0, items.length - 300);
      if (tagsOpen || hidden) {
        more.hidden = false;
        more.textContent = tagsOpen ? t('lessTags') : fmt('moreTags', { n: hidden });
      }
    }
  }
  function drawFilterUI(): void {
    const n = extraFilters();
    byId('filterBadge').textContent = n ? String(n) : '';
    toggle.classList.toggle('on', n > 0);
    toggle.setAttribute('aria-expanded', String(!panel.hidden));
    toggle.dataset.tip = t(panel.hidden ? 'filters' : 'filtersHide');
    toggle.setAttribute('aria-label', t('filters'));
    for (const [id, key] of [
      ['pageRange', 'fPages'],
      ['rateRange', 'fRating'],
      ['tagSection', 'fTags'],
    ]) {
      byId(id).setAttribute('aria-label', t(key));
      byId(id).querySelector('.fp-label')!.textContent = t(key);
    }
    const none = S.filtering() || S.presets.current() ? '' : t('shelfNoFilters');
    clear.setAttribute('aria-disabled', String(!!none));
    clear.dataset.tip = none || t('clearFilters');
    for (const sync of groups) sync();
    if (!panel.hidden) drawTags();
    const sum = byId('filterSummary');
    sum.hidden = !panel.hidden || !n;
    if (!sum.hidden) {
      sum.replaceChildren(
        make('span', 'flabel', t('filterOn')),
        ...parts(S.F).map((p) =>
          p.type === 'tag'
            ? chip(p.tag, { remove: () => toggleTag(p.tag) })
            : chip(partText(p), {
                plain: true,
                remove: () =>
                  p.type === 'flag' ? toggleItem('flags', p.flag) : setFilter({ ...S.F, ...PART_RESET[p.type] }),
              }),
        ),
      );
    }
    S.syncPresets();
    S.syncDrawer();
  }
  byId('tagMore').onclick = () => {
    tagsOpen = !tagsOpen;
    drawFilterUI();
  };
  function clearFilters(): void {
    byId<HTMLInputElement>('tagQuery').value = '';
    if (S.filtering() || S.presets.current()) S.tempSearch.clear();
    setFilter(EMPTY, { preset: null });
  }
  const form = byId<HTMLFormElement>('filters');
  clear.onclick = () => (clear.getAttribute('aria-disabled') === 'true' ? say(clear.dataset.tip!) : form.reset());
  form.oninput = (e) => {
    if (target(e).id === 'tagQuery') {
      drawFilterUI();
      return;
    }
    if (!['query', 'min', 'max', 'rmin', 'rmax'].includes(target(e).id)) return;
    const v = (id: string) => byId<HTMLInputElement>(id).value,
      [rmin, rmax] = [v('rmin'), v('rmax')];
    setFilter(
      {
        ...S.F,
        q: v('query'),
        min: v('min'),
        max: v('max'),
        rmin,
        rmax,
        flags: rmin || rmax ? without('unrated') : S.F.flags,
      },
      { inputs: false, soon: true },
    );
  };
  form.onreset = () => queueMicrotask(clearFilters);
  form.onsubmit = (e) => e.preventDefault();
  const toList = (): void => void (S.activeId && setActive(S.activeId, { focus: true, scroll: 'nearest' }));
  S.onEscape((e) => {
    if (target(e).closest?.('.pp-name')) return false;
    const open = [...openPopovers(form), ...openPopovers(shelf)][0];
    if (!open) return false;
    const btn = open.matches('.fp-pop')
      ? (open.previousElementSibling as HTMLElement)
      : byId(
          { presetPop: 'presetBtn', setPop: 'shelfTab', scopePop: 'libTab', sortPop: 'sortBtn' }[open.id] ?? 'bulkBtn',
        );
    open.hidePopover();
    if (open.matches('.bulk-pop')) toList();
    else btn.focus();
    return true;
  });
  S.onEscape((e) => {
    const query = byId<HTMLInputElement>('query');
    if (e.target !== query) return false;
    if (query.value) {
      query.value = '';
      setFilter({ ...S.F, q: '' }, { inputs: false });
    } else toList();
    return true;
  });
  addEventListener('keydown', (e) => {
    if (!shelf.open || shelf.inert || e.defaultPrevented || document.querySelector('dialog:modal')) return;
    const typing = target(e).closest('input,select,textarea');
    if (
      !typing &&
      ((e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) ||
        ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f'))
    ) {
      e.preventDefault();
      S.showBar();
      byId<HTMLInputElement>('query').focus();
      byId<HTMLInputElement>('query').select();
      return;
    }
    if (target(e).id === 'query' && e.key === 'ArrowDown') {
      e.preventDefault();
      toList();
    }
  });
  S.panelOpen = () => !panel.hidden;
  S.drawFilterUI = drawFilterUI;
  S.clearFilters = clearFilters;
}
