import type { Ctx } from '../types/ctx.ts';
import type { MediaPlayer, MediaState } from './types.ts';
import { extend } from '../core/lang.ts';
import { autoplayOk } from '../core/control.ts';

extend({
  mvAutoplayComic: [
    'Autoplay videos: not available in Image mode, switch the scroll mode first',
    '自动播放视频：图片模式下不可用，请先切换滚动模式',
    '動画の自動再生：画像モードでは使えません。スクロールモードを切り替えてください',
    '동영상 자동 재생: 이미지 모드에서는 사용할 수 없습니다. 스크롤 모드를 먼저 바꾸세요',
  ],
});
const DWELL = 300;

export function install(ctx: Ctx, S: MediaState): void {
  const { main, get } = ctx,
    { players } = S;
  let armed = false,
    aim: MediaPlayer | null = null,
    timer = 0;
  const passing = (p: MediaPlayer | null): p is MediaPlayer => p?.by === 'auto' || p?.by === 'walk';
  function drop(p: MediaPlayer): void {
    p.wantPlay = false;
    if (p.state === 'ready' && !p.el.paused) p.el.pause();
  }
  function watch() {
    const tr = S.track;
    if (passing(tr) && !S.inView(tr)) {
      drop(tr);
      S.after({ type: 'view', inView: false });
    }
    for (const p of S.all()) {
      if (!(p.wantPlay || p.userPaused || p.done)) continue;
      if (S.inView(p)) continue;
      p.userPaused = false;
      if (p === S.track) continue;
      p.wantPlay = false;
      p.done = false;
    }
  }
  const allowed = () =>
    get('autoplay') === true &&
    autoplayOk(ctx.transport.mode) &&
    ctx.view.activity != null &&
    ctx.route.current() === 'reader' &&
    !ctx.doc?.on &&
    !document.hidden;
  function centred(): MediaPlayer | null {
    const { view } = ctx;
    if (view.single) {
      const p = S.pick();
      return p?.kind === 'video' ? p : null;
    }
    const H = main.clientHeight,
      starts = view.panes[0].starts,
      focus = S.focusFile(),
      far = (i: number): number =>
        Math.abs(Math.min(view.max, Math.max(0, (starts[i] + starts[i + 1] - H) / 2)) - view.top);
    let best: MediaPlayer | null = null,
      near = Math.min(H / 4, focus ? far(focus.i) : H);
    for (const p of players.values()) {
      if (p.kind !== 'video' || p.book !== ctx.current) continue;
      const gap = far(Number(p.node.dataset.n) - 1);
      if (gap <= near) [best, near] = [p, gap];
    }
    return best;
  }
  S.cancelAuto = () => {
    clearTimeout(timer);
    aim = null;
  };
  function check(): void {
    const p = armed && allowed() && !ctx.transport.running ? centred() : null;
    if (p === aim) return;
    S.cancelAuto();
    if (!p) return;
    aim = p;
    const { activity } = ctx.view;
    timer = setTimeout(() => {
      if (ctx.view.activity !== activity || !allowed() || ctx.transport.running || centred() !== p)
        return S.cancelAuto();
      if (p.userPaused || p.done || S.on(p) || ctx.media.run.busy()) return;
      S.land(Number(p.node.dataset.n) - 1);
      ctx.media.run.play(p.page, 'auto');
    }, DWELL);
  }
  main.addEventListener(
    'scroll',
    () => {
      watch();
      check();
    },
    { passive: true },
  );
  ctx.on('media', (key) => {
    if (key === 'focus' && ctx.view.single) check();
  });
  ctx.on('kv', (key) => {
    if (key === 'autoplay') check();
  });
  for (const type of ['keydown', 'pointerdown', 'wheel'] as const)
    window.addEventListener(
      type,
      (e) => {
        if (e.isTrusted) armed = true;
      },
      { capture: true, passive: true },
    );
  ctx.on('select', () => {
    S.cancelAuto();
    armed = false;
    const tr = S.track;
    if (passing(tr)) drop(tr);
    S.after({ type: 'book' });
  });

  ctx.prefs.runtime('autoplay', false);
  S.autoplayOn = allowed;
}
