import { screenArea, STAGES, windowRect } from '../core/deck.ts';
import { extend } from '../core/lang.ts';
import { t } from '../core/locale.ts';
import type { Ctx } from '../types/ctx.ts';
import type { Stage, WindowRect, WindowSize } from '../types/prefs.ts';
import type { PageId } from '../types/route.ts';
import { iconButton, make, say, setIcon, setLabel } from './dom.ts';
import { pinnedSpace } from './edgepins.ts';
import { hoverPop } from './hoverpop.ts';
import { toolButton } from './topbar.ts';

extend({
  winTitle: ['Window', '窗口', 'ウィンドウ', '창'],
  winSize: ['Recommended size', '推荐大小', '推奨サイズ', '권장 크기'],
  winFixed: [
    'The window is maximized or full screen',
    '窗口已最大化或全屏',
    'ウィンドウが最大化または全画面です',
    '창이 최대화 또는 전체 화면 상태입니다',
  ],
});

export function frameFor(ctx: Ctx, page: PageId, stage: Stage, base: WindowRect): WindowRect {
  const z = ctx.host.windows.frame.zoom(),
    scaled = <T extends WindowSize>(s: T): T => ({ ...s, width: s.width * z, height: s.height * z });
  return windowRect(
    scaled(stage),
    scaled(pinnedSpace(ctx, page)),
    ctx.deck.frame.chrome(),
    base,
    screenArea(globalThis.screen),
  );
}

export function fitWindow(ctx: Ctx): void {
  const { frame } = ctx.deck,
    page = ctx.route.current();
  if (!frame.can()) return say(t('winFixed'));
  frame.apply(frameFor(ctx, page, page === 'player' ? ctx.deck.stage() : STAGES.view, frame.rect()));
}

export function windowKey({ host }: Pick<Ctx, 'host'>, signal?: AbortSignal): HTMLElement[] {
  const { isAppWindow, frame, fullscreen } = host.windows;
  if (!isAppWindow) return [toolButton(['full-enter', 'full-exit'], 'full', { act: 'full', id: 'full' })];
  const button = toolButton(['win-size', 'full-exit'], 'winSize', { act: 'winSize', id: 'winSize' }),
    pop = make('div', 'cycle-pop'),
    item = (name: string, act: string): HTMLButtonElement => {
      const b = iconButton(name, '', () => handle.hide());
      b.dataset.act = act;
      return b;
    },
    size = item('win-size', 'winSize'),
    full = item('full-enter', 'full'),
    handle = hoverPop(button, pop, sync, () => t('winTitle'));
  pop.append(size, full);
  button.addEventListener('click', () => handle.hide());
  function sync(): void {
    const on = fullscreen.active(),
      why = frame.can() ? '' : t('winFixed');
    button.dataset.act = on ? 'full' : 'winSize';
    setLabel(button, t(button.dataset.act));
    button.classList.toggle('off', !!why && !on);
    setLabel(size, t('winSize'));
    size.setAttribute('aria-disabled', String(!!why));
    if (why) size.dataset.tip = why;
    setLabel(full, t('full'));
    setIcon(full, on ? 'full-exit' : 'full-enter');
    full.setAttribute('aria-pressed', String(on));
  }
  sync();
  addEventListener('resize', sync, { signal });
  const off = fullscreen.onChange(sync);
  signal?.addEventListener('abort', off);
  return [button, pop];
}
