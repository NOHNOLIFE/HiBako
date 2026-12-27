import type { Ctx } from '../types/ctx.ts';

const TICK = 5000,
  TELL = 20_000;
const INPUT = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'scroll'] as const;

export function watchIdle(ctx: Ctx, idle: (ms: number) => boolean): (back: () => void) => void {
  const { windows } = ctx.host,
    channel = windows.channel('mv-idle');
  let last = Date.now(),
    told = 0,
    waiting: (() => void) | null = null;
  const tell = (): void => {
    last = told = Date.now();
    channel?.post('active');
  };
  const active = (): void => {
    last = Date.now();
    if (last - told >= TELL) tell();
  };
  channel?.onMessage(() => (last = Date.now()));
  for (const type of INPUT)
    addEventListener(
      type,
      () => {
        active();
        waiting?.();
        waiting = null;
      },
      { capture: true, passive: true },
    );
  const playing = (): boolean =>
    ctx.transport.running ||
    ctx.player.list().some((p) => !p.el.paused) ||
    [...document.querySelectorAll<HTMLMediaElement>('video, audio')].some((el) => !el.paused);
  async function check(): Promise<void> {
    if (playing()) return active();
    if (windows.isHidden() || document.querySelector('dialog[data-mask][open]')) return;
    const release = windows.locks ? await windows.locks.tryRequest('mv-idle') : () => {};
    if (!release) return;
    if (idle(Date.now() - last)) tell();
    setTimeout(release, 500);
  }
  setInterval(() => void check(), TICK);
  windows.onVisibility((hidden) => {
    if (!hidden) void check();
  });
  return (back) => (waiting = back);
}
