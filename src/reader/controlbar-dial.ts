import type { Ctx } from '../types/ctx.ts';
import type { DialHandle, SliderPreset, SliderSpec } from '../ui/dial.ts';
import { t } from '../core/locale.ts';
import { dial } from '../ui/dial.ts';
import { RATES, RATE_STEP, rateOf, stepRate, rateText, rateLabel } from '../core/control.ts';

export function scrollSlider(ctx: Pick<Ctx, 'transport'>): { slider: SliderSpec; presets: SliderPreset[] } {
  const T = () => ctx.transport;
  return {
    slider: {
      min: RATES.scroll.min,
      max: RATES.scroll.max,
      step: RATE_STEP,
      def: 1,
      get: () => T().scrollRate,
      set: (v) => T().setScrollRate(rateOf(v, 'scroll')),
      text: rateLabel,
    },
    presets: RATES.scroll.presets.map((v) => ({ value: v, text: rateLabel(v) })),
  };
}

export function scrollDial(ctx: Pick<Ctx, 'transport'>): DialHandle {
  const T = () => ctx.transport;
  return dial({
    id: 'scrollRate',
    cls: 'cb-rate',
    title: () => t('cbScrollRate'),
    label: () => t('cbScrollRate') + ' ' + rateLabel(T().scrollRate),
    face: (b) => {
      b.textContent = rateText(T().scrollRate);
    },
    click: () => T().setScrollRate(1),
    nudge: (d) => T().setScrollRate(stepRate(T().scrollRate, d, 'scroll')),
    ...scrollSlider(ctx),
  });
}
