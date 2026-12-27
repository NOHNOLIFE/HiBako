import type { Book, Page, Seconds } from '../types/model.ts';
import type { Ctx } from '../types/ctx.ts';
import type { MediaPlayer, MediaState } from './types.ts';
import type { MediaResource, PackMediaInfo } from '../types/provider.ts';
import { acquireMedia } from '../core/medialease.ts';
import { playability } from './playability.ts';
import { hasMediaPage, mediaSource, observeStamp, observedStamp } from '../core/mediasource.ts';
import { saveMeasurements } from './durations.ts';
import { extend } from '../core/lang.ts';
import { emit } from '../core/events.ts';
import { extOf, shownName } from '../core/model.ts';
import { EDGE_PAD } from '../core/timeline.ts';
import { nameLine } from '../ui/names.ts';
import { setSpinSub, setSpinText, spinner } from '../ui/spinner.ts';
import { limits } from '../reader/limits.ts';
import { mediaAction } from './position.ts';
import { playback } from './playback.ts';
import { faceOf } from './stage.ts';

const WATCH = 250,
  REVIVE = 3;

extend({
  mvUnplayable: [
    "The browser can't play this file",
    '浏览器无法播放此文件',
    'ブラウザーはこのファイルを再生できません',
    '브라우저에서 이 파일을 재생할 수 없습니다',
  ],
  mvUnreadable: [
    "Can't read this file right now",
    '暂时无法读取此文件',
    'このファイルを読み込めません',
    '지금은 이 파일을 읽을 수 없습니다',
  ],
  mvRetry: ['Retry', '重试', '再試行', '다시 시도'],
  mvLoading: ['Loading', '正在加载', '読み込み中', '불러오는 중'],
  mvUnpacking: ['Unpacking {n}%', '正在解压 {n}%', '展開中 {n}%', '압축 해제 중 {n}%'],
  mvPackFail: [
    "Can't play this file from the archive",
    '无法播放压缩包里的这个文件',
    '圧縮ファイル内のこのファイルを再生できません',
    '압축 파일 안의 이 파일을 재생할 수 없습니다',
  ],
  mvPackUnpack: [
    'Better unpack the archive before adding it: this file is stored compressed in it and can only be unpacked while playing, and unpacking stalled or failed.',
    '建议先解压再添加：它在压缩包里是压缩存储的，只能边解压边播放，这次解压停住了或出错了。',
    '展開してから追加することをおすすめします。圧縮ファイル内で圧縮して保存されているため再生しながら展開するしかなく、今回は展開が止まったか失敗しました。',
    '압축을 푼 뒤 추가하는 것을 권장합니다. 압축 파일 안에 압축되어 저장되어 있어 재생하면서 풀 수밖에 없는데, 이번에는 압축 해제가 멈췄거나 실패했습니다.',
  ],
  mvPackMethod: [
    "Can't play it: unpack the archive before adding it",
    '无法播放，请先解压再添加',
    '再生できません。展開してから追加してください',
    '재생할 수 없습니다. 압축을 푼 뒤 추가하세요',
  ],
  mvPackMethodWhy: [
    'It is compressed in the archive with a method that is not supported.',
    '它在压缩包里用了不支持的压缩方式。',
    '圧縮ファイル内で対応していない圧縮方式が使われています。',
    '압축 파일 안에서 지원하지 않는 압축 방식을 사용합니다.',
  ],
  mvPackNoCache: [
    'The unpacking cache is not available right now, so unpacked parts are not kept and seeking back unpacks from the start again: check the storage location.',
    '解压缓存现在不可用，解出的内容存不下来，往回拖要从头重新解压：请检查存储位置。',
    '展開キャッシュが現在使えないため、展開した内容を保存できず、戻ると先頭から展開し直します。保存場所を確認してください。',
    '지금은 압축 해제 캐시를 쓸 수 없어 풀린 내용을 저장하지 못하고, 뒤로 이동하면 처음부터 다시 풉니다. 저장 위치를 확인하세요.',
  ],
  mvPackStorage: ['Storage & backup', '存储与备份', '保存とバックアップ', '저장 및 백업'],
});
export const MEDIA_WAIT = { meta: 20000, stall: 30000 };

interface LoadAttempt {
  run: ReturnType<typeof playback>;
  book: Book;
  page: Page;
  source: string;
  observed?: string;
  bad?: string;
  ctl: AbortController;
  res: MediaResource | null;
  detach?: () => void;
  timer?: number;
  revives: number;
  buffering: boolean;
  unpacked: number;
  progress: number;
}

export function install(ctx: Ctx, S: MediaState): void {
  const { t, make, icon } = ctx;
  const availability = playability();
  S.playable = availability.playable;
  function changed(): void {
    S.changed();
    ctx.emit('queue', 'list');
    ctx.emit('queue', 'favorites');
  }
  const attempts = new WeakMap<MediaPlayer, LoadAttempt>();
  const disposed = new WeakSet<MediaPlayer>();
  let serial = 0;
  function spinOn(p: MediaPlayer): void {
    if (p.spin) return;
    p.spin = spinner({ text: t('mvLoading') });
    p.spin.classList.add('mv-load');
    faceOf(p).append(p.spin);
    p.node.classList.add('mv-loading');
  }
  function spinOff(p: MediaPlayer): void {
    p.spin?.remove();
    p.spin = null;
    p.node.classList.remove('mv-loading');
  }

  function current(p: MediaPlayer, a: LoadAttempt): boolean {
    return attempts.get(p) === a && p.book === a.book && p.page === a.page;
  }
  function commitTarget(p: MediaPlayer, a: LoadAttempt): boolean {
    if (attempts.get(p) !== a) return false;
    if (
      current(p, a) &&
      hasMediaPage(ctx.books, a.book, a.page) &&
      a.source === mediaSource(a.book, a.page) &&
      observedStamp(a.page) === (a.res?.stamp ?? a.observed)
    )
      return true;
    unload(p, false);
    return false;
  }
  ctx.on('media', (event) => {
    const p = S.track,
      a = p && attempts.get(p);
    if (event !== 'track' || !p || !a) return;
    if (a.source === mediaSource(p.book, p.page)) {
      if (current(p, a)) return;
      a.book = p.book;
      a.page = p.page;
      a.bad = p.page.bad;
      if (a.res) observeStamp(p.page, a.res.stamp);
      a.observed = observedStamp(p.page);
      return;
    }
    const play = p.wantPlay || !p.el.paused;
    unload(p, false);
    p.wantPlay = play;
    void load(p);
  });
  function stirred(a: LoadAttempt, pack: PackMediaInfo): number {
    const n = pack.unpacked();
    if (n !== a.unpacked) {
      a.unpacked = n;
      a.progress = performance.now();
    }
    return a.progress;
  }
  function watch(p: MediaPlayer, a: LoadAttempt, pack: PackMediaInfo, active: () => boolean): void {
    const tick = (): void => {
      if (!active()) return;
      const at = stirred(a, pack);
      if (p.state === 'loading' || a.buffering) {
        if (pack.broken()) return fail(p, a, 'read');
        if (performance.now() - at >= MEDIA_WAIT.stall) return fail(p, a, 'timeout');
        const s = p.spin,
          n = a.unpacked;
        if (s && n > 0 && pack.size > 0) {
          setSpinText(s, ctx.fmt('mvUnpacking', { n: Math.min(99, Math.floor((n / pack.size) * 100)) }));
          setSpinSub(s, shownName(a.page));
        }
      }
      a.timer = setTimeout(tick, WATCH);
    };
    tick();
  }
  function revive(p: MediaPlayer, a: LoadAttempt, pack: PackMediaInfo): boolean {
    if (pack.broken() || a.revives >= REVIVE || performance.now() - stirred(a, pack) >= MEDIA_WAIT.stall) return false;
    a.revives++;
    if (p.state === 'ready') {
      S.rest(a.page, p.el.currentTime);
      p.wantPlay ||= !p.el.paused;
    }
    S.fix.release(p);
    p.state = 'loading';
    spinOn(p);
    mount(p, a);
    return true;
  }
  function moveTo(p: MediaPlayer, t: Seconds, { snap = true }: { snap?: boolean } = {}): Seconds {
    if (!Number.isFinite(t)) return t;
    const aim = snap ? S.clipAim(p, S.api.time(p), t) : null;
    if (aim != null) t = aim;
    if (p.state === 'ready') {
      p.el.currentTime = t;
      S.remember(p, 'position');
    } else {
      S.rest(p.page, t);
      if (snap && p.state === 'idle') load(p);
    }
    if (snap) {
      p.done = false;
      S.wake(p);
      mediaAction(p.book, p.page, t, 'seek', S.api.duration(p));
    }
    S.progress(p, t);
    return t;
  }
  const seek = (p: MediaPlayer, t: Seconds): void => void moveTo(p, t);
  const selfSeek = (p: MediaPlayer, t: Seconds): void => void moveTo(p, t, { snap: false });
  function goto(book: Book, page: Page, t: Seconds): void {
    if (!Number.isFinite(t) || !hasMediaPage(ctx.books, book, page)) return;
    const p = S.find(book, page);
    if (p && p.state !== 'failed') return seek(p, t);
    S.rest(page, t);
    mediaAction(book, page, t, 'seek');
  }
  function mount(p: MediaPlayer, a: LoadAttempt): void {
    a.detach?.();
    clearTimeout(a.timer);
    a.run.suspend();
    a.buffering = false;
    const { el } = p,
      pack = a.res!.pack;
    const mountId = ++p.mountId;
    const off: Array<() => void> = [];
    a.detach = () => {
      for (const remove of off) remove();
    };
    const active = (): boolean => current(p, a) && mountId === p.mountId;
    const on = (type: string, fn: () => void): void => {
      const capture = type === 'loadedmetadata';
      const handle = (): void => {
        if (!active() || el.getAttribute('src') !== p.url || (el.currentSrc && el.currentSrc !== el.src)) return;
        fn();
      };
      el.addEventListener(type, handle, { capture });
      off.push(() => el.removeEventListener(type, handle, { capture }));
    };
    on('progress', () => {
      a.progress = performance.now();
    });
    for (const type of ['waiting', 'seeking'])
      on(type, () => {
        if (p.state !== 'ready') return;
        if (type === 'seeking' && !el.seeking) return;
        if (type === 'seeking') S.posterEvent(p, 'seeking');
        if (!pack || a.buffering) return;
        a.buffering = true;
        a.progress = performance.now();
        spinOn(p);
      });
    for (const type of ['canplay', 'playing', 'seeked'])
      on(type, () => {
        if (!a.buffering || el.seeking || el.readyState < 2) return;
        a.buffering = false;
        spinOff(p);
      });
    on('loadedmetadata', () => {
      if (p.state !== 'loading' || el.readyState < 1 || el.error) return;
      if (!commitTarget(p, a)) return;
      if (!pack) clearTimeout(a.timer);
      spinOff(p);
      p.state = 'ready';
      const { book, page } = a;
      const recovered = availability.ready(page) || !!page.bad;
      let measured = false;
      const d = Number.isFinite(el.duration) ? Math.round(el.duration * 1000) / 1000 : null;
      if (d != null && page.d !== d) {
        page.d = d;
        measured = true;
        S.onDuration(p);
      }
      if (page.bad && page.bad === a.bad) {
        delete page.bad;
        measured = true;
      }
      if (
        p.kind === 'video' &&
        el instanceof HTMLVideoElement &&
        el.videoWidth &&
        el.videoHeight &&
        (page.w !== el.videoWidth || page.h !== el.videoHeight)
      ) {
        if (book === ctx.current && ctx.route.current() === 'reader') {
          ctx.view.sized(page, el.videoWidth, el.videoHeight);
          measured = false;
        } else {
          page.w = el.videoWidth;
          page.h = el.videoHeight;
          measured = true;
        }
      }
      if (measured) saveMeasurements(ctx, book);
      if (recovered) changed();
      if (!active()) return;
      const from = S.resume(p.book, page);
      const aim = from > 0 && (!d || from < d - EDGE_PAD / 2) ? from : S.clipStart(p, 0);
      if (aim > 0) el.currentTime = aim;
      S.posterEvent(p, 'meta');
      S.lack(p, p.kind === 'video' && !(el as HTMLVideoElement).videoWidth ? 'picture' : null);
      S.render(p);
      S.decorate(p);
      if (!active()) return;
      S.fix.meta(p);
      S.notify(p, 'meta');
      if (active() && p.wantPlay) {
        p.wantPlay = false;
        playReady(p, a);
      }
    });
    on('error', () => {
      const c = el.error?.code;
      if (!c || c === 1) return;
      if (pack && c === 2 && revive(p, a, pack)) return;
      fail(p, a, c === 3 || c === 4 ? 'decode' : 'read');
    });
    on('play', () => {
      if (el.paused || p.state !== 'ready' || !commitTarget(p, a)) return;
      a.run.playEvent();
    });
    on('timeupdate', () => {
      if (p.state !== 'ready') return;
      S.progress(p);
      S.notify(p, 'time');
    });
    on('durationchange', () => S.notify(p, 'durationchange'));
    on('seeked', () => {
      S.progress(p);
      S.notify(p, 'time');
    });
    try {
      el.src = p.url!;
      if (!active()) return;
      if (pack) watch(p, a, pack, active);
      else if (p.state === 'loading')
        a.timer = setTimeout(() => {
          if (active() && p.state === 'loading') fail(p, a, 'timeout');
        }, MEDIA_WAIT.meta);
    } catch {
      if (active()) fail(p, a, 'read');
    }
  }
  async function load(p: MediaPlayer, retry = false): Promise<void> {
    if (p.state !== 'idle' || disposed.has(p)) return;
    const { book, page } = p;
    const a: LoadAttempt = {
      run: playback(
        p,
        S,
        () =>
          commitTarget(p, a) &&
          (p.state !== 'ready' ||
            (p.el.getAttribute('src') === p.url && (!p.el.currentSrc || p.el.currentSrc === p.el.src))),
      ),
      book,
      page,
      source: mediaSource(book, page),
      observed: observedStamp(page),
      bad: page.bad,
      ctl: new AbortController(),
      res: null,
      revives: 0,
      buffering: false,
      unpacked: 0,
      progress: 0,
    };
    attempts.set(p, a);
    p.loadId = ++serial;
    if (p.wantPlay) a.run.request();
    p.state = 'loading';
    p.stamp = null;
    p.fail!.hidden = true;
    p.node.classList.remove('mv-failed');
    spinOn(p);
    let res: MediaResource;
    try {
      res = await acquireMedia(ctx.resolver, a, { purpose: 'play', signal: a.ctl.signal, timeout: limits.read });
    } catch (e) {
      if (!commitTarget(p, a)) return;
      if ((e as Error)?.name === 'AbortError') return unload(p, false);
      const pack = (e as { pack?: PackMediaInfo } | null)?.pack;
      return fail(p, a, (e as Error)?.name === 'TimeoutError' ? 'timeout' : 'read', pack);
    }
    if (observedStamp(a.page) === res.stamp) a.observed = res.stamp;
    if (!commitTarget(p, a)) return res.release();
    a.res = p.res = res;
    observeStamp(a.page, res.stamp);
    p.stamp = res.stamp;
    if (!retry && a.page.bad === res.stamp && availability.reason(a.page)) return fail(p, a, 'known');
    try {
      const url = res.url();
      if (!current(p, a)) return;
      p.url = url;
    } catch {
      return fail(p, a, 'read');
    }
    a.progress = performance.now();
    mount(p, a);
  }
  function unload(p: MediaPlayer, remember = true): void {
    const a = attempts.get(p);
    if (!a) return;
    attempts.delete(p);
    a.ctl.abort();
    a.detach?.();
    clearTimeout(a.timer);
    a.run.suspend();
    spinOff(p);
    S.fix.release(p);
    if (p.state === 'ready') {
      if (!p.el.paused) p.el.pause();
      if (
        remember &&
        !p.done &&
        !p.el.ended &&
        !p.el.error &&
        a.page === p.page &&
        a.book === p.book &&
        hasMediaPage(ctx.books, a.book, a.page) &&
        a.source === mediaSource(a.book, a.page) &&
        observedStamp(a.page) === a.res?.stamp
      ) {
        S.rest(a.page, p.el.currentTime);
        S.remember(p, 'pause');
      }
    }
    try {
      if (p.url !== null) {
        p.el.removeAttribute('src');
        p.el.load();
      }
    } finally {
      p.res = null;
      p.url = null;
      a.res?.release();
    }
    p.state = 'idle';
    p.wantPlay = false;
    if (!disposed.has(p)) S.posterEvent(p, 'reset');
    S.render(p);
    S.notify(p, 'emptied');
  }
  function dispose(p: MediaPlayer): void {
    if (disposed.has(p)) return;
    disposed.add(p);
    unload(p);
    if (S.players.get(p.node) === p) S.players.delete(p.node);
    S.unpark(p);
    S.release(p);
  }
  function fail(
    p: MediaPlayer,
    a: LoadAttempt,
    why: 'decode' | 'known' | 'read' | 'timeout',
    pack: PackMediaInfo | undefined = a.res?.pack,
  ): void {
    if (!commitTarget(p, a)) return;
    const { book, page } = a;
    const stamp = a.res?.stamp,
      id = p.loadId,
      skip = a.run.fail();
    unload(p, false);
    if (disposed.has(p) || p.loadId !== id || p.page !== page || p.book !== book) return;
    p.state = 'failed';
    if (why === 'known') pack = undefined;
    if (why === 'decode' && !pack && stamp && page.bad !== stamp) {
      page.bad = stamp;
      saveMeasurements(ctx, book);
      emit('tally', 'fail', { [extOf(shownName(page)) + '/' + (page.ac?.split('=')[1] ?? '')]: 1 });
    }
    availability.failed(book, page, pack ? 'pack' : why);
    const bad = !pack && (why === 'decode' || why === 'known'),
      retry = S.button(
        'refresh',
        t('mvRetry'),
        () => {
          if (disposed.has(p) || p.state !== 'failed' || p.loadId !== id) return;
          p.state = 'idle';
          void load(p, true);
        },
        'mv-retry',
      );
    const name = nameLine(shownName(p.page));
    name.dataset.tip = shownName(p.page);
    retry.append(make('span', '', t('mvRetry')));
    retry.classList.remove('icon-btn');
    const hints: HTMLElement[] = [],
      acts = make('div', 'mv-fail-acts');
    acts.append(retry);
    if (bad && p.kind === 'video') hints.push(make('small', 'mv-fail-hint', t('mvConvert')));
    if (pack) {
      hints.push(make('small', 'mv-fail-hint', t(pack.unsupported ? 'mvPackMethodWhy' : 'mvPackUnpack')));
      if (!pack.cache && !pack.unsupported) {
        hints.push(make('small', 'mv-fail-hint', t('mvPackNoCache')));
        const open = S.button('folder', t('mvPackStorage'), () => ctx.actions.storage?.(), 'mv-storage');
        open.append(make('span', '', t('mvPackStorage')));
        open.classList.remove('icon-btn');
        acts.append(open);
      }
    }
    p.fail!.replaceChildren(
      icon(p.kind === 'video' ? 'film' : 'music'),
      make(
        'strong',
        '',
        t(pack ? (pack.unsupported ? 'mvPackMethod' : 'mvPackFail') : bad ? 'mvUnplayable' : 'mvUnreadable'),
      ),
      name,
      ...hints,
      acts,
    );
    p.fail!.hidden = false;
    p.node.classList.add('mv-failed');
    S.render(p);
    changed();
    if (disposed.has(p) || p.loadId !== id) return;
    if (skip && S.track === p && p.state === 'failed') S.finished(p, true);
    if (S.track === p && p.by !== 'scroll') S.release(p);
  }
  function playReady(p: MediaPlayer, a: LoadAttempt): void {
    if (!commitTarget(p, a)) return;
    const now = p.el.currentTime,
      s = S.clipStart(p, now);
    if (s !== now) selfSeek(p, s);
    for (const q of S.all()) if (q !== p && q.state === 'ready' && !q.el.paused) q.el.pause();
    a.run.bind();
  }
  function start(p: MediaPlayer, { replay, hop }: { replay?: boolean; hop?: boolean } = {}): void {
    if (p.state === 'failed' || disposed.has(p)) return;
    if (p.by === 'user') S.manual();
    for (const q of S.all()) if (q !== p) q.wantPlay = false;
    if (p.state === 'idle') void load(p);
    const a = attempts.get(p);
    if (!a) return;
    a.run.request(replay, hop);
    p.wantPlay = p.state !== 'ready';
    if (!p.wantPlay) playReady(p, a);
  }
  Object.assign(S, { moveTo, goto, seek, load, unload, dispose, start, selfSeek });
}
