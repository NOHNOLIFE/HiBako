import type { Ctx } from '../types/ctx.ts';
import type { Book } from '../types/model.ts';
import type { ActionAt, BulkItem, FileRef } from '../types/panes.ts';
import type { PanelKey } from '../ui/floatpanel.ts';
import type { SharedPopHandle } from '../ui/hoverpop.ts';
import { extend } from '../core/lang.ts';
import { t } from '../core/locale.ts';
import { actionRows } from '../ui/bulkmenu.ts';
import { showCue } from '../ui/cue.ts';
import type { CueWhere } from '../ui/cue.ts';
import { sharedPop } from '../ui/hoverpop.ts';
import { iconButton, make, sayKey, setIcon, setLabel } from '../ui/dom.ts';

extend({
  collectFile: ['Add this file', '收藏此文件', 'このファイルを追加', '이 파일 추가'],
  collectPin: ['Make this the default button', '设为默认按钮', '既定のボタンにする', '기본 버튼으로 설정'],
  rangeMark: ['Add a range', '范围收藏', '範囲を追加', '범위 추가'],
  rangeHow: [
    'Press once at the start and once at the end to add everything in between\n\nFor scattered files: select several in the right sidebar, then add them',
    '在起点和终点各按一次，收藏中间的内容\n\n收藏不连续的文件：在右侧栏多选后添加',
    '始点と終点で 1 回ずつ押すと、その間の内容を追加します\n\n離れたファイル：右サイドバーで複数選択して追加します',
    '시작점과 끝점에서 한 번씩 누르면 그 사이의 내용을 추가합니다\n\n흩어진 파일: 오른쪽 사이드바에서 여러 개를 선택해 추가합니다',
  ],
  rangeJump: ['Jump to range start', '跳到起点', '範囲の始点へ移動', '범위 시작으로 이동'],
  rangeCancel: ['Cancel range', '取消标记', '範囲の指定を取り消す', '범위 지정 취소'],
});

export interface CollectOptions {
  file(): FileRef | null;
  range?(): unknown;
  spot?(): CueWhere;
  hot?(on: boolean): void;
  after?(): void;
}
const opts = new WeakMap<HTMLElement, CollectOptions>();
let shared: SharedPopHandle | null = null;

export function lit(ctx: Ctx, btn: Element, book: Book | null = ctx.current): void {
  const f = ctx.range?.front();
  btn.classList.toggle('range-lit', !!f && f.book === book);
}
export const closeCollect = (): void => shared?.hide();
export function collectFile(ctx: Ctx, { file, spot }: CollectOptions): Promise<Book | null> | void {
  const f = file();
  if (!f) return sayKey('cbNoFile');
  const where = spot?.() ?? ctx.marks.spotFile(f);
  if (where) showCue(where, { flash: true, tone: 'virt' });
  return ctx.addTo.file(f);
}

const whole = (ctx: Ctx, o: CollectOptions): boolean => !o.range || ctx.get('collectAs') === 'file';
export const collectLook = (ctx: Ctx, o: CollectOptions): { icon: string; label: string } =>
  whole(ctx, o) ? { icon: 'heart', label: 'collectFile' } : { icon: 'bm-section', label: 'rangeMark' };
export const collect = (ctx: Ctx, o: CollectOptions): unknown => (whole(ctx, o) ? collectFile(ctx, o) : o.range!());

function popFor(ctx: Ctx): SharedPopHandle {
  if (shared) return shared;
  const pop = make('div', 'menu-pop collect-pop');
  let owner: HTMLElement | null = null;
  const at: ActionAt = { host: pop, anchor: () => owner!, close: (refocus) => shared!.hide(refocus) };
  function fill(btn: HTMLElement): void {
    const o = opts.get(btn)!,
      item = (id: string, icon: string, label: string, act: () => unknown): BulkItem => ({
        id,
        icon,
        label,
        run() {
          const done = act();
          o.after?.();
          return done;
        },
      });
    owner = btn;
    const look = collectLook(ctx, o);
    setIcon(btn, look.icon);
    setLabel(btn, t(look.label));
    btn.setAttribute('data-popped', '');
    o.hot?.(true);
    const groups = [
      [
        ...(o.range ? [item('range', 'bm-section', t('rangeMark'), o.range)] : []),
        item('file', 'heart', t('collectFile'), () => collectFile(ctx, o)),
      ],
      o.range && ctx.range.front()
        ? [
            item('range-jump', 'locate', t('rangeJump'), () => ctx.range.jump()),
            item('range-cancel', 'close', t('rangeCancel'), () => ctx.range.clear()),
          ]
        : [],
      [item('target', 'folder-heart', ctx.addTo.label(), () => ctx.addTo.pick())],
    ];
    pop.replaceChildren(...actionRows(groups, -1, at).slice(1));
    const range = pop.querySelector<HTMLElement>('[data-bulk="range"]');
    if (!range) return;
    range.dataset.tip = t('rangeHow');
    for (const id of ['range', 'file'] as const) {
      const item = pop.querySelector<HTMLElement>(`[data-bulk="${id}"]`)!,
        row = make('div', 'collect-row'),
        pin = iconButton('pin', t('collectPin'), () => {
          ctx.put('collectAs', id);
          ctx.emit('range');
        });
      pin.setAttribute('aria-pressed', String((id === 'file') === whole(ctx, o)));
      item.replaceWith(row);
      row.append(item, pin);
    }
  }
  document.body.append(pop);
  ctx.prefs.sync('collectAs', () => ctx.emit('range'), 'range');
  shared = sharedPop(pop, {
    fill,
    closed() {
      if (!owner) return;
      owner.removeAttribute('data-popped');
      opts.get(owner)?.hot?.(false);
    },
  });
  ctx.on('range', () => {
    const btn = shared!.owner();
    if (btn) fill(btn);
  });
  return shared;
}
export function collectPop(ctx: Ctx, btn: HTMLElement, o: CollectOptions): void {
  if (opts.has(btn)) return;
  opts.set(btn, o);
  popFor(ctx).attach(btn, true);
}
export const collectKey = (ctx: Ctx, o: CollectOptions): PanelKey => ({
  id: 'collect',
  icon: collectLook(ctx, o).icon,
  label: () => t(collectLook(ctx, o).label),
  hint: () => (whole(ctx, o) ? '' : t('hkHold') + ' Shift+F / Shift+\\'),
  main: true,
  tone: 'virt',
  spot: o.spot,
  run: () => collect(ctx, o),
  wire: (el, close, hot) => collectPop(ctx, el, { ...o, after: close, hot }),
  sync(el) {
    setIcon(el, collectLook(ctx, o).icon);
    lit(ctx, el);
  },
});
