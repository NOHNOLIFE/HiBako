import { make, icon } from '../ui/dom.ts';
import { t } from '../core/locale.ts';
import type { Ctx } from '../types/ctx.ts';
import { extend } from '../core/lang.ts';
import { PASSAGES } from '../core/passages.ts';
import type { Passage } from '../core/passages.ts';
import { createEscTapper, passageFor, pickPassageIndex } from '../core/quickhide.ts';

extend({
  quickHide: ['Quick Hide', '快速隐藏', 'クイック非表示', '빠른 숨기기'],
  quickHideExit: ['Exit Quick Hide', '退出快速隐藏', 'クイック非表示を終了', '빠른 숨기기 종료'],
});

const BOOK_FAVICON =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#9aa0a6" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5v-15A1.5 1.5 0 0 1 5.5 3H20v18H5.5A1.5 1.5 0 0 1 4 19.5z"/><path d="M4 18h16"/></svg>',
  );

const READ_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ', 'Tab']);

export function silence(ctx: Ctx): void {
  ctx.transport.stop();
  ctx.motion.stop();
  for (const p of ctx.player.list()) {
    p.wantPlay = false;
    ctx.player.api.pause(p);
  }
  for (const el of document.querySelectorAll<HTMLMediaElement>('video, audio')) {
    if (!el.paused) el.pause();
  }
  try {
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'none';
  } catch {}
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
}

export function install(ctx: Ctx): () => void {
  let connected = false;
  const dialog = make('dialog', 'qh-mask');
  dialog.id = 'quickHide';
  dialog.setAttribute('aria-modal', 'true');
  dialog.dataset.mask = '';

  const top = make('header', 'qh-bar'),
    bookMeta = make('div', 'qh-brand'),
    bookTitle = make('span', 'qh-book'),
    bookAuthor = make('span', 'qh-author'),
    right = make('div', 'qh-right'),
    topChapter = make('span', 'qh-top-ch'),
    exitBtn = make('button', 'qh-exit');
  exitBtn.type = 'button';
  exitBtn.append(icon('close'));
  bookMeta.append(bookTitle, bookAuthor);
  right.append(topChapter, exitBtn);
  top.append(bookMeta, right);

  const scroller = make('div', 'qh-scroll');
  scroller.tabIndex = -1;
  const article = make('article', 'qh-page'),
    h1 = make('h1', 'qh-title'),
    sub = make('p', 'qh-sub'),
    body = make('div', 'qh-body'),
    foot = make('footer', 'qh-foot', '— 1 —');
  article.append(h1, sub, body, foot);
  scroller.append(article);
  dialog.append(top, scroller);
  document.body.append(dialog);

  const peerShift = Math.floor(Math.random() * 997);
  let active = false,
    seedSeq = Math.floor(Math.random() * 16),
    lastIndex = -1,
    savedTitle = '',
    savedIcon: string | null = null,
    prevFocus: HTMLElement | null = null;

  const onTop = new MutationObserver((records) => {
    const above = records.some(
      (r) => r.target !== dialog && r.target instanceof HTMLDialogElement && r.target.matches(':modal'),
    );
    if (!above) return;
    const y = scroller.scrollTop;
    dialog.close();
    dialog.showModal();
    scroller.scrollTop = y;
    scroller.focus({ preventScroll: true });
  });

  const tapper = createEscTapper();
  const iconLink = (): HTMLLinkElement | null => document.querySelector<HTMLLinkElement>('link[rel~="icon"]');

  function syncLabels(): void {
    const exitLabel = t('quickHideExit');
    exitBtn.dataset.tip = exitLabel;
    exitBtn.setAttribute('aria-label', exitLabel);
    dialog.setAttribute('aria-label', t('quickHide'));
  }
  syncLabels();

  function render(p: Passage): void {
    bookTitle.textContent = p.title;
    bookAuthor.textContent = p.author;
    topChapter.textContent = p.chapter;
    h1.textContent = p.title;
    sub.textContent = `${p.author} · ${p.chapter}`;
    body.replaceChildren(...p.paragraphs.map((text) => make('p', '', text)));
    const cjk = ctx.lang === 'zh' || ctx.lang === 'ja';
    body.classList.toggle('cjk', cjk);
    document.title = p.title;
  }

  function enter(seed: number, remote: boolean): number {
    if (connected) {
      silence(ctx);
      ctx.doc.stop();
    }
    const list = PASSAGES[ctx.lang] ?? PASSAGES.en,
      idx = pickPassageIndex(list.length, seed, remote, peerShift, lastIndex);
    if (active) return lastIndex >= 0 ? lastIndex : idx;
    active = true;
    lastIndex = idx;
    savedTitle = document.title;
    const link = iconLink();
    savedIcon = link?.getAttribute('href') ?? null;
    if (link) link.setAttribute('href', BOOK_FAVICON);
    prevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    render(passageFor(ctx.lang, idx));
    if (!dialog.open) dialog.showModal();
    scroller.scrollTop = 0;
    scroller.focus({ preventScroll: true });
    onTop.observe(document.documentElement, { subtree: true, attributeFilter: ['open'] });
    return idx;
  }

  function leave(): void {
    if (!active) return;
    active = false;
    onTop.disconnect();
    tapper.reset();
    if (dialog.open) dialog.close();
    document.title = savedTitle;
    const link = iconLink();
    if (link && savedIcon !== null) link.setAttribute('href', savedIcon);
    const back = prevFocus?.isConnected ? prevFocus : ctx.main;
    prevFocus = null;
    back.focus({ preventScroll: true });
  }

  function trigger(): void {
    const idx = enter(seedSeq++, false);
    if (connected) ctx.broadcastHide(idx);
  }

  dialog.addEventListener('cancel', (e) => e.preventDefault());
  exitBtn.addEventListener('click', leave);

  window.addEventListener(
    'keydown',
    (e) => {
      if (tapper.feed(e, performance.now())) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (active) leave();
        else trigger();
        return;
      }
      if (!active) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      e.stopPropagation();
      const allow = READ_KEYS.has(e.key) || (e.key === 'Enter' && e.target === exitBtn);
      if (!allow) e.preventDefault();
    },
    true,
  );

  document.addEventListener(
    'beforetoggle',
    (e) => {
      const el = e.target;
      if (active && (e as ToggleEvent).newState === 'open' && el instanceof HTMLElement && el.popover !== null)
        e.preventDefault();
    },
    true,
  );
  for (const type of ['dragenter', 'dragover', 'dragleave', 'drop'] as const)
    window.addEventListener(
      type,
      (e) => {
        if (!active) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (type === 'dragover' && e.dataTransfer) e.dataTransfer.dropEffect = 'none';
      },
      true,
    );

  ctx.on('quickHide', (seed) => {
    enter(seed, true);
  });
  ctx.on('lang', () => {
    syncLabels();
    if (active && lastIndex >= 0) render(passageFor(ctx.lang, lastIndex));
  });

  ctx.actions.quickHide = trigger;
  return () => {
    connected = true;
    if (active) ctx.broadcastHide(lastIndex);
  };
}
