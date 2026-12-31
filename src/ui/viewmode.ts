import { extend } from '../core/lang.ts';
import { t, fmt } from '../core/locale.ts';
import { FOCUS, LOOKS, VIEWS, VIEW_LOOK, focusOf, lookOf, rowView } from '../core/viewmode.ts';
import type { FocusLook, ListLook, ListView, LookKey, ViewSize } from '../types/prefs.ts';
import type { Ctx } from '../types/ctx.ts';
import { make, icon, iconButton, setIcon, setLabel } from './dom.ts';
import { morePop } from './hoverpop.ts';
import { seg, toggle } from './form.ts';
import type { Row } from './form.ts';

extend({
  viewFit: ['Whole image', '全图', '全体表示', '전체 표시'],
  viewFill: ['Fill', '填充', '拡大して埋める', '채우기'],
  viewMasonry: ['Masonry', '瀑布流', 'メイソンリー', '메이슨리'],
  viewMix: ['Mixed list', '混合列表', '画像付きリスト', '이미지 목록'],
  viewText: ['Text list', '文本列表', 'テキストリスト', '텍스트 목록'],
  viewMode: ['Display', '显示方式', '表示方法', '표시 방식'],
  viewSwitch: ['Display: {now}', '显示方式：{now}', '表示方法：{now}', '표시 방식: {now}'],
  viewSize: ['View size', '视图大小', '表示サイズ', '보기 크기'],
  viewNormal: ['Standard', '普通', '標準', '표준'],
  viewCompact: ['Compact', '紧凑', '小さめ', '작게'],
  viewFocus: ['Focus mode', '聚焦模式', 'フォーカスモード', '포커스 모드'],
  focusNow: ['{name}: {now}', '{name}：{now}', '{name}：{now}', '{name}: {now}'],
  focusBend: ['Size contrast', '大小差', '大きさの差', '크기 차이'],
  focusS: ['Small', '小', '小', '작게'],
  focusM: ['Medium', '中', '中', '중간'],
  focusL: ['Large', '大', '大', '크게'],
  focusEdge: ['Sides', '两侧', '両側', '양옆'],
  focusCrop: ['Crop narrower', '收窄裁切', '切り抜いて細く', '좁게 자르기'],
  focusScale: ['Scale down', '等比缩小', '縮小', '비율대로 축소'],
  focusDim: ['Dimming', '压暗', '暗さ', '어둡기'],
  focusDim0: ['None', '无', 'なし', '없음'],
});

type LookCtx = Pick<Ctx, 'get' | 'put' | 'emit' | 'on' | 'prefs'>;
export const getLook = (ctx: Pick<Ctx, 'get'>, key: LookKey, views?: readonly ListView[]): ListLook =>
  lookOf(key, ctx.get(key), views);
export function setLook(ctx: LookCtx, key: LookKey, part: Partial<ListLook>): void {
  ctx.put(key, { ...getLook(ctx, key), ...part });
  ctx.emit('look', key);
}
export const addLooks = (ctx: LookCtx, ...keys: LookKey[]): void => {
  for (const key of keys) ctx.prefs.add(key, LOOKS[key]);
};

const FOCUS_LOOK: { [K in keyof FocusLook]: { name: string } & Record<FocusLook[K], [icon: string, label?: string]> } =
  {
    edge: { name: 'focusEdge', scale: ['lens-scale', 'focusScale'], crop: ['lens-crop', 'focusCrop'] },
    bend: { name: 'focusBend', s: ['lens-s', 'focusS'], m: ['lens-m', 'focusM'], l: ['lens-l', 'focusL'] },
    dim: { name: 'focusDim', 0: ['lens-dim-0', 'focusDim0'], 35: ['lens-dim-35'], 55: ['lens-dim-55'] },
  };
function focusKey(k: keyof FocusLook, get: () => ListLook, set: (part: Partial<ListLook>) => void): Row {
  const all: readonly unknown[] = FOCUS[k],
    now = () => focusOf(get())[k],
    el = iconButton(
      'lens-scale',
      '',
      () => set({ focus: true, [k]: all[(all.indexOf(now()) + 1) % all.length] }),
      'look-key',
    );
  el.addEventListener('click', (e) => e.stopPropagation());
  return {
    el,
    sync() {
      const v = now(),
        { name, ...looks } = FOCUS_LOOK[k],
        [pic, label] = (looks as Record<string, [string, string?]>)[v];
      setIcon(el, pic);
      setLabel(el, fmt('focusNow', { name: t(name), now: label ? t(label) : v + '%' }));
    },
  };
}

function lookRows(
  ctx: LookCtx,
  key: () => LookKey,
  views: (() => readonly ListView[] | undefined) | undefined,
  sized: boolean,
): Row[] {
  const now = () => getLook(ctx, key(), views?.()),
    view = seg<ListView>({
      label: () => t('viewMode'),
      options: VIEWS.map((value) => ({ value, icon: VIEW_LOOK[value].icon, label: () => t(VIEW_LOOK[value].label) })),
      get: () => now().view,
      set: (view) => setLook(ctx, key(), { view }),
    });
  if (!sized) return [view];
  const size = seg<ViewSize>({
    label: () => t('viewSize'),
    options: [
      { value: 'normal', label: () => t('viewNormal') },
      { value: 'compact', label: () => t('viewCompact') },
    ],
    get: () => now().size,
    set: (size) => setLook(ctx, key(), { size }),
  });
  const focus = toggle({
    label: () => t('viewFocus'),
    get: () => !!now().focus,
    set: (focus) => setLook(ctx, key(), { focus }),
  });
  const keys = (Object.keys(FOCUS) as (keyof FocusLook)[]).map((k) =>
      focusKey(k, now, (part) => setLook(ctx, key(), part)),
    ),
    box = make('span', 'look-keys');
  box.append(...keys.map((r) => r.el));
  focus.el.lastElementChild!.before(box);
  return [view, size, { el: focus.el, sync: () => [focus, ...keys].forEach((r) => r.sync()) }];
}

export interface LookButton {
  button: HTMLButtonElement;
  sync(): void;
}
export function lookButton(
  ctx: LookCtx,
  key: () => LookKey,
  {
    button,
    cls = '',
    views,
    sized = true,
  }: {
    button?: HTMLButtonElement;
    cls?: string;
    views?: () => readonly ListView[] | undefined;
    sized?: boolean;
  } = {},
): LookButton {
  const btn = button ?? make('button', 'icon-btn ' + cls),
    pop = make('div', 'look-pop'),
    [modes, ...cards] = lookRows(ctx, key, views, sized);
  btn.replaceChildren(icon(VIEW_LOOK.fit.icon));
  pop.append(modes.el, ...cards.map((r) => r.el));
  const place = (): void => {
    if (btn.isConnected && btn.nextSibling !== pop) btn.after(pop);
  };
  for (const type of ['pointerenter', 'focus', 'click']) btn.addEventListener(type, place);
  morePop(btn, pop);
  function sync(): void {
    const allowed = views?.(),
      { view, size } = getLook(ctx, key(), allowed);
    for (const b of modes.el.querySelectorAll<HTMLElement>('[data-value]'))
      b.hidden = !!allowed && !allowed.includes(b.dataset.value as ListView);
    setIcon(btn, VIEW_LOOK[view].icon);
    setLabel(btn, fmt('viewSwitch', { now: t(VIEW_LOOK[view].label) }));
    btn.dataset.mode = view;
    btn.dataset.size = size;
    modes.sync();
    for (const r of cards) {
      r.sync();
      r.el.hidden = rowView(view) !== null;
    }
  }
  sync();
  ctx.on('look', (k) => k === key() && sync());
  ctx.on('lang', sync);
  return { button: btn, sync };
}
