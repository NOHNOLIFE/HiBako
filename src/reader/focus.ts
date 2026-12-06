import type { Ctx } from '../types/ctx.ts';
import { extend } from '../core/lang.ts';
import { toggle } from '../panels/settings.ts';

extend({
  focusMode: [
    'Focus mode: side panels show their content only on hover',
    '专注模式：侧栏只在悬停时显示内容',
    '集中モード：サイドパネルはホバー時だけ内容を表示',
    '집중 모드: 사이드 패널은 마우스를 올렸을 때만 내용 표시',
  ],
});
export function install(ctx: Ctx): void {
  const apply = (on: boolean): void => {
    document.body.classList.toggle('focus-mode', on);
  };
  toggle(ctx, { id: 'focusMode', group: 'reading', label: 'focusMode', apply });
  apply(!!ctx.get('focusMode'));
  const kb = (): void => {
    for (const el of document.querySelectorAll('#shelfmarks, #panel'))
      el.classList.toggle('kb', !!el.querySelector(':focus-visible'));
  };
  const soon = (): void => queueMicrotask(kb);
  for (const type of ['focusin', 'focusout', 'keydown']) document.addEventListener(type, soon, true);
}
