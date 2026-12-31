import type { Ctx } from '../types/ctx.ts';
import type { MediaPlayer, MediaState } from './types.ts';
import { deckAudio } from './deckaudio.ts';
import type { DeckAudioHandle } from './deckaudio.ts';
import { subtitleState } from './rows.ts';

export function install(ctx: Ctx, S: MediaState): void {
  const box = ctx.make('div', 'mv-stage');
  let stage: DeckAudioHandle | null = null,
    on: MediaPlayer | null = null;
  const keys = S.playKeys(() => on);
  function sync(): void {
    const { view } = ctx,
      page = view.single && ctx.route.current() === 'reader' ? view.book?.pages[view.selected] : null,
      found = page && S.find(view.book!, page),
      p = found?.card && S.hosted(found) && found.state !== 'failed' ? found : null;
    if (p !== on || (p && box.parentNode !== p.card)) {
      on = p;
      if (p) {
        const foot = p.card!.lastElementChild!;
        foot.before(box);
        foot.prepend(keys.open, keys.play);
      } else for (const el of [box, keys.open, keys.play]) el.remove();
    }
    if (!p) return stage?.sync(null);
    keys.sync();
    stage ??= deckAudio(ctx, box);
    stage.sync({
      book: p.book,
      page: p.page,
      player: p,
      playing: p.state === 'ready' && !p.el.paused,
      hasSubs: subtitleState(ctx.media.subs, p).pressed,
    });
  }
  ctx.on('media', (key) => {
    if (key !== 'time' && key !== 'volume') sync();
  });
  ctx.on('transport', (field) => {
    if (field === 'single') sync();
  });
  ctx.on('cover', (book) => stage?.cover(book));
  ctx.on('lang', sync);
  ctx.route.on(sync);
}
