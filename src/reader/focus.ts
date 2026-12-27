import type { Ctx } from '../types/ctx.ts';
import { extend } from '../core/lang.ts';
import { toggle } from '../panels/toggle.ts';

extend({
  focusMode: ['Focus mode', '专注模式', '集中モード', '집중 모드'],
  focusModeHint: [
    'Side panels show their content only on hover.',
    '侧栏只在悬停时显示内容。',
    'サイドパネルはホバー時だけ内容を表示します。',
    '사이드 패널은 마우스를 올렸을 때만 내용을 표시합니다.',
  ],
});
export function install(ctx: Ctx): void {
  const apply = (on: boolean): void => {
    document.body.classList.toggle('focus-mode', on);
  };
  toggle(ctx, { id: 'focusMode', group: 'reading', label: 'focusMode', more: 'focusModeHint', apply });
  apply(!!ctx.get('focusMode'));
}
