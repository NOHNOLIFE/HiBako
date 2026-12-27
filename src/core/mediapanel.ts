import { extend } from './lang.ts';
import { RATES } from './control.ts';

extend({
  mpRate: ['Playback speed', '播放速率', '再生速度', '재생 속도'],
  cbMediaPrev: ['Previous media', '上个媒体', '前のメディア', '이전 미디어'],
  cbMediaNext: ['Next media', '下个媒体', '次のメディア', '다음 미디어'],
});
export const RATE_PRESETS: readonly number[] = RATES.play.presets;
