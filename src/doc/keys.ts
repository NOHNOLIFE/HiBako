import { openDialog } from '../ui/dom.ts';
import { closedBar } from '../ui/gesture.ts';
import { isTyping } from '../ui/keyfocus.ts';
import { isMarkKey } from '../ui/markkey.ts';

export interface ReaderCommands {
  ready(): boolean;
  auto(): void;
  hold(code: string, d: 1 | -1, turn?: boolean): void;
  release(code?: string): void;
  doc(d: 1 | -1): void;
  screen(d: 1 | -1): void;
  edge(end: boolean): void;
  mark: { down(e: KeyboardEvent): void; up(e: KeyboardEvent): void; cancel(): void };
  escape(): void;
}

const DIR: Record<string, 1 | -1> = {
  w: -1,
  arrowup: -1,
  s: 1,
  arrowdown: 1,
  a: -1,
  arrowleft: -1,
  d: 1,
  arrowright: 1,
};

export function bindKeys(cmd: ReaderCommands): void {
  addEventListener('keydown', (e) => {
    if (
      e.isComposing ||
      (e.defaultPrevented && !closedBar(e)) ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      openDialog() ||
      !cmd.ready()
    )
      return;
    const target = e.target instanceof Element ? e.target : null;
    if (isTyping(target) || target?.closest('[popover]')) return;
    const k = e.key.toLowerCase();
    const once = (run: () => void): void => {
      if (!e.repeat) run();
    };
    if (k === ' ' || k === 'enter') once(cmd.auto);
    else if (['w', 's', 'arrowup', 'arrowdown'].includes(k)) {
      if (e.shiftKey) once(() => cmd.doc(DIR[k]));
      else once(() => cmd.hold(e.code, DIR[k]));
    } else if (['a', 'd', 'arrowleft', 'arrowright'].includes(k)) once(() => cmd.hold(e.code, DIR[k], true));
    else if (k === 'pageup' || k === 'pagedown') cmd.screen(k === 'pageup' ? -1 : 1);
    else if (k === 'home' || k === 'end') once(() => cmd.edge(k === 'end'));
    else if (isMarkKey(e)) cmd.mark.down(e);
    else if (k === 'escape') return cmd.escape();
    else return;
    e.preventDefault();
  });
  addEventListener('keyup', (e) => {
    cmd.release(e.code);
    cmd.mark.up(e);
  });
  addEventListener('blur', () => {
    cmd.release();
    cmd.mark.cancel();
  });
}
