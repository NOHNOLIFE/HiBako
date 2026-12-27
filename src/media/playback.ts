import type { MediaPlayer, MediaState, PlayOrigin } from './types.ts';
import type { FinishReason, PlaybackRun } from '../core/playback.ts';
import { PlaybackRuns } from '../core/playback.ts';

export function playback(p: MediaPlayer, S: MediaState, valid: () => boolean) {
  const { el } = p,
    runs = new PlaybackRuns<PlayOrigin>();
  let pending: PlaybackRun<PlayOrigin> | null = null,
    hop = false,
    detach: (() => void) | null = null;

  function suspend(): void {
    detach?.();
    detach = null;
    if (pending) runs.suspend(pending);
  }
  function request(replay = false, skip = false): void {
    suspend();
    pending = runs.request(p.loadId, (p.by ??= 'user'), replay);
    hop = skip;
    p.done = p.userPaused = false;
  }
  function finish(run: PlaybackRun<PlayOrigin>, reason: FinishReason): boolean {
    if (pending !== run || !valid() || p.userPaused || p.by !== run.by) return false;
    const failed = reason === 'failed';
    if (
      !runs.finish(run, reason, {
        loadId: p.loadId,
        by: p.by,
        paused: el.paused,
        seeking: el.seeking,
        ended: el.ended && Number.isFinite(el.duration) && el.currentTime >= el.duration - 0.001,
        atRangeEnd: !failed && el.currentTime >= (S.clipOf(p)?.b ?? Infinity),
        failed: failed || !!el.error,
      })
    )
      return false;
    pending = null;
    suspend();
    if (!failed) {
      p.done = true;
      if (!el.paused) el.pause();
      S.forget(p.page);
      S.remember(p, 'ended');
      S.render(p);
      S.notify(p, 'ended');
      if (!pending && S.track === p && p.done) S.finished(p, false);
    }
    return true;
  }
  function fail(): boolean {
    return !!pending && finish(pending, 'failed') && hop && S.track === p;
  }
  function bind(external = false): void {
    if (!pending || pending.by !== p.by) request();
    const run = pending!,
      mount = p.mountId,
      ctl = new AbortController();
    let timer = 0,
      started = false,
      confirmed = false;
    detach = () => {
      ctl.abort();
      clearTimeout(timer);
    };
    const live = () =>
      !ctl.signal.aborted && mount === p.mountId && p.state === 'ready' && pending === run && p.by === run.by;
    const listen = (name: string, f: () => void) =>
      el.addEventListener(
        name,
        () => {
          if (live()) f();
        },
        { signal: ctl.signal },
      );
    function check(sample = false): void {
      if (!live() || el.paused || el.seeking || el.error || !started || p.userPaused || !valid()) return;
      if (!confirmed) {
        if (!runs.confirm(run)) return;
        confirmed = true;
        S.remember(p, 'begin');
      }
      clearTimeout(timer);
      const c = S.clipOf(p),
        t = el.currentTime;
      if (c) {
        if (t >= c.b) {
          finish(run, 'range');
          return;
        }
        if (t < c.a - 0.001) return S.selfSeek(p, c.a);
        if (el.playbackRate > 0 && c.b < el.duration) {
          const ms = ((c.b - t) * 1000) / el.playbackRate;
          if (ms < 1000) timer = setTimeout(check, Math.max(10, ms));
        }
      }
      if (sample) S.remember(p, 'play');
    }
    const playing = () => {
      started = true;
      check();
    };
    listen('playing', playing);
    listen('timeupdate', () => check(true));
    listen('seeked', () => {
      S.remember(p, 'position');
      check();
    });
    listen('ratechange', check);
    listen('pause', () => {
      if (!el.paused || el.ended || el.error || !valid()) return;
      suspend();
      hop = false;
      S.rest(p.page, el.currentTime);
      S.remember(p, 'pause');
      S.render(p);
      S.notify(p, 'pause');
    });
    listen('ended', () => {
      if (el.ended && el.paused) finish(run, 'native');
    });
    if (!external)
      void el.play().then(playing, (e: unknown) => {
        if (!live() || !valid() || el.error) return;
        const name = (e as { name?: string } | null)?.name;
        if (name !== 'AbortError' && name !== 'NotAllowedError') console.warn(e);
        if (!el.paused) return;
        runs.cancel(run);
        pending = null;
        suspend();
        S.render(p);
        S.notify(p, 'pause');
      });
  }
  function playEvent(): void {
    if (!detach) {
      request();
      bind(true);
    }
    S.posterEvent(p, 'play');
    for (const q of S.all()) if (q !== p && !q.el.paused) q.el.pause();
    S.render(p);
    S.notify(p, 'play');
  }
  return { request, bind, playEvent, suspend, fail };
}
