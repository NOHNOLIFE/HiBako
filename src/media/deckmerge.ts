import { extend } from '../core/lang.ts';
import { MINUTES } from '../core/stitch.ts';
import { iconButton, make, setLabel } from '../ui/dom.ts';
import { select, toggle } from '../ui/form.ts';
import { hoverPop } from '../ui/hoverpop.ts';
import type { Ctx } from '../types/ctx.ts';

extend({
  deckMerge: ['Merged progress bar', '合并进度条', '連結シークバー', '진행 바 합치기'],
  deckMergeOn: [
    'Merged progress bar: {n} min',
    '合并进度条：{n} 分钟',
    '連結シークバー：{n} 分',
    '진행 바 합치기: {n}분',
  ],
  deckMergeSpan: ['Length', '时长', '長さ', '길이'],
  deckMergeMin: ['{n} min', '{n} 分钟', '{n} 分', '{n}분'],
  deckMergeForce: ['Cut strictly', '强制切分', '厳密に区切る', '엄격하게 자르기'],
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
      options: () => MINUTES.map((n) => ({ value: String(n), label: fmt('deckMergeMin', { n }) })),
      get: () => String(M().minutes),
      set: (v) => M().set({ on: true, minutes: MINUTES.find((n) => String(n) === v)! }),
    }),
    force = toggle({
      label: () => t('deckMergeForce'),
      get: () => M().on && M().force,
      set: (v) => M().set({ on: true, force: v }),
    });
  pop.append(main.el, span.el, force.el, note);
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
    span.sync();
    force.sync();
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
