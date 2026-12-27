import type { Ctx } from '../types/ctx.ts';
import type { MediaPlayer, MediaSelectEvent, MediaState } from './types.ts';
import { selectAfter } from '../core/selection.ts';

export function install(ctx: Ctx, S: MediaState): void {
  const { main } = ctx;
  const viewOf = (): Ctx['view'] => ctx.view;
  function setTrack(p: MediaPlayer | null | undefined, stay = false): void {
    const old = S.track;
    const next = p ?? null;
    if (next === old) return;
    if (old) {
      old.wantPlay = false;
      if (!old.el.paused) old.el.pause();
      old.node.classList.remove('selected');
    }
    S.track = next;
    next?.node.classList.add('selected');
    const wasOut = S.stage.where() === 'out';
    if (!stay) S.chooseStage();
    if (old) {
      S.seat(old);
      if (!S.hosted(old)) S.dispose(old);
      else if (!old.visible && (old.state === 'loading' || old.state === 'ready')) S.unload(old);
    }
    if (next) S.seat(next);
    S.markNow();
    ctx.emit('media', 'track');
    if (wasOut || S.stage.where() === 'out') S.stageChanged();
  }
  const select = (p: MediaPlayer | null, type = 'press', { stay = false }: { stay?: boolean } = {}): void =>
    setTrack(selectAfter(S.track, { type, player: p }), stay);
  const release = (p: MediaPlayer): void => setTrack(selectAfter(S.track, { type: 'gone', player: p }), true);
  const after = (e: MediaSelectEvent): void =>
    setTrack(selectAfter(S.track, { auto: S.track?.by === 'auto' || S.track?.by === 'walk', ...e }), true);
  const middle = (p: MediaPlayer): number => viewOf().base + p.node.offsetTop + p.node.offsetHeight / 2;
  const inView = (p: MediaPlayer): boolean => {
    if (!S.hosted(p) || p.book !== ctx.current) return false;
    const y = middle(p),
      top = viewOf().top;
    return y >= top && y <= top + main.clientHeight;
  };
  function here(): MediaPlayer | null {
    const p = S.focusFile()?.player;
    return p && p.state !== 'failed' ? p : null;
  }
  const pick = (): MediaPlayer | null => {
    const p = here();
    return p && S.playable(p.page) ? p : null;
  };
  Object.assign(S, {
    select,
    release,
    after,
    stop: () => setTrack(null, true),
    inView,
    here,
    pick,
  });
}
