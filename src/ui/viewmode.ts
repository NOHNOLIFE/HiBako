import { extend } from '../core/lang.ts';
import { t, fmt } from '../core/locale.ts';
import { LOOKS, VIEWS, VIEW_LOOK, lookOf, rowView } from '../core/viewmode.ts';
import type { ListLook, ListView, LookKey, ViewSize } from '../types/prefs.ts';
import type { Ctx } from '../types/ctx.ts';
import { make, icon, setIcon, setLabel } from './dom.ts';
import { morePop } from './hoverpop.ts';
import { seg } from './form.ts';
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

function lookRows(
  ctx: LookCtx,
  key: () => LookKey,
  views?: () => readonly ListView[] | undefined,
): { view: Row; size?: Row } {
  const now = () => getLook(ctx, key(), views?.()),
    view = seg<ListView>({
      label: () => t('viewMode'),
      options: VIEWS.map((value) => ({ value, icon: VIEW_LOOK[value].icon, label: () => t(VIEW_LOOK[value].label) })),
      get: () => now().view,
      set: (view) => setLook(ctx, key(), { view }),
    });
  if (LOOKS[key()].size === undefined) return { view };
  const size = seg<ViewSize>({
    label: () => t('viewSize'),
    options: [
      { value: 'normal', label: () => t('viewNormal') },
      { value: 'compact', label: () => t('viewCompact') },
    ],
    get: () => now().size!,
    set: (size) => setLook(ctx, key(), { size }),
  });
  const hide = (): void => void (size.el.hidden = rowView(now().view) !== null);
  hide();
  ctx.on('look', (k) => k === key() && hide());
  return { view, size };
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
  }: { button?: HTMLButtonElement; cls?: string; views?: () => readonly ListView[] | undefined } = {},
): LookButton {
  const btn = button ?? make('button', 'icon-btn ' + cls),
    pop = make('div', 'look-pop'),
    rows = lookRows(ctx, key, views);
  btn.replaceChildren(icon(VIEW_LOOK.fit.icon));
  pop.append(rows.view.el, ...(rows.size ? [rows.size.el] : []));
  const place = (): void => {
    if (btn.isConnected && btn.nextSibling !== pop) btn.after(pop);
  };
  for (const type of ['pointerenter', 'focus', 'click']) btn.addEventListener(type, place);
  morePop(btn, pop);
  function sync(): void {
    const allowed = views?.(),
      { view, size = 'normal' } = getLook(ctx, key(), allowed);
    for (const b of rows.view.el.querySelectorAll<HTMLElement>('[data-value]'))
      b.hidden = !!allowed && !allowed.includes(b.dataset.value as ListView);
    setIcon(btn, VIEW_LOOK[view].icon);
    setLabel(btn, fmt('viewSwitch', { now: t(VIEW_LOOK[view].label) }));
    btn.dataset.mode = view;
    btn.dataset.size = size;
    rows.view.sync();
    rows.size?.sync();
  }
  sync();
  ctx.on('look', (k) => k === key() && sync());
  ctx.on('lang', sync);
  return { button: btn, sync };
}
