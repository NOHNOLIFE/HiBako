import type { Book, MediaKind, Page, Seconds } from '../types/model.ts';
import { background } from '../core/books.ts';
import type { Ctx } from '../types/ctx.ts';
import type {
  MediaApi,
  MediaPlayer,
  MediaState,
  PageNode,
  PlayerApiCore,
  PlayerControl,
  PlayerDecorator,
} from './types.ts';
import { noteDuration } from './durations.ts';
import { createFix } from './audiofix.ts';
import { audioIo } from './audioprobe.ts';
import { install as artwork } from './artwork.ts';
import { install as volume } from './volume.ts';
import { install as sections } from './sections.ts';
import { install as position } from './position.ts';
import { install as hud } from './hud.ts';
import { install as seekbar } from './seekbar.ts';
import { install as shell } from './shell.ts';
import { install as player } from './player.ts';
import { install as stage } from './stage.ts';
import { install as track } from './track.ts';
import { install as readfocus } from './readfocus.ts';
import { install as autoplay } from './autoplay.ts';
import { install as keys } from './keys.ts';
import { install as surface } from './surface.ts';
import { install as videobar } from './videobar.ts';
import { install as driver } from './driver.ts';
import { install as queue } from './queue.ts';
import type { PlaylistHandoff } from './queuefav.ts';
import { install as subtitles } from './subtitles.ts';
import { install as follow } from './follow.ts';
import { install as pageaudio } from './pageaudio.ts';
import { install as boost } from './boost.ts';

export function install(ctx: Ctx, handoff?: PlaylistHandoff | null): MediaApi {
  const S = {
    players: new Map<Element, MediaPlayer>(),
    times: new WeakMap<Page, Seconds>(),
    controls: [] as PlayerControl[],
    decorators: [] as PlayerDecorator[],
    track: null as MediaPlayer | null,
  } as MediaState;
  S.all = () => {
    const out = [...players.values()],
      tr = S.track;
    if (tr && players.get(tr.node) !== tr) out.push(tr);
    return out;
  };
  const find = (book: Book, page: Page): MediaPlayer | null =>
    S.all().find((q) => q.book === book && q.page === page) ?? null;
  S.find = find;
  const { players, controls, decorators } = S;
  const api: PlayerApiCore = {
    play: (p) => S.start(p),
    pause: (p) => S.pause(p),
    seek: (p, s) => S.seek(p, s),
    duration: (p) => (Number.isFinite(p.el.duration) ? p.el.duration : (p.page.d ?? null)),
    time: (p) => (p.state === 'ready' ? p.el.currentTime : S.resume(p.book, p.page)),
  };
  S.api = api;
  S.fix = createFix<MediaPlayer>({
    ...audioIo,
    save(p) {
      if (p.book === ctx.current) ctx.view.hooks.measured?.();
      else void background([p.book], ['pages']);
    },
    silent: (p) => S.lack(p, 'sound'),
    gain: () => (S.muted ? 0 : S.volume * S.gain),
    muted: () => S.muted,
  });
  ctx.on('media', (key) => {
    if (key === 'volume') S.fix.volume();
  });
  volume(ctx, S);
  sections(ctx, S);
  position(ctx, S);
  hud(ctx, S);
  seekbar(ctx, S);
  shell(ctx, S);
  player(ctx, S);
  stage(ctx, S);
  track(ctx, S);
  readfocus(ctx, S);

  ctx.view.hooks.media = (node: PageNode, book: Book, page: Page, kind: MediaKind, visible: boolean) => {
    let p = players.get(node);
    if (!p) {
      const tr = S.track;
      if (tr && players.get(tr.node) !== tr && tr.book === book && tr.page === page) S.host((p = tr), node);
      else {
        const warm = S.takeWarm(book, page);
        if (warm) S.host((p = warm), node);
        else p = S.build(node, book, page, kind);
      }
    }
    p.visible = visible;
    S.mark();
    S.focusSoon();
    if (p.state === 'failed' && S.playable(page)) p.state = 'idle';
    if (visible) S.claim(p);
    if (visible) {
      if (p.state === 'idle') S.load(p);
    } else if (p !== S.track && (p.state === 'loading' || p.state === 'ready')) S.unload(p);
  };
  autoplay(ctx, S);

  artwork(ctx);
  ctx.media = {
    here: () => S.here(),
    track: () => S.track,
    stage: S.stage,
    focus: () => S.focusFile(),
    land: (i, to) => S.land(i, to),
    cue: (i) => S.cue(i),
    settleFocus: (from) => S.settleFocus(from),
    noteDuration(book, page, d) {
      if (noteDuration(ctx, book, page, d)) S.onDuration();
    },
    reopen: (book, fresh) => S.reopen(book, fresh),
    hud: (host) => S.makeHud(host),
    goto: S.goto,
  } as MediaApi;
  keys(ctx, S);
  surface(ctx, S);
  videobar(ctx, S);
  ctx.player = {
    add: (c) => void controls.push(c),
    controls: () => controls,
    seekBar: (get) => S.makeBar(get),
    timeBox: (get, hud) => S.makeTime(get, hud),
    paintBar: (parts, p, at) => S.paintBar(parts, p, at),
    paintLine: (parts, tl, book, page, t) => S.paintLine(parts, tl, book, page, t),
    decorate(fn) {
      decorators.push(fn);
      for (const p of S.all())
        try {
          fn(p);
        } catch (e) {
          console.warn(e);
        }
    },
    refresh() {
      S.refreshAll();
    },
    list: () => S.all(),
    position(book, page) {
      const p = find(book, page);
      if (p) return { t: api.time(p) || 0, d: api.duration(p), playing: p.state === 'ready' && !p.el.paused };
      return { t: S.resume(book, page), d: page.d ?? null, playing: false };
    },
    api,
  };
  ctx.marks.attachPlayer(ctx.player);
  driver(ctx, S);
  queue(ctx, S, handoff);
  ctx.host.system.onMediaStep((d) => ctx.media.queue.canStep(d) && ctx.media.queue.step(d));
  follow(ctx, S);
  subtitles(ctx);
  pageaudio(ctx, S);
  boost(ctx, S);
  const refreshBook = (book: Book) => {
    for (const p of S.all()) if (p.book === book) S.decorate(p);
  };
  ctx.on('marks', refreshBook);
  ctx.on('synced', (book, keys) => {
    if (keys.includes('bookmarks')) refreshBook(book);
    if (keys.includes('mediaPos'))
      for (const p of S.all())
        if (p.book === book && p.state !== 'ready') {
          if (Math.abs((S.times.get(p.page) ?? 0) - S.savedPos(book, p.page)) > 1) S.forget(p.page);
          S.progress(p);
        }
  });
  return ctx.media;
}
