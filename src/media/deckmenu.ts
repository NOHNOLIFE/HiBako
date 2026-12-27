import type { Ctx } from '../types/ctx.ts';
import type { FileRef } from '../types/panes.ts';
import type { MediaPlayer } from './types.ts';
import { mediaKeys } from '../marks/panel.ts';
import { markPanel } from '../ui/floatpanel.ts';

export function deckMenu(ctx: Ctx, stage: HTMLElement, track: () => MediaPlayer | null, signal: AbortSignal): void {
  let p: MediaPlayer | null = null;
  const file = (): FileRef | null => p && { book: p.book, page: p.page };
  const menu = markPanel({
    ctx,
    content: stage,
    source: ctx.marks.playing(file),
    keys: mediaKeys(ctx, file, () => p ?? undefined),
    signal,
  });
  stage.addEventListener('contextmenu', (e) => {
    const now = track();
    if (!now || now.state === 'failed') return;
    p = now;
    menu.open(e.clientX, e.clientY, ctx.marks.spotHere(p));
  });
}
