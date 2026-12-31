import type { Ctx } from '../types/ctx.ts';
import type { MediaApi, MediaPlayer, MediaSubsApi } from './types.ts';
import type { DialHandle, SliderPreset, SliderSpec } from '../ui/dial.ts';
import { t } from '../core/locale.ts';
import { RATES, RATE_STEP, rateOf, rateLabel, rateText, stepRate } from '../core/control.ts';
import { RATE_PRESETS } from '../core/mediapanel.ts';
import { icon, iconButton, setLabel } from '../ui/dom.ts';
import { pressed } from '../ui/ctlbar.ts';
import { dial } from '../ui/dial.ts';
import { GAIN } from './volume.ts';
import * as form from '../ui/form.ts';

function rateSlider(ctx: Pick<Ctx, 'transport'>): { slider: SliderSpec; presets: SliderPreset[] } {
  const { transport } = ctx;
  return {
    slider: {
      min: RATES.play.min,
      max: RATES.play.max,
      step: RATE_STEP,
      def: 1,
      get: () => transport.playRate,
      set: (v) => transport.setPlayRate(rateOf(v, 'play')),
      text: rateLabel,
    },
    presets: RATE_PRESETS.map((v) => ({ value: v, text: rateLabel(v) })),
  };
}
export function rateDial(ctx: Pick<Ctx, 'transport'>): DialHandle {
  const { transport } = ctx;
  return dial({
    id: 'rate',
    cls: 'cb-rate',
    title: () => t('mpRate'),
    label: () => t('mpRate') + ' ' + rateLabel(transport.playRate),
    face: (b) => {
      b.textContent = rateText(transport.playRate);
    },
    click: () => transport.setPlayRate(1),
    nudge: (v) => transport.setPlayRate(stepRate(transport.playRate, v, 'play')),
    ...rateSlider(ctx),
  });
}

type VolumeMedia = Pick<
  MediaApi,
  'volume' | 'muted' | 'setVolume' | 'stepVolume' | 'setMuted' | 'volIcon' | 'gain' | 'setGain'
>;
export function volumeDial(media: VolumeMedia): DialHandle {
  const mute = () => media.setMuted(!media.muted),
    slider: SliderSpec = {
      min: 0,
      max: 100,
      step: 5,
      get: () => (media.muted ? 0 : Math.round(media.volume * 100)),
      set: (v) => media.setVolume(v / 100),
      text: (v) => v + '%',
    };
  return dial({
    id: 'volume',
    title: () => t('cbVolume'),
    label: () => t('cbVolume') + ' ' + slider.text(slider.get()),
    face: (b) => b.replaceChildren(icon(media.volIcon())),
    click: mute,
    nudge: (d) => media.stepVolume(d),
    slider,
    lead: form.iconAct({
      icon: () => media.volIcon(),
      label: () => t(media.muted ? 'cbUnmute' : 'cbMute'),
      click: mute,
      pressed: () => media.muted,
      keep: true,
    }),
    more: form.sliderRow({
      label: () => t('cbGain'),
      slider: { ...GAIN, step: 0.1, def: 1, get: () => media.gain, set: media.setGain, text: rateLabel },
      presets: GAIN.presets.map((v) => ({ value: v, text: rateLabel(v) })),
    }),
  });
}

export function subtitleState(subs: MediaSubsApi, p: MediaPlayer | null) {
  const state = p && subs.state(p),
    label = t(state?.label ?? 'mvSubs');
  const why = !p ? t('cbNoFile') : state?.disabled || p.state === 'failed' ? label : null;
  return { label, pressed: !why && !!state?.pressed, why };
}
export function cueKey(control: MediaSubsApi, player: () => MediaPlayer | null) {
  const button = iconButton('list-search', t('slSearch'), () => {
    const p = player();
    if (p) control.open(p);
  });
  button.dataset.id = 'cues';
  function sync(): void {
    const { why } = subtitleState(control, player());
    button.disabled = !!why;
    setLabel(button, why ?? t('slSearch'));
  }
  return { button, sync };
}
export function subtitleKey(control: MediaSubsApi, player: () => MediaPlayer | null) {
  const button = iconButton('subtitles', t('mvSubs'), () => {
    const p = player();
    if (p) control.press(p, button);
    sync();
  });
  button.dataset.id = 'subs';
  function sync(): boolean {
    const p = player(),
      state = subtitleState(control, p);
    control.anchor(p, button);
    button.disabled = !!state.why;
    pressed(button, state.pressed);
    setLabel(button, state.label);
    return state.pressed;
  }
  return { button, sync, destroy: () => control.release(button) };
}
