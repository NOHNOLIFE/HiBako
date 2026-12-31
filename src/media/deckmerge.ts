import { extend } from '../core/lang.ts';
import { MINUTES } from '../core/stitch.ts';
import { iconButton, make, setLabel } from '../ui/dom.ts';
import { select, toggle } from '../ui/form.ts';
import { hoverPop } from '../ui/hoverpop.ts';
import type { Ctx } from '../types/ctx.ts';

extend({
  deckMerge: ['Joined progress bar', '拼接进度条', '連結シークバー', '진행 바 이어붙이기'],
  deckMergeOn: [
    'Joined progress bar: {n} min',
    '拼接进度条：{n} min',
    '連結シークバー：{n} min',
    '진행 바 이어붙이기: {n} min',
  ],
  deckMergeSpan: ['Joined length', '拼接时长', '連結の長さ', '이어붙일 길이'],
  deckMergeForce: ['Split long media', '切开长媒体', '長いメディアを分割', '긴 미디어 나누기'],
  deckMergeOff: [
    'Turn on the joined progress bar first',
    '请先开启拼接进度条',
    '先に連結シークバーをオンにしてください',
    '먼저 진행 바 이어붙이기를 켜세요',
  ],
  deckMergeReading: [
    'Reading lengths {k} / {n}',
    '正在读取时长 {k} / {n}',
    '長さを読み込み中 {k} / {n}',
    '길이 읽는 중 {k} / {n}',
  ],
});

export interface MergeButtonHandle {
  button: HTMLButtonElement;
  pop: HTMLElement;
  refresh(): void;
  destroy(): void;
}

export function mergeButton(ctx: Ctx): MergeButtonHandle {
  const { t, fmt } = ctx;
  const M = () => ctx.media.merge;
  const flip = (): void => M().set({ on: !M().on });
  const button = iconButton('merge-bar', t('deckMerge'), flip),
    pop = make('div', 'cb-pop deck-merge-pop'),
    note = make('small', 'deck-merge-note');
  button.dataset.id = 'merge';
  const main = toggle({ label: () => t('deckMerge'), get: () => M().on, set: flip }),
    span = select({
      label: () => t('deckMergeSpan'),
      options: () => MINUTES.map((n) => ({ value: String(n), label: n + ' min' })),
      get: () => String(M().minutes),
      set: (v) => M().set({ on: true, minutes: MINUTES.find((n) => String(n) === v)! }),
    }),
    force = toggle({
      label: () => t('deckMergeForce'),
      get: () => M().on && M().force,
      set: (v) => M().set({ force: v }),
      why: () => (M().on ? null : t('deckMergeOff')),
    });
  pop.append(main.el, force.el, span.el, note);
  const hover = hoverPop(button, pop, refresh);
  const unwatch = M().watch();

  function refresh(): void {
    const m = M(),
      p = m.on ? m.pending : null;
    button.setAttribute('aria-pressed', String(m.on));
    note.hidden = !p;
    note.textContent = p ? fmt('deckMergeReading', { k: p.known, n: p.total }) : '';
    setLabel(
      button,
      m.on ? fmt('deckMergeOn', { n: m.minutes }) + (m.force ? ' · ' + t('deckMergeForce') : '') : t('deckMerge'),
    );
    if (p) button.dataset.pending = p.known + '/' + p.total;
    else delete button.dataset.pending;
    main.sync();
    force.sync();
    span.sync();
  }
  refresh();
  return {
    button,
    pop,
    refresh,
    destroy() {
      unwatch();
      hover.hide();
    },
  };
}
