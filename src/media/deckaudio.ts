import type { Book, Page } from '../types/model.ts';
import type { Ctx } from '../types/ctx.ts';
import type { MediaPlayer } from './types.ts';
import { shownName } from '../core/model.ts';
import { cueIndex, cuesAt } from '../core/subtitles.ts';
import type { Cue } from '../core/subtitles.ts';
import { artBook } from './art.ts';
import { tap } from '../ui/dragscroll.ts';
import { panelHead } from '../ui/filepanel.ts';
import { blank, loadPic, setPic } from '../ui/pic.ts';
import { swatch } from '../ui/swatch.ts';
import { coverFx } from './coverfx.ts';
import type { CaptureMediaElement } from './wave.ts';

export interface DeckAudioState {
  book: Book;
  page: Page;
  player: MediaPlayer | null;
  playing: boolean;
  hasSubs: boolean;
}

export interface DeckAudioHandle {
  sync(next: DeckAudioState | null): void;
  cover(book: Book): void;
  destroy(): void;
}

const COVER = 224;

export function deckAudio(ctx: Ctx, host: HTMLElement, locate?: () => void): DeckAudioHandle {
  const { make } = ctx;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const root = make('div', 'deck-audio'),
    now = make('div', 'deck-now'),
    lyrics = make('div', 'deck-lyrics'),
    art = make('span', 'deck-art'),
    fx = coverFx();
  let artUrl: string | null = null,
    name: HTMLElement = make('span');
  fx.box.setAttribute('role', 'button');
  fx.box.lastElementChild!.before(art);
  now.append(fx.box, name);
  root.append(now, lyrics);
  let aimed = false;
  tap(root, (e, down) => {
    const el = down.target as Element,
      row = el.closest('.deck-lyrics > p');
    if (el.closest('.deck-name')) return locate?.();
    if (e.detail > 1) {
      if (aimed && player) ctx.media.subs.open(player);
      aimed = false;
      return;
    }
    aimed = !!row;
    if (row && player && cues) ctx.player.api.seek(player, cues[[...lyrics.children].indexOf(row)].start);
  });

  let mounted = false,
    curPage: Page | null = null,
    curBook: Book | null = null,
    player: MediaPlayer | null = null,
    curEl: CaptureMediaElement | null = null,
    hasSubs = false,
    coverToken = 0;

  async function updateCover(book: Book, page: Page): Promise<void> {
    const token = ++coverToken,
      late = (): boolean => token !== coverToken,
      pic = await ctx.pic.find(book, page);
    if (late()) return;
    void ctx.artwork.look(book, page);
    blank(art, 'audio');
    if (pic && pic.url === artUrl) return;
    const img = await loadPic(art, pic?.url),
      dots = img && (await swatch(pic!.url));
    if (late()) return;
    artUrl = img ? pic!.url : null;
    art.classList.remove('pending');
    fx.tint(dots);
    if (!img || !pic?.from) return;
    const { naturalWidth: w, naturalHeight: tall } = img;
    if (COVER * devicePixelRatio <= Math.min(w, tall)) return;
    try {
      const size = Math.round(COVER * Math.min(devicePixelRatio, 2)),
        { blob } = await ctx.makeThumb(await ctx.resolver.openImage(pic.from.book, pic.from.page), { size });
      if (late()) return;
      const fine = URL.createObjectURL(blob);
      await loadPic(art, fine);
      URL.revokeObjectURL(fine);
    } catch {}
  }

  let cues: readonly Cue[] | null = null,
    lit: Element[] = [],
    goal = 0;
  function follow(jump = false): void {
    const next = hasSubs && player ? ctx.media.subs.cues(player) : null;
    if (next !== cues) {
      cues = next;
      lit = [];
      jump = true;
      lyrics.replaceChildren(...(cues ?? []).map((c) => make('p', '', c.text)));
    }
    if (!cues?.length || !curEl) return;
    const t = curEl.currentTime,
      on = cuesAt(cues, t).map((c) => cues!.indexOf(c));
    if (!on.length && t >= cues[0].start) on.push(cueIndex(cues, t));
    const rows = on.map((i) => lyrics.children[i]);
    if (rows.length !== lit.length || rows.some((r, k) => r !== lit[k])) {
      for (const r of lit) r.classList.remove('on');
      for (const r of rows) r.classList.add('on');
      lit = rows;
    }
    const i = on[0] ?? 0,
      row = lyrics.children[i] as HTMLElement,
      h = lyrics.clientHeight,
      tall = row.offsetHeight,
      { start, end } = cues[i],
      read = Math.max(0, tall - h * 0.7) * Math.min(1, Math.max(0, (t - start) / (end - start || 1))),
      top = Math.max(0, row.offsetTop - Math.max(h * 0.1, Math.min(h * 0.3, (h - tall) / 2)) + read);
    if (!jump && Math.abs(top - goal) < 2) return;
    const far = Math.abs(top - lyrics.scrollTop) > h * 1.5;
    goal = top;
    lyrics.scrollTo({ top, behavior: jump || far || reduce.matches ? 'instant' : 'smooth' });
  }
  const onTime = (): void => follow();
  function bind(el: CaptureMediaElement | null): void {
    for (const type of ['timeupdate', 'seeked']) {
      curEl?.removeEventListener(type, onTime);
      el?.addEventListener(type, onTime);
    }
    curEl = el;
  }

  const ro = new ResizeObserver(() => {
    if (mounted) follow(true);
  });
  ro.observe(lyrics);

  function clear(): void {
    if (!mounted) return;
    mounted = false;
    coverToken++;
    bind(null);
    curPage = null;
    curBook = null;
    player = null;
    hasSubs = false;
    follow();
    fx.play(null, false);
    root.remove();
  }

  return {
    sync(next) {
      if (!next) return clear();
      const { book, page } = next;
      if (!mounted) {
        mounted = true;
        setPic(art, null);
        artUrl = null;
        art.classList.add('pending');
        host.replaceChildren(root);
      }
      hasSubs = next.hasSubs;
      root.classList.toggle('has-subs', hasSubs);

      if (curPage !== page || curBook !== book) {
        curPage = page;
        curBook = book;
        const line = panelHead(page);
        line.classList.add('deck-name');
        if (locate)
          line.querySelector<HTMLElement>('.file-name')!.dataset.tip = ctx.t('locateFile') + '\n' + shownName(page);
        name.replaceWith(line);
        name = line;
        void updateCover(book, page);
      }

      player = next.player;
      const el = (player?.el as CaptureMediaElement | undefined) ?? null;
      if (el !== curEl) bind(el);
      fx.box.setAttribute('aria-label', ctx.t(next.playing ? 'mvPause' : 'mvPlay'));
      fx.play(el, next.playing);
      follow();
    },
    cover(b) {
      if (mounted && curBook && curPage && artBook(curBook, curPage) === b) void updateCover(curBook, curPage);
    },
    destroy() {
      clear();
      ro.disconnect();
      fx.destroy();
    },
  };
}
