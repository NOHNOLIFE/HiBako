import { volumeKey } from '../core/mediakeys.ts';
import { holdTurn } from '../ui/turncue.ts';
import type { TurnCue } from '../ui/turncue.ts';
import { isMarkKey } from '../ui/markkey.ts';
import { isTyping } from '../ui/keyfocus.ts';
import { closedBar } from '../ui/gesture.ts';
import type { Ctx } from '../types/ctx.ts';
import type { MediaHud, MediaPlayer } from './types.ts';

export interface DeckKeysOptions {
  player(): MediaPlayer | null;
  hud: MediaHud;
  turn(d: 1 | -1): TurnCue;
  mark: { down(e: KeyboardEvent): void; up(e: KeyboardEvent): void; cancel(): void };
}
export interface DeckKeysHandle {
  destroy(): void;
}

const UP = ['w', 'arrowup'],
  DOWN = ['s', 'arrowdown'];

export function deckKeys(ctx: Ctx, { player, hud, turn, mark }: DeckKeysOptions): DeckKeysHandle {
  const Q = () => ctx.media.queue,
    M = () => ctx.media;
  let holding: string | null = null,
    turning: { code: string; frame: number; hold: ReturnType<typeof holdTurn> } | null = null;
  function stopHold(): void {
    if (!holding) return;
    holding = null;
    ctx.pageHold.stop();
  }
  function stopTurn(): void {
    if (!turning) return;
    cancelAnimationFrame(turning.frame);
    turning.hold.stop();
    turning = null;
  }
  function startTurn(code: string, d: 1 | -1): void {
    stopTurn();
    const t = (turning = { code, frame: 0, hold: holdTurn(() => turn(d)) });
    const next = (now: number): void => {
      if (turning !== t) return;
      if (document.querySelector('dialog[open]')) return stopTurn();
      if (t.hold.tick(now)) t.frame = requestAnimationFrame(next);
      else turning = null;
    };
    t.frame = requestAnimationFrame(next);
  }
  function stopAll(): void {
    stopHold();
    stopTurn();
    mark.cancel();
  }
  function down(e: KeyboardEvent): void {
    if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
    if (document.querySelector('dialog[open]')) return;
    const tg = e.target instanceof Element ? e.target : null;
    if (isTyping(tg) || tg?.closest('.deck-menu,[popover]')) return;
    const k = e.key,
      low = k.toLowerCase(),
      vertical = UP.includes(low) ? -1 : DOWN.includes(low) ? 1 : 0;
    if (k === ' ' || k === 'Enter') {
      if (!e.repeat) {
        if (Q().track()) Q().toggle();
        else Q().start();
      }
    } else if (['arrowleft', 'arrowright', 'a', 'd'].includes(low)) {
      if (!e.repeat && !holding && Q().track()) {
        holding = e.code;
        ctx.pageHold.start(low === 'arrowleft' || low === 'a' ? -1 : 1, player(), hud);
      }
    } else if (vertical) {
      if (!e.repeat) {
        if (e.shiftKey) Q().step(vertical);
        else startTurn(e.code, vertical);
      }
    } else if (isMarkKey(e)) mark.down(e);
    else if (!e.shiftKey && volumeKey(e)) M().stepVolume(volumeKey(e), hud);
    else return;
    e.preventDefault();
    e.stopPropagation();
  }
  function esc(e: KeyboardEvent): void {
    if (
      (e.defaultPrevented && !closedBar(e)) ||
      e.key !== 'Escape' ||
      e.isComposing ||
      e.repeat ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      e.shiftKey
    )
      return;
    if (e.target instanceof Element && e.target.closest('input,textarea,[contenteditable="true"]')) return;
    if (
      document.querySelector(
        '.hover-pop:popover-open:not(.leaving), [popover="auto"]:popover-open:not(.leaving), dialog[open]',
      )
    )
      return;
    e.preventDefault();
    e.stopPropagation();
    if (!closedBar(e)) ctx.deck.exit();
  }
  function up(e: KeyboardEvent): void {
    mark.up(e);
    if (e.code === turning?.code) stopTurn();
    if (!holding || e.code !== holding) return;
    stopHold();
    e.stopPropagation();
  }
  addEventListener('keydown', esc, true);
  addEventListener('keydown', down);
  addEventListener('keyup', up);
  window.addEventListener('blur', stopAll);
  return {
    destroy() {
      stopAll();
      removeEventListener('keydown', esc, true);
      removeEventListener('keydown', down);
      removeEventListener('keyup', up);
      window.removeEventListener('blur', stopAll);
    },
  };
}
