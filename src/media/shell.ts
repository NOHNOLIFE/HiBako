import type { Book, MediaKind, Page } from '../types/model.ts';
import type { Ctx } from '../types/ctx.ts';
import type { MediaPlayer, MediaState, PageNode } from './types.ts';
import { extend } from '../core/lang.ts';
import { setIcon, setLabel } from '../ui/dom.ts';
import { filePanel } from '../ui/filepanel.ts';
import { faceOf } from './stage.ts';
import { wave } from './wave.ts';

extend({
  mvPlay: ['Play', '播放', '再生', '재생'],
  mvPause: ['Pause', '暂停', '一時停止', '일시 정지'],
  mvInDeck: ['Open in player', '在播放器中打开', 'プレーヤーで開く', '플레이어에서 열기'],
  mvNoPicture: ["Can't show the picture", '无法显示画面', '映像を表示できません', '화면을 표시할 수 없습니다'],
  mvNoPictureWhy: [
    'The video format is not supported, or the file has no picture. Sound still plays.',
    '视频编码不受支持，或文件没有画面；声音可正常播放',
    '映像の形式に対応していないか、映像のないファイルです。音声は再生できます',
    '지원하지 않는 영상 형식이거나 화면이 없는 파일입니다. 소리는 재생됩니다',
  ],
  mvConvert: [
    'Convert it to MP4 (H.264 + AAC) and add it again to play it',
    '推荐把格式转为 MP4（H.264 + AAC）后再添加播放',
    'MP4（H.264 + AAC）に変換してから追加することをおすすめします',
    'MP4(H.264 + AAC)로 변환한 뒤 추가해 재생하는 것을 권장합니다',
  ],
  mvNoSound: [
    "Can't play the sound: audio format not supported",
    '无法播放声音：音频编码不受支持',
    '音声を再生できません：対応していない形式です',
    '소리를 재생할 수 없음: 지원하지 않는 오디오 형식',
  ],
});
const GO = ['play', 'pause'],
  NOTE = 6000;

export function install(ctx: Ctx, S: MediaState): void {
  const { t, make, icon } = ctx,
    { players, decorators } = S;
  function button(name: string, label: string, action: (e: MouseEvent) => unknown, cls = ''): HTMLButtonElement {
    const b = ctx.iconButton(name, label, action, cls);
    b.dataset.nodrag = '';
    return b;
  }

  function playKeys(get: () => MediaPlayer | null) {
    const open = button('deck', '', () => {
        const p = get();
        if (!p) return;
        ctx.media.queue.opening(p);
        ctx.deck.enter(p);
      }),
      play = button(
        'play',
        '',
        () => {
          const p = get();
          if (p) S.press(p, 'page');
        },
        'mv-play',
      );
    return {
      open,
      play,
      sync() {
        const p = get(),
          on = p?.state === 'ready' && !p.el.paused;
        setIcon(play, on ? 'pause' : 'play');
        setLabel(play, t(on ? 'mvPause' : 'mvPlay'));
        setLabel(open, t('mvInDeck'));
      },
    };
  }

  function build(node: PageNode | null, book: Book, page: Page, kind: MediaKind): MediaPlayer {
    const host = node ?? document.createElement('div');
    if (!node) host.className = 'page';
    const el = document.createElement(kind);
    el.preload = 'metadata';
    el.controls = false;
    el.disableRemotePlayback = true;
    if (kind === 'video') {
      (el as HTMLVideoElement).playsInline = true;
      (el as HTMLVideoElement).disablePictureInPicture = true;
    }
    const p: MediaPlayer = {
      node: host,
      book,
      page,
      kind,
      el,
      state: 'idle',
      url: null,
      res: null,
      stamp: null,
      loadId: 0,
      mountId: 0,
      wantPlay: false,
      userPaused: false,
      done: false,
      by: null,
      visible: false,
      _line: null,
      screen: null,
      subs: null,
      big: null,
      fail: null,
      note: null,
      spin: null,
      card: null,
      wave: null,
      ...S.makeBar(() => p),
      clockEl: S.makeTime(() => p),
    };
    host.classList.add('media', kind);
    p.subs = make('div', 'mv-subs');
    p.subs.setAttribute('aria-live', 'off');
    if (kind === 'video') {
      p.big = make('span', 'mv-big');
      p.big.setAttribute('aria-hidden', 'true');
      p.big.append(icon('play'));
      host.replaceChildren(el, poster(p), p.subs, p.big);
    } else host.replaceChildren(audioPanel(p, p.subs), el);
    p.fail = make('div', 'mv-fail');
    p.fail.hidden = true;
    host.append(p.fail);
    S.sound(el);
    el.defaultPlaybackRate = el.playbackRate = ctx.transport.speed(kind);
    if (node) {
      node._dispose = () => S.letGo(p);
      players.set(node, p);
    }
    decorate(p);
    render(p);
    return p;
  }
  S.lack = (p, what) => {
    p.note?.remove();
    p.note = null;
    if (!what) return;
    const sound = what === 'sound';
    const note = (p.note = make('div', 'mv-note no-' + what));
    note.setAttribute('role', 'status');
    note.append(icon(sound ? 'volume-x' : 'film'), make('strong', '', t(sound ? 'mvNoSound' : 'mvNoPicture')));
    if (sound) setTimeout(() => p.note === note && S.lack(p, null), NOTE);
    else note.append(make('small', '', t('mvNoPictureWhy')), make('small', '', t('mvConvert')));
    faceOf(p).append(note);
  };
  interface Poster {
    img: HTMLImageElement;
    fresh: boolean;
    shown: boolean;
    resumed: boolean;
    fetching: number;
  }
  const posters = new WeakMap<MediaPlayer, Poster>();
  const showPoster = (s: Poster): void => void (s.img.hidden = !(s.fresh && s.shown));
  function fetchPoster(p: MediaPlayer, s: Poster): void {
    const { book, page } = p,
      token = ++s.fetching;
    void ctx.frames
      .cached(book, page)
      .then((th) => {
        if (!th || !s.fresh || s.img.src === th.url || s.fetching !== token || p.book !== book || p.page !== page)
          return;
        s.img.onload = () => {
          s.shown = true;
          showPoster(s);
        };
        s.img.src = th.url;
      })
      .catch(() => {});
  }
  function poster(p: MediaPlayer): HTMLImageElement {
    const img = make('img', 'mv-poster');
    img.alt = '';
    img.draggable = false;
    img.hidden = true;
    const s: Poster = { img, fresh: true, shown: false, resumed: false, fetching: 0 };
    posters.set(p, s);
    fetchPoster(p, s);
    return img;
  }
  S.posterEvent = (p, event) => {
    const s = posters.get(p);
    if (!s) return;
    if (event === 'meta') {
      s.resumed = p.el.seeking;
      return;
    }
    if (event === 'reset') {
      s.resumed = false;
      s.fresh = true;
      if (!s.shown) fetchPoster(p, s);
    } else if (event === 'seeking' && s.resumed) {
      s.resumed = false;
      return;
    } else s.fresh = false;
    showPoster(s);
  };
  ctx.on('thumbs', (keys) => {
    for (const p of S.all()) {
      const s = posters.get(p);
      if (s?.fresh && ctx.frames.touches(p.book, p.page, keys)) fetchPoster(p, s);
    }
  });
  function audioPanel(p: MediaPlayer, subs: HTMLElement): HTMLDivElement {
    const bars = make('span', 'mv-bars'),
      glow = make('span', 'mv-glow'),
      art = make('span'),
      { card, glass, cover, foot } = filePanel(p.page, art, GO, p.bar, p.clockEl.box);
    bars.setAttribute('aria-hidden', 'true');
    subs.append(bars);
    p.wave = wave(p, bars, glow, () => parseFloat(p.knob.style.left) / 100 || 0);
    ctx.pic.show(art, p.book, p.page);
    ctx.pic.show(glass, p.book, p.page, { fog: true });
    cover.before(glow);
    foot.before(subs);
    return (p.card = card);
  }
  function progress(p: MediaPlayer, at?: number): void {
    S.paintBar(p, p, at);
    p.clockEl.paint(p.left);
  }
  function render(p: MediaPlayer): void {
    const on = !p.el.paused && p.state === 'ready';
    p.node.classList.toggle('playing', on);
    p.card?.lastElementChild!.toggleAttribute('data-nodrag', on);
    for (const el of p.node.querySelectorAll('.mv-cover')) el.setAttribute('aria-label', t(on ? 'mvPause' : 'mvPlay'));
    p.wave?.kick();
    p.clockEl.sync(p);
    progress(p);
  }
  function decorate(p: MediaPlayer): void {
    for (const fn of decorators)
      try {
        fn(p);
      } catch (e) {
        console.warn(e);
      }
    progress(p);
  }
  function refreshAll(): void {
    for (const p of S.all()) decorate(p);
    ctx.emit('media', 'controls');
  }
  ctx.on('lang', () => {
    for (const p of S.all()) {
      p.bar.setAttribute('aria-label', t('mvSeek'));
      p.clockEl.labels();
      render(p);
    }
  });
  Object.assign(S, { button, playKeys, build, progress, render, decorate, refreshAll });
}
