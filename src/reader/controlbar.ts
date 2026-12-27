import type { Ctx } from '../types/ctx.ts';
import type { PlayMode } from '../types/prefs.ts';
import { extend } from '../core/lang.ts';
import { disabledControls, autoplayOk, MODES, LOOPS } from '../core/control.ts';
import { setIcon, setLabel, showing as isShowing } from '../ui/dom.ts';
import { isVirtual } from '../core/virtual.ts';
import { onNewWindow } from '../ui/newwin.ts';
import { ctlBar, pressed, labelOf } from '../ui/ctlbar.ts';
import * as form from '../ui/form.ts';
import type { KeyRow } from '../ui/keyrow.ts';
import { readBar } from './readbar.ts';
import { cycle } from '../ui/cycle.ts';
import { scrollDial } from './controlbar-dial.ts';
import { rateDial, volume } from '../media/rows.ts';
import type { MediaApi } from '../media/types.ts';
import { t, fmt } from '../core/locale.ts';
import { neighbor } from './session.ts';

extend({
  cbScoped: [
    'Only switches within the shelf filter results',
    '仅在书架筛选结果内切换',
    '本棚の絞り込み結果の中だけで切り替え',
    '책장 필터 결과 안에서만 전환',
  ],
  cbScrollRate: ['Scroll speed', '滚动速率', 'スクロール速度', '스크롤 속도'],
  cbContinuous: ['Continuous', '连续', '連続', '연속'],
  cbOne: ['Paged', '翻页', 'ページ送り', '페이지 넘김'],
  cbAutoFit: ['Auto', '自适应', '自動', '자동'],
  cbMulti: ['Smart spread', '智能多图', '自動見開き', '스마트 펼침'],
  cbFitShort: ['Fit width', '适宽', '幅合わせ', '폭 맞춤'],
  cbFitActual: ['Actual size', '原大', '原寸', '원본 크기'],
  cbFitLabel: ['Fit', '画面适应', 'フィット', '맞춤'],
  cbRtl: ['Right to left', '从右往左', '右から左へ', '오른쪽에서 왼쪽으로'],
  cbAutoVideo: ['Autoplay videos', '自动播放视频', '動画を自動再生', '동영상 자동 재생'],
  cbLayoutLabel: ['Layout', '版面', 'レイアウト', '레이아웃'],
  cbMode: ['Scroll mode', '滚动模式', 'スクロールモード', '스크롤 모드'],
  cbComic: ['Image', '图片', '画像', '이미지'],
  cbMixed: ['Mixed', '混合', 'ミックス', '혼합'],
  cbMedia: ['Media', '影音', 'メディア', '미디어'],
  cbAutoScroll: ['Auto-scroll', '自动滚动', '自動スクロール', '자동 스크롤'],
  cbAutoScrollStop: ['Stop auto-scroll', '停止自动滚动', '自動スクロールを停止', '자동 스크롤 중지'],
  cbCopy: ['Copy', '复制', 'コピー', '복사'],
  cbLoopLabel: ['Loop', '循环', 'ループ', '반복'],
  cbLoopFile: ['File', '单文件', '1 ファイル', '파일'],
  cbLoopBook: ['Book', '本书', 'この本', '이 책'],
  cbLoopBooks: ['All books', '跨书', '本をまたぐ', '책 넘어'],
});

const ORDER = [
  ...['scrollRate', 'rate', 'bookmark', '|', 'mode', 'layout', 'fit', 'loop', '|', 'volume'],
  ...['|', 'section', 'cover', 'copy', 'origin', '|', 'autoplay', 'rtl', '|', 'refresh'],
];
const COLLAPSE = ['loop', 'fit', 'layout', 'mode', 'volume', 'bookmark', 'rate', 'scrollRate'];
const MODE_ICON: Record<PlayMode, string> = { comic: 'mode-comic', mixed: 'mode-mixed', media: 'mode-media' },
  MODE_LABEL: Record<PlayMode, string> = { comic: 'cbComic', mixed: 'cbMixed', media: 'cbMedia' },
  FIT = {
    auto: { icon: 'fit-auto', label: 'cbAutoFit' },
    width: { icon: 'fit', label: 'cbFitShort' },
    actual: { icon: 'fit-actual', label: 'cbFitActual' },
  },
  LOOP = {
    file: { icon: 'loop-file', label: 'cbLoopFile' },
    book: { icon: 'loop-book', label: 'cbLoopBook' },
    books: { icon: 'loop-books', label: 'cbLoopBooks' },
  };

export function install(ctx: Ctx, keys: KeyRow) {
  const { main } = ctx;
  const T = () => ctx.transport;
  const shell = ctlBar({ ids: { bar: 'controlbar', info: 'filebar' }, keys });
  const { bar, btn } = shell;

  const prevBook = btn('prevBook', 'book-prev', 'prev', null, 'cb-book'),
    nextBook = btn('nextBook', 'book-next', 'next', null, 'cb-book');
  prevBook.dataset.act = 'prev';
  nextBook.dataset.act = 'next';
  onNewWindow((target) => {
    const b = target.closest<HTMLButtonElement>('.cb-book');
    if (!b || !bar.contains(b) || b.disabled) return null;
    const book = neighbor(b === prevBook ? -1 : 1);
    return book ? { el: b, kind: 'window', run: () => ctx.openWindow({ book: book.id }) } : null;
  });
  const speed = scrollDial(ctx);
  shell.part('scrollRate', speed);
  const rate = rateDial(ctx);
  shell.part('rate', rate);
  const modeCycle = cycle({
    id: 'mode',
    states: MODES.map((m) => ({ value: m, icon: MODE_ICON[m] })),
    get: () => T().mode,
    set: (m) => T().setMode(m),
    label(m) {
      const n = m === T().mode ? ctx.fold.count() : 0;
      return t(MODE_LABEL[m]) + (n ? ' · ' + fmt('hidCount', { n }) : '');
    },
    title: () => t('cbMode'),
    cls: 'cb-btn',
    popCls: 'cb-pop',
  });
  shell.part('mode', modeCycle);
  const layout = cycle<'single' | 'strip'>({
    id: 'layout',
    states: [
      { value: 'single', icon: 'single-file' },
      { value: 'strip', icon: 'strip' },
    ],
    get: () => (T().single ? 'single' : 'strip'),
    set: (v) => T().setSingle(v === 'single'),
    label: (v) => t(v === 'single' ? 'cbOne' : 'cbContinuous'),
    title: () => t('cbLayoutLabel'),
    cls: 'cb-btn',
    popCls: 'cb-pop',
  });
  shell.part('layout', layout);
  const loop = cycle({
    id: 'loop',
    states: LOOPS.map((v) => ({ value: v, icon: LOOP[v].icon })),
    get: () => T().loop,
    set: (v) => T().setLoop(v),
    label: (v) => t(LOOP[v].label),
    title: () => t('cbLoopLabel'),
    cls: 'cb-btn',
    popCls: 'cb-pop',
  });
  shell.part('loop', loop);
  const play = btn('play', 'scroll-down', 'cbAutoScroll', () => T().toggle(), 'cb-round run');

  shell.mount(play, prevBook, nextBook);

  const autoplay = form.iconAct({
    icon: 'autoplay',
    label: () => t('cbAutoVideo'),
    pressed: () => ctx.get('autoplay') === true,
    click: () => ctx.put('autoplay', ctx.get('autoplay') !== true),
    why: () => (autoplayOk(T().mode) ? null : t('mvAutoplayComic')),
    keep: true,
  });
  const rtl = form.iconAct({
    icon: 'rtl',
    label: () => t('cbRtl'),
    pressed: () => ctx.view.rtl,
    click() {
      ctx.view.setRtl(!ctx.view.rtl);
      ctx.put('rtl', ctx.view.rtl);
    },
    keep: true,
  });
  const refresh = form.iconAct({ icon: 'refresh', label: () => t('refresh'), click: () => {} });
  refresh.el.dataset.act = 'refresh';
  keys.add({ id: 'autoplay', ...autoplay, tier: 2 });
  keys.add({ id: 'rtl', ...rtl, tier: 2 });
  keys.add({ id: 'refresh', ...refresh, tier: 2 });
  const syncFit = () => {
    const b = keys.get('fit')!.el,
      fit = FIT[ctx.view.fit === 'auto' ? 'auto' : ctx.view.fit ? 'width' : 'actual'];
    layout.sync();
    setIcon(b, T().single ? 'book-open' : fit.icon);
    setLabel(b, T().single ? t('cbMulti') : t('cbFitLabel') + ' · ' + t(fit.label));
    if (T().single) pressed(b, ctx.view.multiImage);
    else b.removeAttribute('aria-pressed');
  };
  for (const id of ['scrollRate', 'rate', 'mode', 'layout', 'loop']) shell.key(id);
  keys.arrange(ORDER);
  keys.setCollapse(COLLAPSE);
  syncFit();
  ctx.on('lang', syncFit);
  const reading = readBar(ctx, { seek: shell.seek, info: shell.info, showing: () => showing() });

  const showing = () => !bar.hidden && isShowing(ctx.bottomBar.el);
  const others = () => !!ctx.current && ctx.readingList().some((b) => b !== ctx.current);
  const drawerOpen = () => keys.drawer.matches(':popover-open');
  const syncRows = () => drawerOpen() && keys.syncRows();
  function texts() {
    shell.texts((b) => b.classList.contains('cb-book'));
    for (const b of [prevBook, nextBook]) b.setAttribute('aria-label', labelOf(b));
  }
  function syncBooks() {
    const o = others(),
      scoped = !!ctx.filtering();
    for (const b of [prevBook, nextBook]) {
      b.disabled = !o;
      b.classList.toggle('scoped', scoped);
      delete b.dataset.tip;
      b.setAttribute('aria-label', labelOf(b) + (scoped ? ' · ' + t('cbScoped') : ''));
    }
  }
  let peeking = false;
  function wirePeek() {
    if (peeking) return;
    peeking = true;
    ctx.bookPeek.attach(bar, (target: EventTarget | null) => {
      const el = target instanceof Element ? target.closest('.cb-book') : null;
      if (!el || !bar.contains(el)) return null;
      const book = neighbor(el === prevBook ? -1 : 1);
      return book ? { el, book, note: ctx.filtering() ? t('cbScoped') : '', over: bar } : null;
    });
  }
  function syncTransport() {
    const tr = T(),
      off = disabledControls({ mode: tr.mode });
    setIcon(play, tr.running ? 'pause' : 'scroll-down');
    play.label = tr.running ? 'cbAutoScrollStop' : 'cbAutoScroll';
    setLabel(play, t(play.label));
    pressed(play, tr.running);
    speed.button.hidden = off.has('scrollRate');
    rate.button.hidden = !speed.button.hidden;
    modeCycle.sync();
    loop.sync();
    refresh.el.hidden = !!ctx.current && isVirtual(ctx.current);
    modeCycle.button.toggleAttribute('data-dot', ctx.fold.count() > 0);
    speed.sync();
    rate.sync();
    bar.dataset.mode = tr.mode;
    syncFit();
    syncRows();
  }
  function syncAll() {
    texts();
    syncBooks();
    syncTransport();
    reading.sync();
  }

  ctx.prefs.add('cbPin', false);
  keys.observe();
  const state = ctx.bottomBar.add({
    page: 'reader',
    el: bar,
    area: main,
    can: () => !!ctx.current,
    canDock: () => !!ctx.current,
    sync() {
      wirePeek();
      syncAll();
      keys.layout();
    },
    hide: shell.hidePops,
    changed: (on) => ctx.emit('controlbar', on),
    pinChanged: () => ctx.emit('controlbar', showing(), 'pin'),
    focus: () => main.focus(),
  });
  const { show, dock } = state;
  ctx.on('select', () => {
    dock();
    if (!ctx.current) show(false);
    else setTimeout(() => (showing() ? syncAll() : syncTransport()));
  });
  const refreshMedia = () => {
    if (!showing()) return;
    syncRows();
  };
  for (const event of ['books', 'reading'] as const)
    ctx.on(event, () => {
      if (showing()) {
        syncBooks();
        refreshMedia();
      }
    });
  ctx.on('synced', (book) => book === ctx.current && syncTransport());
  ctx.on('transport', () => {
    syncTransport();
    if (showing()) refreshMedia();
  });
  ctx.on('layout', syncFit);
  ctx.on('queue', refreshMedia);
  ctx.on('fold', syncTransport);
  ctx.on('media', (key) => {
    if (!showing() || key === 'time') return;
    if (key !== 'merge') refreshMedia();
  });
  ctx.on('lang', () => showing() && (syncAll(), keys.layout()));
  texts();
  ctx.controlBar = state;
  return (media: MediaApi) => {
    const dial = volume(media).dial();
    shell.part('volume', dial);
    shell.key('volume');
    ctx.on('media', (key) => key === 'volume' && dial.sync());
    ctx.on('lang', dial.sync);
    dial.sync();
  };
}
