import type { Ctx } from '../types/ctx.ts';
import { t } from '../core/locale.ts';
import { hideCue, showCue } from './cue.ts';
import type { CueWhere } from './cue.ts';
import { safe } from './dom.ts';

export interface MarkKeyTarget {
  add(): Promise<boolean>;
  range?(): Promise<unknown> | undefined;
  spot(): CueWhere | null;
  step(d: 1 | -1): void;
}
interface Press {
  code: string;
  d: 1 | -1;
  done: boolean;
  show: number;
  add: number;
}
const SHOW = 150,
  ADD = 550;

export const isMarkKey = (e: KeyboardEvent): boolean => e.code === 'Backslash' || e.key.toLowerCase() === 'f';

export function markKey(ctx: Ctx, marks: () => MarkKeyTarget | null) {
  let press: Press | null = null;
  function cancel(): void {
    if (!press) return;
    clearTimeout(press.show);
    clearTimeout(press.add);
    if (!press.done) {
      ctx.ring.hide();
      hideCue();
    }
    press = null;
  }
  return {
    down(e: KeyboardEvent): void {
      if (e.repeat || press) return;
      const m = marks(),
        sec = e.shiftKey,
        p: Press = (press = { code: e.code, d: sec ? -1 : 1, done: false, show: 0, add: 0 });
      if (!m || (sec && !m.range)) return;
      p.show = setTimeout(() => {
        ctx.ring.show(sec ? 'bm-section' : 'bookmark', t(sec ? 'rangeKeep' : 'bmKeep'));
        const where = marks()?.spot();
        if (where) showCue(where, { tone: sec ? 'virt' : 'mark' });
      }, SHOW);
      p.add = setTimeout(() => {
        p.done = true;
        void safe(async () => {
          const cur = marks();
          if (sec) {
            ctx.ring.hide();
            hideCue();
            await cur?.range?.();
          } else if (await cur?.add()) ctx.ring.done('check', t('bmAdded'));
          else ctx.ring.hide();
        })();
      }, ADD);
    },
    up(e: KeyboardEvent): void {
      if (!press || e.code !== press.code) return;
      const p = press;
      cancel();
      if (!p.done) marks()?.step(p.d);
    },
    cancel,
  };
}
