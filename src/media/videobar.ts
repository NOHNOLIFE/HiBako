import type { Ctx } from '../types/ctx.ts';
import type { MediaPlayer, MediaState } from './types.ts';
import { leaveWatch } from '../ui/edge.ts';
import { hoverGate } from '../ui/hoverintent.ts';

const AWAKE = 2000,
  LEAVE = 220,
  REACH = 42;

export function install(ctx: Ctx, S: MediaState): void {
  const { main, make } = ctx;
  let p: MediaPlayer | null = null,
    awake = false,
    near = false,
    asleep = 0;
  const keys = S.playKeys(() => p),
    seek = make('div', 'cb-seek'),
    info = make('div', 'cb-info'),
    row = make('div', 'cb-line cb-video'),
    box = make('div', 'bar-extra bar-apart surf');
  row.hidden = true;
  keys.play.classList.add('cb-main');
  row.append(keys.open, keys.play, seek, info);
  box.append(row);
  ctx.media.videoRow = box;

  function target(): MediaPlayer | null {
    const tr = S.track,
      q = tr?.kind === 'video' && S.watching(tr) ? tr : S.focusFile()?.player;
    return q?.kind === 'video' && q.state !== 'failed' ? q : null;
  }
  const held = (): boolean => !!row.querySelector('.mv-bar:active, .mv-step:active');
  function sync(): void {
    if (held()) return;
    const bar = ctx.controlBar,
      q = bar.showing() && (awake || !bar.docked()) ? target() : null;
    row.hidden = !q;
    main.classList.toggle('video-row', !!q);
    if (!q) return;
    if (q !== p) {
      p = q;
      seek.replaceChildren(q.bar);
      info.replaceChildren(q.clockEl.box);
    }
    keys.sync();
  }
  function show(on: boolean): void {
    awake = on;
    sync();
  }
  S.wake = () => {
    clearTimeout(asleep);
    asleep = setTimeout(function doze() {
      if (held()) asleep = setTimeout(doze, AWAKE);
      else if (!near) show(false);
    }, AWAKE);
    show(true);
  };

  const gate = hoverGate(() => show((near = true)));
  function inside(e: PointerEvent): boolean {
    if (!(e.target instanceof Element)) return false;
    if (e.target.closest('#bottombar')) return true;
    const r = ctx.bottomBar.el.getBoundingClientRect();
    return main.contains(e.target) && e.clientY >= r.top - REACH && e.clientX >= r.left && e.clientX <= r.right;
  }
  const leaving = leaveWatch({
    leave: LEAVE,
    inside,
    idle: () => !held(),
    close: () => show((near = false)),
  });
  document.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType === 'touch' || !ctx.controlBar.docked()) return;
      if (near) leaving.watch(e);
      else if (inside(e)) gate.arm(ctx.bottomBar.el, { moved: true });
      else gate.stop();
    },
    { passive: true },
  );
  main.addEventListener(
    'pointerdown',
    (e) => {
      const q = e.pointerType !== 'mouse' && e.target instanceof Element && S.playerOf(e.target.closest('.page.video'));
      if (q) S.wake(q);
    },
    { passive: true },
  );
  ctx.on('controlbar', sync);
  ctx.on('media', (key) => key !== 'time' && key !== 'volume' && sync());
  ctx.on('select', () => void setTimeout(sync));
  ctx.on('lang', sync);
}
