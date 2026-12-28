import { extend } from '../core/lang.ts';
import { SCOPES } from '../core/playlist.ts';
import { t, fmt } from '../core/locale.ts';
import { ctlBar, pressed } from '../ui/ctlbar.ts';
import { keyRow } from '../ui/keyrow.ts';
import { edgeRefresh } from '../ui/gesture.ts';
import { pinResize, pinParts } from '../core/deck.ts';
import { BAR_H } from '../core/edgefit.ts';
import type { PinParts, SideWidths } from '../core/deck.ts';
import { edgesChanged, registerEdge, sideMin } from '../ui/edgepins.ts';
import { cycle as makeCycle } from '../ui/cycle.ts';
import { make, icon, iconButton, setIcon, setLabel, say } from '../ui/dom.ts';
import { cueKey, rateDial, subtitleKey, volume } from './rows.ts';
import { fileCard } from '../reader/filecard.ts';
import { deckAudio } from './deckaudio.ts';
import { markKit, trackBar } from './trackbar.ts';
import { install as installList } from './decksource.ts';
import { mergeButton } from './deckmerge.ts';
import { deckKeys } from './deckkeys.ts';
import { deckMenu } from './deckmenu.ts';
import { pullTurn, turnCue } from '../ui/turncue.ts';
import type { TurnCue } from '../ui/turncue.ts';
import { markKey } from '../ui/markkey.ts';
import { fileName, nameLines } from '../ui/names.ts';
import { pageKind, pageList } from '../core/model.ts';
import { pageNumber } from '../core/pageindex.ts';
import { stepMark } from '../core/docreader.ts';
import { rawMarks } from '../core/markindex.ts';
import { EPS, clipOf, ownLine, toAxis } from '../core/timeline.ts';
import type { TimelineSpan } from '../core/timeline.ts';
import type { Book } from '../types/model.ts';
import type { PlayScope } from '../types/prefs.ts';
import type { MediaEventKey, QueueEventKey } from '../types/events.ts';
import type { Ctx } from '../types/ctx.ts';
import type { DeckViewHandle, MediaPlayer } from './types.ts';

extend({
  deckNoPrev: ['No previous media', '没有上一个媒体', '前のメディアはありません', '이전 미디어 없음'],
  deckNoNext: ['No next media', '没有下一个媒体', '次のメディアはありません', '다음 미디어 없음'],
  deckEmpty: [
    'No media. Switch the play list, or open a book with audio or video.',
    '暂无媒体。可切换播放列表，或打开含媒体的书。',
    'メディアがありません。再生リストを切り替えるか、音声・動画を含む本を開いてください。',
    '미디어가 없습니다. 재생 목록을 바꾸거나 오디오·동영상이 있는 책을 여세요.',
  ],
  deckNoneShown: [
    'No media matches the filter',
    '当前筛选下没有媒体',
    '絞り込みに一致するメディアがありません',
    '필터에 맞는 미디어가 없습니다',
  ],
  deckLoopShort: ['Loop', '循环', 'ループ', '반복'],
  deckScopeList: ['List', '列表', 'リスト', '목록'],
  deckList: ['Play list', '播放列表', '再生リスト', '재생 목록'],
  deckFilter: ['Filter', '筛选', '絞り込み', '필터'],
  deckAudio: ['Type: audio', '类型：音频', '種類：音声', '유형: 오디오'],
  deckVideo: ['Type: video', '类型：视频', '種類：動画', '유형: 동영상'],
  deckMarked: ['Only files with bookmarks', '只含书签', 'しおりのあるファイルだけ', '책갈피가 있는 파일만'],
});

interface DeckViewInternal {
  media(key: MediaEventKey): void;
  queue(key: QueueEventKey): void;
  states(): void;
  range(): void;
  marks(book: Book): void;
  cover(book: Book): void;
  lang(): void;
}

const SCOPE_ICON: Record<PlayScope, string> = { file: 'loop-file', list: 'loop-book', books: 'loop-books' };
const SCOPE_SHORT: Record<PlayScope, string> = { file: 'cbLoopFile', list: 'deckScopeList', books: 'cbLoopBooks' };
const ORDER = [
  ...['rate', 'bookmark', '|', 'scope', 'merge', 'cues', 'volume'],
  ...['|', 'subs', 'section', 'cover', 'locate', 'origin'],
];
const COLLAPSE = ['volume', 'merge', 'cues', 'scope', 'bookmark', 'rate'];
const BAR_PIN = 'deckBarPin',
  LIST_PIN = 'deckListPin',
  LEFT_PIN = 'deckMarksPin',
  RESIZED = 300;

export function install(ctx: Ctx): (box: HTMLElement, resize: boolean) => DeckViewHandle {
  const Q = () => ctx.media.queue,
    M = () => ctx.media;
  ctx.prefs.add(BAR_PIN, true);
  ctx.prefs.add(LIST_PIN, false);
  ctx.prefs.add(LEFT_PIN, false);
  installList(ctx);
  const views = new Set<DeckViewInternal>();
  const each = (fn: (v: DeckViewInternal) => void): void => {
    for (const v of views) fn(v);
  };
  ctx.on('media', (key) => each((v) => v.media(key)));
  ctx.on('queue', (key) => each((v) => v.queue(key)));
  ctx.on('marks', (book) => each((v) => v.marks(book)));
  ctx.on('cover', (book) => each((v) => v.cover(book)));
  ctx.on('range', () => each((v) => v.range()));
  ctx.on('select', () => each((v) => v.states()));
  ctx.on('synced', (book, keys) => keys.includes('bookmarks') && each((v) => v.marks(book)));
  ctx.on('lang', () => each((v) => v.lang()));
  ctx.on('transport', () => each((v) => v.states()));
  ctx.on('books', () => each((v) => v.states()));
  ctx.on('reading', () => each((v) => v.states()));
  ctx.on('playlistGone', (name) => say(fmt('deckListGone', { s: name }), 8000));

  function build(box: HTMLElement, resize: boolean, life: AbortController): DeckViewHandle {
    const ready = Promise.resolve();
    const { signal } = life;
    const tp = (): MediaPlayer | null => M().track() ?? null;

    function btn(id: string, name: string, label: string, action: () => void, cls = ''): HTMLButtonElement {
      const b: HTMLButtonElement = iconButton(name, t(label), action, cls);
      b.dataset.id = id;
      b.dataset.label = label;
      return b;
    }
    const setKey = (b: HTMLElement, key: string): void => {
      b.dataset.label = key;
      setLabel(b, t(key));
    };
    const root = make('div', 'deck'),
      body = make('div', 'deck-body'),
      stage = make('div', 'deck-stage'),
      art = make('div', 'deck-art-box'),
      screen = make('div', 'deck-screen'),
      idle = make('div', 'deck-idle');
    root.tabIndex = -1;
    const pulse = make('span', 'mv-big deck-pulse');
    pulse.setAttribute('aria-hidden', 'true');
    pulse.append(icon('play'));
    stage.append(art, screen, idle, pulse);
    const audioStage = deckAudio(ctx, art, () => ctx.media.follow.locate());
    const hud = M().hud(stage);
    const bar = trackBar(ctx, hud);
    const kit = markKit(ctx, {
      button: btn,
      file: () => {
        const player = tp();
        return player && { book: player.book, page: player.page, kind: player.kind, player };
      },
      after: () => later(),
    });
    const play = btn('play', 'play', 'mvPlay', () => (tp() ? Q().toggle() : Q().start()), 'tb-play cb-round run');
    const rate = rateDial(ctx),
      subs = subtitleKey(ctx.media.subs, tp),
      cues = cueKey(ctx.media.subs, tp);
    let pins: PinParts = pinParts(ctx.get(BAR_PIN), ctx.get(LIST_PIN), ctx.get(LEFT_PIN));
    const scopeCycle = makeCycle({
      id: 'scope',
      states: SCOPES.map((s) => ({ value: s, icon: SCOPE_ICON[s] })),
      get: () => Q().scope,
      set: (s) => Q().setScope(s),
      label: (s) => t(SCOPE_SHORT[s]),
      title: () => t('deckLoopShort'),
      cls: 'icon-btn',
    });
    const B = {
      prev: btn('prev', 'skip-back', 'cbMediaPrev', () => Q().prev()),
      next: btn('next', 'skip-forward', 'cbMediaNext', () => Q().next()),
    };
    const mg = mergeButton(ctx);
    const tools = keyRow(
      [
        { id: 'scope', el: scopeCycle.button, pop: scopeCycle.pop },
        { id: 'merge', el: mg.button, pop: mg.pop },
        { id: 'rate', el: rate.button, pop: rate.pop },
        { id: 'cues', el: cues.button, sync: cues.sync },
        { id: 'bookmark', el: kit.buttons.bookmark },
      ],
      {
        ctx,
        page: 'player',
        signal,
        cls: 'deck-tools',
        collapse: COLLAPSE,
      },
    );
    const shell = ctlBar({ keys: tools });
    const { bar: dock, line } = shell;
    dock.classList.add('deck-bar');
    line.classList.add('deck-line');
    shell.mount(play, B.prev, B.next);
    shell.seek.append(bar.seek.bar);
    shell.info.append(bar.time.box);
    const sound = volume(ctx.media, hud),
      volumeRow = sound.row(),
      file = fileCard(ctx, { file: tp, player: tp }, tools);
    tools.add({ id: 'subs', el: subs.button, sync: subs.sync, tier: 2 });
    tools.add({ id: 'section', el: kit.buttons.section, tier: 2 });
    tools.add({ id: 'cover', ...file.cover, tier: 2 });
    tools.add({ id: 'locate', ...file.locate, tier: 2 });
    tools.add({ id: 'origin', el: kit.buttons.origin, tier: 2 });
    volumeRow.el.dataset.id = 'volume';
    tools.add({ id: 'volume', el: volumeRow.el, wide: true, sync: volumeRow.sync });
    volumeRow.el.addEventListener(
      'wheel',
      (e) => {
        if (!e.deltaY || e.ctrlKey) return;
        e.preventDefault();
        sound.nudge(e.deltaY < 0 ? 1 : -1);
      },
      { passive: false },
    );
    tools.arrange(ORDER);
    tools.setCollapse(COLLAPSE);
    const syncRows = (): void => {
      if (tools.drawer.matches(':popover-open')) tools.syncRows();
    };
    body.append(stage);
    root.append(body);
    box.replaceChildren(root);
    tools.observe();
    const dockBar = ctx.bottomBar.add(
      { page: 'player', el: dock, pin: (on) => pin({ dock: on }), sync: tools.layout, hide: tools.hide },
      signal,
    );
    const dockHeight = (): number => ctx.bottomBar.el.offsetHeight || BAR_H;
    const sides = (): SideWidths => ({
      list: ctx.get('width'),
      left: ctx.get('shelfmarksWidth'),
      min: sideMin(),
    });
    function layout(): void {
      dockBar.dock();
      ctx.lists.dock('player');
      edgeRefresh();
    }
    let resizing: { done(apply?: boolean): void } | null = null,
      sized = pins,
      queued = false;
    function commit(): void {
      queued = false;
      if (signal.aborted) return;
      const from = sized,
        to = pins;
      sized = to;
      resizing?.done(false);
      const r = pinResize({
        from,
        to,
        width: window.innerWidth,
        height: window.innerHeight,
        sides: sides(),
        dock: dockHeight(),
      });
      if (!r.dw && !r.dh) return layout();
      let timer = 0;
      const done = (apply = true): void => {
        if (resizing?.done !== done) return;
        resizing = null;
        clearTimeout(timer);
        window.removeEventListener('resize', onResize);
        if (apply) layout();
      };
      const onResize = (): void => done();
      resizing = { done };
      window.addEventListener('resize', onResize);
      timer = setTimeout(done, RESIZED);
      try {
        ctx.host.windows.frame.resizeBy(r.dw, r.dh);
      } catch {
        done();
      }
    }
    function pin(patch: Partial<PinParts>): void {
      const old = pins,
        next = { ...old, ...patch };
      if (next.dock === old.dock && next.list === old.list && next.left === old.left) return;
      pins = next;
      if (next.dock !== old.dock) ctx.put(BAR_PIN, next.dock);
      if (next.list !== old.list) ctx.put(LIST_PIN, next.list);
      if (next.left !== old.left) ctx.put(LEFT_PIN, next.left);
      edgesChanged();
      if (!resize) return layout();
      if (queued) return;
      queued = true;
      queueMicrotask(commit);
    }
    registerEdge('player', 'right', { pinned: () => pins.list, pin: (on) => pin({ list: on }) }, signal);
    registerEdge('player', 'left', { pinned: () => pins.left, pin: (on) => pin({ left: on }) }, signal);
    layout();
    let idleLook = '',
      subsActive = false;
    function paintIdle(): void {
      idle.hidden = !!Q().track();
      if (idle.hidden) return;
      const items = Q().items(),
        kind = items.some((it) => !it.filtered) ? 'play' : items.length ? 'deckNoneShown' : 'deckEmpty',
        look = kind + ' ' + ctx.lang;
      play.disabled = kind !== 'play';
      if (look === idleLook) return;
      idleLook = look;
      if (kind !== 'play') return idle.replaceChildren(make('p', '', t(kind)));
      idle.replaceChildren(iconButton('play', t('mvPlay'), () => Q().start(), 'deck-bigplay'));
    }
    function syncAudio(): void {
      const tr = Q().track();
      if (tr?.kind === 'audio') {
        audioStage.sync({
          book: tr.book,
          page: tr.page,
          player: tp(),
          playing: Q().playing(),
          hasSubs: subsActive,
        });
      } else {
        audioStage.sync(null);
      }
    }
    function paintStage(): void {
      const tr = Q().track();
      stage.dataset.kind = tr?.kind ?? '';
      syncAudio();
      paintIdle();
    }
    function states(): void {
      const on = Q().playing(),
        q = Q();
      const p = tp();
      syncMarks();
      bar.time.sync(p);
      play.disabled = p?.state === 'failed';
      setIcon(play, on ? 'pause' : 'play');
      setKey(play, on ? 'mvPause' : 'mvPlay');
      pressed(play, on);
      stage.classList.toggle('playing', on);
      B.prev.disabled = !q.canStep(-1);
      B.next.disabled = !q.canStep(1);
      scopeCycle.sync();
      rate.sync();
      subsActive = subs.sync();
      cues.sync();
      paintStage();
    }
    function syncMarks(): void {
      kit.states();
      syncRows();
    }
    function progress(): void {
      if (bar.progress()) paintStage();
    }
    function refresh(): void {
      bar.progress();
      states();
    }

    const unsurface = M().surface(stage, {
      player: () => tp(),
      seek: (e) => !(e.target instanceof Element && e.target.closest('button')),
      play(t, p, at) {
        if (p.kind === 'audio') return !!t.closest('.deck-art');
        const r = at && !t.closest('button') && ctx.deck.spot(p);
        return !!r && at.clientX >= r.left && at.clientX <= r.right && at.clientY >= r.top && at.clientY <= r.bottom;
      },
      press(p) {
        Q().toggle();
        setIcon(pulse, Q().playing() ? 'play' : 'pause');
        const el = p.kind === 'audio' ? stage.querySelector('.mv-mask') : pulse;
        el?.animate([{ opacity: 1 }, { opacity: 1, offset: 0.5 }, { offset: 1 }], 600);
      },
      hud: () => hud,
      tap: true,
    });
    stage.addEventListener(
      'wheel',
      (e) => {
        if (!e.deltaY || e.ctrlKey || (e.target instanceof Element && e.target.closest('[popover],dialog'))) return;
        e.preventDefault();
        sound.nudge(e.deltaY < 0 ? 1 : -1);
      },
      { passive: false },
    );
    root.addEventListener('contextmenu', (e) => {
      if (!(e.target instanceof Element && e.target.closest('input,textarea,[contenteditable="true"]')))
        e.preventDefault();
    });

    deckMenu(ctx, stage, tp, signal);
    const trackCue = (d: 1 | -1): TurnCue => {
      const cur = tp(),
        to = Q().peek(d),
        page = to ? pageList(to.book)[pageNumber(to.book, to.name)] : undefined;
      return turnCue(
        d,
        to && page
          ? {
              cover: (el) => {
                ctx.pic.show(el, to.book, page);
                if (pageKind(page) === 'video') void ctx.frames.want(to.book, page).catch(() => {});
              },
              name: (el) => el.replaceChildren(fileName(page, nameLines)),
            }
          : null,
        t(d > 0 ? 'deckNoNext' : 'deckNoPrev'),
        () => Q().step(d),
        () => tp() === cur && Q().peek(d)?.book === to?.book && Q().peek(d)?.name === to?.name,
      );
    };
    let rest = 0;
    stage.addEventListener(
      'pointermove',
      (e) => {
        if (!e.movementX && !e.movementY) return;
        stage.classList.remove('still');
        clearTimeout(rest);
        rest = setTimeout(() => stage.classList.add('still'), 2000);
      },
      { signal },
    );
    const live = (): boolean => ctx.transport.boost === 1;
    pullTurn(stage, { start: () => (Q().track() ? { top: 0, max: 0, live } : null), cue: trackCue }, signal);
    const mark = markKey(ctx, () => {
      const p = tp();
      if (!p || p.state === 'failed') return null;
      return {
        add: () => ctx.marks.add(p),
        range: () => ctx.marks.markRange(p),
        spot: () => ctx.marks.spotHere(p),
        step(d) {
          const tl = bar.seek.axis?.spans.length ? bar.seek.axis : ownLine(p.book, p.page, ctx.player.api.duration(p)),
            pts: { u: number; t: number; span?: TimelineSpan }[] = [];
          if (tl.spans.length) {
            let off = 0;
            for (const s of tl.spans) {
              for (const b of rawMarks(s.book ?? p.book).mediaMarks(s.page.name))
                if (b.t >= s.a && b.t <= s.b) pts.push({ u: off + b.t - s.a, t: b.t, span: s });
              off += Math.max(0, s.b - s.a);
            }
          } else {
            const clip = clipOf(p.page);
            for (const b of rawMarks(p.book).mediaMarks(p.page.name))
              if (!clip || (b.t >= clip.a && b.t <= clip.b)) pts.push({ u: b.t, t: b.t });
          }
          const now =
              (tl.spans.length ? toAxis(tl, p.book, p.page, ctx.player.api.time(p)) : null) ?? ctx.player.api.time(p),
            hit = stepMark(
              pts.map((x) => x.u),
              now,
              d,
              d > 0 || !Q().playing() ? EPS : 1,
            );
          if (!hit) return say(t('bmNone'));
          const pt = pts[hit.k];
          if (!pt.span || (pt.span.page === p.page && (pt.span.book ?? p.book) === p.book))
            ctx.player.api.seek(p, pt.t);
          else M().merge.seek(pt.span, pt.t);
          say(hit.wrap ? t(d > 0 ? 'bmWrap' : 'bmWrapBack') : fmt('bmN', { n: hit.k + 1, m: pts.length }));
        },
      };
    });
    const deckkeys = deckKeys(ctx, {
      player: tp,
      hud,
      turn: trackCue,
      mark,
    });

    let frame = 0;
    function later(): void {
      frame ||= window.requestAnimationFrame(() => {
        frame = 0;
        refresh();
      });
    }
    function labels(): void {
      for (const el of [root, dock])
        for (const b of el.querySelectorAll<HTMLButtonElement>('button[data-label]'))
          if (b.dataset.label) setKey(b, b.dataset.label);
      scopeCycle.sync();
      rate.sync();
      volumeRow.sync();
      mg.refresh();
      root.setAttribute('aria-label', t('deckPanel'));
      dock.setAttribute('aria-label', t('controlBar'));
      bar.lang();
    }
    const view: DeckViewInternal = {
      media(key) {
        if (key === 'time') return progress();
        if (key === 'state') {
          states();
          return progress();
        }
        if (key === 'volume') {
          volumeRow.sync();
          return syncRows();
        }
        if (key === 'merge') {
          mg.refresh();
          syncRows();
          return later();
        }
        if (key === 'track' || key === 'display' || key === 'deck' || key === 'controls') later();
      },
      queue: states,
      states,
      range() {
        bar.marks();
        syncMarks();
      },
      marks(book) {
        bar.marks(book);
        syncMarks();
      },
      cover(book) {
        audioStage.cover(book);
      },
      lang() {
        labels();
        tools.layout();
        syncRows();
        later();
      },
    };
    views.add(view);
    labels();
    refresh();
    ctx.lists.changed('right');
    ctx.lists.changed('right', 'show');
    return {
      root,
      screen,
      ready,
      destroy() {
        if (!views.delete(view)) return;
        life.abort();
        cancelAnimationFrame(frame);
        resizing?.done(false);
        tools.hide();
        deckkeys.destroy();
        subs.destroy();
        rate.hide();
        scopeCycle.hide();
        mg.destroy();
        unsurface();
        audioStage.destroy();
        hud.hide();
        if (M().stage.container === screen) M().stage.drop();
        root.remove();
      },
    };
  }
  return (box, resize) => {
    const life = new AbortController();
    try {
      return build(box, resize, life);
    } catch (e) {
      life.abort();
      box.replaceChildren();
      throw e;
    }
  };
}
