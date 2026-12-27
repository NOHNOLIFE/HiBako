import type { Ctx } from '../types/ctx.ts';
import type { SearchPreset } from '../types/model.ts';
import type { ShelfState, TempSearchInfo } from './state.ts';
import { extend } from '../core/lang.ts';
import { clean, same } from './criteria.ts';
import { $ as byId, say, setLabel } from '../ui/dom.ts';
import { presetMenu, tempHistory } from '../ui/presetmenu.ts';
import type { PresetMenuHandle } from '../ui/presetmenu.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => byId(id) as T;

extend({
  presetTitle: ['Search presets', '搜索预设', '検索プリセット', '검색 프리셋'],
  presetTemp: ['Temporary search', '临时搜索', '一時検索', '임시 검색'],
  presetTempNow: [
    'Search preset: temporary search',
    '搜索预设：临时搜索',
    '検索プリセット：一時検索',
    '검색 프리셋: 임시 검색',
  ],
  presetSave: ['Save as preset', '另存为预设', 'プリセットとして保存', '프리셋으로 저장'],
  presetEmpty: [
    'No search presets yet. Set a search or filters, then use + on the temporary search to save it.',
    '还没有搜索预设。设置好搜索或筛选后，点「临时搜索」一行的 + 即可保存。',
    '検索プリセットはまだありません。検索や絞り込みを設定してから「一時検索」の行の + で保存できます。',
    '아직 검색 프리셋이 없습니다. 검색어나 필터를 설정한 뒤 「임시 검색」 줄의 + 로 저장하세요.',
  ],
  presetNothing: [
    'Set a search or filter first',
    '请先设置搜索或筛选',
    '先に検索や絞り込みを設定してください',
    '먼저 검색어나 필터를 설정하세요',
  ],
  presetUpdate: ['Update preset', '更新预设', 'プリセットを更新', '프리셋 업데이트'],
  presetAll: ['All books (no filter)', '全部书（未筛选）', 'すべての本（絞り込みなし）', '모든 책 (필터 없음)'],
  presetNow: ['Search preset: {s}', '搜索预设：{s}', '検索プリセット：{s}', '검색 프리셋: {s}'],
  presetHere: ['this window', '本窗口', 'このウィンドウ', '이 창'],
  presetBusy: ['in use in another window', '其他窗口在用', '別のウィンドウで使用中', '다른 창에서 사용 중'],
  presetCopy: ['Copy to a new temporary search', '复制到临时搜索', '一時検索にコピー', '임시 검색으로 복사'],
  presetCopied: [
    'Copied to a new temporary search',
    '已复制到临时搜索',
    '一時検索にコピーしました',
    '임시 검색으로 복사했습니다',
  ],
  presetApplied: [
    'Switched to search preset: {s}',
    '已切换到搜索预设：{s}',
    '検索プリセットを切り替えました：{s}',
    '검색 프리셋을 전환했습니다: {s}',
  ],
  presetForked: [
    'That search is in use in another window, so a copy of it was opened',
    '那份搜索正在其他窗口使用，已复制一份打开',
    'その検索は別のウィンドウで使用中のため、コピーを開きました',
    '그 검색은 다른 창에서 사용 중이라 복사본을 열었습니다',
  ],
  confirmRemovePreset: [
    'Delete the search preset “{s}”? Windows using it go back to their temporary search. No book is deleted.',
    '删除搜索预设「{s}」？正在使用它的窗口会回到临时搜索；不会删除任何书。',
    '検索プリセット「{s}」を削除しますか？ 使用中のウィンドウは一時検索に戻ります。本は削除されません。',
    '검색 프리셋 「{s}」을(를) 삭제할까요? 사용 중인 창은 임시 검색으로 돌아갑니다. 책은 삭제되지 않습니다.',
  ],
  presetGone: [
    'The search preset “{s}” was deleted in another window. Back to the temporary search.',
    '搜索预设「{s}」已在其他窗口删除，已回到临时搜索',
    '検索プリセット「{s}」は別のウィンドウで削除されたため、一時検索に戻りました',
    '검색 프리셋 「{s}」이(가) 다른 창에서 삭제되어 임시 검색으로 돌아왔습니다',
  ],
});
export function install(ctx: Ctx, S: ShelfState): void {
  const { t, fmt, iconButton } = ctx;
  const shelf = ctx.shelf as HTMLDialogElement;
  const describe = (...a: Parameters<ShelfState['describe']>) => S.describe(...a);
  const filtering = () => S.filtering();
  const drawFilterUI = () => S.drawFilterUI();
  const setFilter = (...a: Parameters<ShelfState['setFilter']>) => S.setFilter(...a);
  const store = S.presets,
    temp = S.tempSearch;
  const edit = (p: SearchPreset, change: (x: SearchPreset) => void) =>
    store.save((list) => {
      const x = list.find((q) => q.id === p.id);
      if (x) {
        change(x);
        x.updatedAt = Date.now();
      }
    });
  const btn = $('presetBtn'),
    label = $('presetName'),
    pop = $('presetPop');
  const done = (text?: string): void => {
    pop.hidePopover();
    if (text) say(text);
  };
  const summary = (f: SearchPreset['f']): string => describe(f) || t('presetAll');

  const hist = tempHistory<TempSearchInfo>(ctx, {
    pop,
    menu: (): PresetMenuHandle => menu,
    icon: 'list-search',
    name: () => t('presetTemp'),
    sub: () => summary(temp.get()),
    tip: () => t('presetTemp') + ' · ' + summary(temp.get()),
    on: () => !store.current(),
    saveLabel: () => (filtering() ? t('presetSave') : t('presetNothing')),
    saveDisabled: () => !filtering(),
    hereLabel: () => t('presetHere'),
    busyLabel: () => t('presetBusy'),
    load: () => temp.history(),
    itemName: (s) => summary(s.f),
    apply() {
      const on = !store.current();
      if (!on) {
        $<HTMLInputElement>('tagQuery').value = '';
        setFilter(temp.get(), { preset: null });
      }
      done(on ? '' : fmt('presetApplied', { s: t('presetTemp') }));
    },
    async open(s) {
      const on = !store.current();
      $<HTMLInputElement>('tagQuery').value = '';
      if (s.mine) {
        if (!on) setFilter(temp.get(), { preset: null });
        return done(on ? '' : fmt('presetApplied', { s: t('presetTemp') }));
      }
      const forked = await temp.open(s.id);
      if (forked === null) return;
      setFilter(temp.get(), { preset: null });
      done(forked ? t('presetForked') : fmt('presetApplied', { s: t('presetTemp') }));
    },
  });

  const menu: PresetMenuHandle = presetMenu(ctx, btn, pop, {
    items: store.items,
    current: store.current,
    modified: (p: SearchPreset) => !same(S.F, p.f),
    sub(p: SearchPreset) {
      const s = summary(p.f);
      return s === p.name ? '' : s;
    },
    defaultName: () => describe(S.F).slice(0, 40),
    create(name: string) {
      const p: SearchPreset = { id: crypto.randomUUID(), name, f: clean(S.F), updatedAt: Date.now() };
      store.save((list) => list.push(p));
      store.setCurrent(p.id);
    },
    apply(p: SearchPreset) {
      $<HTMLInputElement>('tagQuery').value = '';
      setFilter(p.f, { preset: p.id });
      say(fmt('presetApplied', { s: p.name }));
    },
    update: (p: SearchPreset) => edit(p, (x) => (x.f = clean(S.F))),
    rename: (p: SearchPreset, name: string) => edit(p, (x) => (x.name = name)),
    async remove(p: SearchPreset) {
      if (!(await ctx.confirm(fmt('confirmRemovePreset', { s: p.name }), { ok: t('presetDelete'), danger: true })))
        return;
      const wasCur = store.current() === p.id;
      store.save((list) => list.splice(0, list.length, ...list.filter((x) => x.id !== p.id)));
      if (wasCur) {
        $<HTMLInputElement>('tagQuery').value = '';
        setFilter(temp.get(), { preset: null });
      }
    },
    icon: 'list-search',
    title: 'presetTitle',
    changed: () => drawFilterUI(),
    empty: 'presetEmpty',
    updateLabel: 'presetUpdate',
    idle: 'presetTempNow',
    now: 'presetNow',
    pinned: hist.rows,
    mark(p, mod) {
      label.textContent = p ? p.name : t('presetTemp');
      btn.classList.toggle('on', !!p);
      btn.classList.toggle('modified', mod);
      setLabel(
        btn,
        p ? fmt('presetNow', { s: p.name + (mod ? ' (' + t('presetModified') + ')' : '') }) : t('presetTempNow'),
      );
    },
    extra: (p: SearchPreset) => [
      iconButton('copy', t('presetCopy'), () => {
        temp.replace(p.f, true);
        $<HTMLInputElement>('tagQuery').value = '';
        setFilter(p.f, { preset: null });
        done(t('presetCopied'));
      }),
    ],
  });

  store.watch((prev) => {
    if (prev && !store.current()) {
      $<HTMLInputElement>('tagQuery').value = '';
      setFilter(temp.get(), { preset: null });
      ctx.emit('presetGone', prev.name);
      return;
    }
    const now = store.current() ? store.items().find((x) => x.id === store.current()) : undefined;
    if (prev && now && same(S.F, prev.f) && !same(now.f, prev.f)) {
      $<HTMLInputElement>('tagQuery').value = '';
      setFilter(now.f);
      return;
    }
    if (shelf.open) drawFilterUI();
    else menu.sync();
  });
  ctx.on('presetGone', (name) => say(fmt('presetGone', { s: name }), 8000));
  ctx.on('lang', () => menu.sync());
  S.syncPresets = () => {
    menu.sync();
    hist.reload();
  };
}
