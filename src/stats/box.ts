import type { Ctx } from '../types/ctx.ts';
import { extend } from '../core/lang.ts';
import { t } from '../core/locale.ts';
import { make } from '../ui/dom.ts';
import { EARS, PEEK, SHUT, calm, createFox } from './fox.ts';

extend({
  boxLabel: ['Cardboard box', '纸箱', '段ボール箱', '종이 상자'],
});

const SHY = 6000;

export function createBox(ctx: Ctx) {
  const el = make('button', 'stat-box'),
    fox = createFox();
  let taps = 0,
    timer = 0,
    live = false;
  el.append(fox.el);

  let nudge: Animation | undefined;
  function stir(): void {
    if (calm.matches || !live || taps > 2 || nudge?.playState === 'running' || !el.matches(':hover')) return;
    const tip = (at: number, corner: string, deg: number): Keyframe[] => [
      { offset: at, transformOrigin: corner, transform: 'none', easing: 'cubic-bezier(0.3, 0, 0.3, 1)' },
      {
        offset: at + 0.13,
        transformOrigin: corner,
        transform: `rotate(${deg}deg)`,
        easing: 'cubic-bezier(0.6, 0, 0.9, 0.5)',
      },
      { offset: at + 0.22, transformOrigin: corner, transform: 'none', easing: 'ease-out' },
      { offset: at + 0.26, transformOrigin: corner, transform: 'scaleY(0.97)', easing: 'ease-out' },
      { offset: at + 0.33, transformOrigin: corner, transform: 'none' },
    ];
    nudge = fox.el.firstElementChild!.animate(
      [...tip(0, '17% 90.6%', -6), ...tip(0.4, '83% 90.6%', 4.5), { transform: 'none' }],
      2600,
    );
    nudge.onfinish = stir;
  }
  el.onpointerenter = (e) => e.pointerType !== 'touch' && stir();

  function hop(power: number): void {
    if (calm.matches) return;
    nudge?.cancel();
    const side = taps % 2 ? 1 : -1;
    fox.el.animate(
      [
        { transform: 'none' },
        { transform: 'scale(1.05, 0.92)', offset: 0.18 },
        { transform: `translateY(${-7 * power}%) rotate(${side * 4 * power}deg)`, offset: 0.45 },
        { transform: `rotate(${side * -2 * power}deg) scale(1.04, 0.95)`, offset: 0.75 },
        { transform: 'none' },
      ],
      { duration: 420, easing: 'ease-out' },
    ).onfinish = stir;
  }
  function settle(ms?: number): void {
    taps = 0;
    void fox.to(SHUT, ms).then((done) => done && stir());
  }
  async function enter(): Promise<void> {
    const page = import('./page.ts');
    if ((await fox.greet()) && live) await (await page).open(ctx);
  }
  async function tap(): Promise<void> {
    clearTimeout(timer);
    timer = setTimeout(settle, SHY);
    if (++taps > 5) return (await import('./page.ts')).open(ctx);
    hop(Math.min(taps, 2) / 1.5);
    if (taps === 5) return enter();
    if (taps === 2) await ((await fox.to({ open: 0.32 }, 130)) && fox.to({ open: 0 }, 170));
    else if (taps === 3) await fox.to(EARS);
    else if (taps === 4) await ((await fox.to(PEEK)) && fox.blink());
  }
  el.onclick = () => void tap();
  return {
    el,
    show(): void {
      live = true;
      el.setAttribute('aria-label', t('boxLabel'));
      settle(0);
    },
    hide(): void {
      live = false;
      clearTimeout(timer);
      fox.stop();
    },
  };
}
