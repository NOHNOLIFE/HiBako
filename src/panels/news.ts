import { extend } from '../core/lang.ts';
import { fmt, lang, t } from '../core/locale.ts';
import {
  MAX_FEED,
  parseFeed,
  pickWords,
  plan,
  readNotices,
  readState,
  readUpdates,
  refreshDue,
  unread,
  urgent,
} from '../core/news.ts';
import type { Phase, Popup } from '../core/news.ts';
import { RELEASES } from '../core/releases.ts';
import { isFrozen, storage } from '../core/store.ts';
import { alertBox } from '../ui/alertbox.ts';
import { banner } from '../ui/banner.ts';
import type { BannerHandle } from '../ui/banner.ts';
import { backdropClose, dialogHeader } from '../ui/dialog.ts';
import { $, icon, make, say } from '../ui/dom.ts';
import { renderMd } from '../ui/mdview.ts';
import { LOCAL, updating } from '../reader/update.ts';
import { watchIdle } from './idle.ts';
import { openSettingsPage } from './settings.ts';
import type { Notice, NewsState, Release } from '../types/news.ts';
import type { Ctx } from '../types/ctx.ts';

extend({
  newsUpdates: ['Updates', '更新内容', '更新内容', '업데이트 내용'],
  newsNotices: ['Announcements', '公告', 'お知らせ', '공지'],
  newsVersion: ['Version {v}', '版本 {v}', 'バージョン {v}', '버전 {v}'],
  newsUpToDate: ['Up to date', '已是最新', '最新です', '최신 상태'],
  newsReset: [
    'Notice cache and shown records cleared',
    '已清空公告缓存与已弹记录',
    'お知らせのキャッシュと表示履歴を消去しました',
    '공지 캐시와 표시 기록을 지웠습니다',
  ],
  newsNew: ['New', '新', '新着', '새 소식'],
  newsEmptyNotices: ['No announcements', '暂无公告', 'お知らせはありません', '공지가 없습니다'],
  newsFoot: [
    'Updates download quietly and apply the next time all HiBako windows are closed and reopened.',
    '更新会在后台静默下载，关闭全部 HiBako 窗口后重新打开即生效。',
    '更新はバックグラウンドで取得され、すべての HiBako ウィンドウを閉じて開き直すと適用されます。',
    '업데이트는 백그라운드에서 받으며, 모든 HiBako 창을 닫았다가 다시 열면 적용됩니다.',
  ],
  newsUpdated: ['Updated to v{v}', '已更新到 v{v}', 'v{v} に更新しました', 'v{v}(으)로 업데이트했습니다'],
  newsMore: ['{n} new announcement(s)', '{n} 条新公告', '新しいお知らせ {n} 件', '새 공지 {n}건'],
  newsMany: ['{n} new announcements', '{n} 条新公告', '新しいお知らせ {n} 件', '새 공지 {n}건'],
  newsRelease: ['HiBako {v}', 'HiBako {v}', 'HiBako {v}', 'HiBako {v}'],
  newsView: ['View', '查看', '表示', '보기'],
  newsAll: ['All updates', '全部更新与公告', 'すべて表示', '모두 보기'],
  newsPromo: ['Event', '活动', 'イベント', '이벤트'],
  newsNotice: ['Notice', '公告', 'お知らせ', '공지'],
  updateReady: [
    'A new version is ready',
    '新版本已就绪',
    '新しいバージョンの準備ができました',
    '새 버전이 준비되었습니다',
  ],
  updateNow: ['Refresh now', '立即刷新', '今すぐ更新', '지금 새로 고침'],
  updateNowTip: [
    'Reloads every open HiBako window',
    '会重新载入所有已打开的 HiBako 窗口',
    '開いているすべての HiBako ウィンドウを再読み込みします',
    '열려 있는 모든 HiBako 창을 다시 불러옵니다',
  ],
});

declare const __MV_VERSION__: string;

const KEY = 'mv2:news',
  FEED = 'notices/notices.json',
  PULL = LOCAL ? 0 : 6 * 3600e3,
  SETTLE = 1200,
  WAIT_FEED = 3000,
  TOAST = 10000,
  UPDATED = 5000,
  DUE_DAYS = 3;
type Tab = 'updates' | 'notices';

const load = (): NewsState => readState(storage().kv.get(KEY), Date.now(), __MV_VERSION__),
  save = (s: NewsState): void => {
    if (!isFrozen()) storage().kv.set(KEY, JSON.stringify(s));
  };
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export function install(ctx: Ctx): void {
  const dialog = make('dialog', 'news-panel'),
    header = dialogHeader({ id: 'newsTitle', onClose: () => dialog.close() }),
    status = make('div', 'news-status'),
    ver = make('strong'),
    state = make('span', 'news-state'),
    apply = make('button', 'primary'),
    tabs = make('div', 'news-tabs'),
    list = make('div', 'news-list'),
    tabBtn = {
      updates: make('button', 'news-tab', t('newsUpdates')),
      notices: make('button', 'news-tab', t('newsNotices')),
    };
  dialog.id = 'newsPanel';
  dialog.setAttribute('aria-labelledby', 'newsTitle');
  tabs.setAttribute('role', 'tablist');
  for (const [name, b] of Object.entries(tabBtn) as [Tab, HTMLButtonElement][]) {
    b.setAttribute('role', 'tab');
    b.onclick = () => show(name);
  }
  tabs.append(tabBtn.updates, tabBtn.notices);
  apply.append(icon('refresh'), make('span', '', t('updateNow')));
  apply.hidden = true;
  apply.onclick = () => {
    apply.disabled = true;
    ctx.emit('swApply');
  };
  status.append(ver, state, apply);
  dialog.append(header.head, status, tabs, list);
  document.body.append(dialog);
  backdropClose(dialog);
  header.title.addEventListener('click', (e) => {
    if (e.ctrlKey && e.shiftKey) void reset(false).then(() => say(t('newsReset')));
  });

  tabs.hidden = !RELEASES.length;
  let tabNow: Tab = 'updates',
    fresh = { v: new Set<string>(), n: new Set<string>() },
    waiting = false,
    bar: BannerHandle | null = null,
    pulled = 0;

  const notices = (): Notice[] => load().feed.items;
  const dots = (): void => {
    const s = load(),
      u = unread(s, RELEASES, s.feed.items, __MV_VERSION__);
    for (const el of document.querySelectorAll('[data-act="news"], .tb[data-act="settings"]'))
      el.toggleAttribute('data-dot', !!(u.releases.length + u.notices.length));
    tabBtn.updates.toggleAttribute('data-dot', !!u.releases.length);
    tabBtn.notices.toggleAttribute('data-dot', !!u.notices.length);
  };
  const md = (src: string): HTMLElement => {
    const el = make('div', 'md-flow');
    el.append(renderMd(src));
    return el;
  };
  function item(title: string, sub: string, body: string, isNew: boolean, chip?: string): HTMLElement {
    const el = make('article', 'news-item'),
      h = make('h3', '', title);
    if (chip) h.append(make('span', 'news-chip', chip));
    if (isNew) h.append(make('span', 'news-chip new', t('newsNew')));
    el.append(h);
    if (sub) el.append(make('time', '', sub));
    if (body) el.append(md(body));
    return el;
  }
  function render(): void {
    header.sync(t('news'));
    ver.textContent = fmt('newsVersion', { v: __MV_VERSION__ });
    state.textContent = t(waiting ? 'updateReady' : 'newsUpToDate');
    state.dataset.tip = t('newsFoot');
    apply.hidden = !waiting;
    apply.querySelector('span')!.textContent = t('updateNow');
    tabBtn.updates.textContent = t('newsUpdates');
    tabBtn.notices.textContent = t('newsNotices');
    for (const [name, b] of Object.entries(tabBtn)) b.setAttribute('aria-selected', String(name === tabNow));
    const rows: HTMLElement[] = [];
    if (tabNow === 'updates')
      for (const r of RELEASES)
        rows.push(item(fmt('newsRelease', { v: r.v }), r.date, pickWords(r.body, lang), fresh.v.has(r.v)));
    else {
      for (const n of notices())
        rows.push(
          item(
            pickWords(n.title, lang),
            new Date(n.from).toLocaleDateString(lang),
            pickWords(n.body, lang),
            fresh.n.has(n.id),
            t(n.type === 'promo' ? 'newsPromo' : 'newsNotice'),
          ),
        );
      if (!rows.length) rows.push(make('p', 'news-empty', t('newsEmptyNotices')));
    }
    list.replaceChildren(...rows);
    list.scrollTop = 0;
    dots();
  }
  function show(name: Tab): void {
    tabNow = name;
    const s = load();
    save(name === 'updates' ? readUpdates(s, __MV_VERSION__) : readNotices(s, s.feed.items));
    render();
  }
  function open(name?: Tab): void {
    const s = load(),
      u = unread(s, RELEASES, s.feed.items, __MV_VERSION__);
    fresh = { v: new Set(u.releases.map((r) => r.v)), n: new Set(u.notices.map((n) => n.id)) };
    openSettingsPage(dialog);
    show(name ?? (!RELEASES.length || (!u.releases.length && u.notices.length) ? 'notices' : 'updates'));
  }
  ctx.actions.news = () => open();
  ctx.on('lang', () => {
    if (dialog.open) render();
  });
  dialog.addEventListener('close', () => dots());

  function toastText(p: Popup): string {
    const n = p.notices.length;
    if (p.releases.length || !n)
      return fmt('newsUpdated', { v: __MV_VERSION__ }) + (n ? ' · ' + fmt('newsMore', { n }) : '');
    return n === 1 ? pickWords(p.notices[0].title, lang) : fmt('newsMany', { n });
  }
  function toast(p: Popup, away: boolean): void {
    document.getElementById('newsToast')?.remove();
    let timer = 0;
    const b: BannerHandle = banner({
      id: 'newsToast',
      icon: 'news',
      text: 'news',
      tone: 'neutral',
      float: true,
      actions: [
        {
          key: 'newsView',
          primary: true,
          run() {
            gone();
            open(p.releases.length ? 'updates' : 'notices');
          },
        },
        { key: 'close', icon: 'close', iconOnly: true, run: () => gone() },
      ],
    });
    function gone(): void {
      clearTimeout(timer);
      b.el.remove();
    }
    const arm = (ms: number): void => {
      clearTimeout(timer);
      timer = window.setTimeout(gone, ms);
    };
    delete b.text.dataset.t;
    b.text.textContent = toastText(p);
    b.el.addEventListener('pointerenter', () => clearTimeout(timer));
    b.el.addEventListener('pointerleave', () => arm(4000));
    b.show();
    if (away) onBack(() => arm(TOAST));
    else arm(p.releases.length ? UPDATED : TOAST);
  }
  function modal(p: Popup): void {
    const f = p.focus;
    if (!f) return;
    const rel = 'v' in f,
      wrap = make('div', 'md-wrap'),
      body = pickWords(f.body, lang);
    if (body) wrap.append(md(body));
    const tab: Tab = rel ? 'updates' : 'notices';
    alertBox({
      id: 'newsModal',
      icon: 'news',
      title: rel ? fmt('newsRelease', { v: (f as Release).v }) : pickWords((f as Notice).title, lang),
      body: wrap,
      actions: [
        { text: t('newsAll'), run: () => void open(tab) },
        { text: t('close'), primary: true },
      ],
    });
  }
  const shelf = (): HTMLDialogElement => $('shelf') as HTMLDialogElement;
  const BUILD = [...document.querySelectorAll('script[src], link[rel="stylesheet"]')]
    .map((el) => el.getAttribute('src') ?? el.getAttribute('href'))
    .join();
  function run(phase: Phase, rest = 0): boolean {
    if (isFrozen() || updating()) return false;
    const s = load(),
      r = plan(s, RELEASES, s.feed.items, __MV_VERSION__, Date.now(), phase, rest);
    if (phase === 'idle' && !r.popup) return false;
    save({ ...r.commit, build: BUILD });
    dots();
    const rebuilt = phase === 'start' && s.seen === __MV_VERSION__ && !!s.build && s.build !== BUILD,
      popup = r.popup ?? (rebuilt ? { mode: 'toast', focus: null, releases: RELEASES.slice(0, 1), notices: [] } : null);
    if (popup) popup.mode === 'modal' ? modal(popup) : toast(popup, phase === 'idle');
    return !!popup;
  }
  const onBack = watchIdle(ctx, (ms) => run('idle', ms));
  const settle = (): boolean => run('start') || (shelf().open && run('shelf'));

  async function pull(force = false): Promise<void> {
    const s = load();
    if (!force && Date.now() - s.at < PULL) return;
    pulled = Date.now();
    try {
      const res = await fetch(force ? FEED + '?_=' + Date.now() : FEED, {
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(8000),
      });
      const text = res.ok ? await res.text() : '';
      if (!text || text.length > MAX_FEED) return;
      const now = Date.now(),
        feed = parseFeed(JSON.parse(text), now, __MV_VERSION__);
      save({ ...load(), feed, at: now });
      if (dialog.open) render();
      dots();
      due();
    } catch {}
  }

  function due(): void {
    const s = load();
    if (waiting && (LOCAL || urgent(s, __MV_VERSION__))) return void ctx.emit('swApply');
    if (!waiting || !refreshDue(s, Date.now(), DUE_DAYS)) {
      bar?.el.remove();
      bar = null;
      return;
    }
    if (bar) return;
    bar = banner({
      id: 'swUpdate',
      icon: 'refresh',
      text: 'updateReady',
      tone: 'neutral',
      float: true,
      actions: [
        {
          key: 'updateNow',
          tip: 'updateNowTip',
          icon: 'refresh',
          primary: true,
          run(now) {
            now.disabled = true;
            ctx.emit('swApply');
          },
        },
        {
          key: 'close',
          icon: 'close',
          iconOnly: true,
          run() {
            save({ ...load(), wait: Date.now() });
            due();
          },
        },
      ],
    });
    bar.show();
  }
  ctx.on('swReady', (w) => {
    waiting = w;
    const s = load();
    if (w && s.wait === null) save({ ...s, wait: Date.now() });
    else if (!w && s.wait !== null) save({ ...s, wait: null });
    if (dialog.open) render();
    due();
    if (w && !LOCAL) void pull(true);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    due();
    if (Date.now() - pulled >= PULL) void pull();
  });

  new MutationObserver(() => {
    if (shelf().open) setTimeout(() => run('shelf'), 400);
  }).observe(shelf(), { attributes: true, attributeFilter: ['open'] });

  async function reset(all: boolean): Promise<void> {
    const s = load();
    save({
      ...s,
      shown: {},
      done: [],
      at: 0,
      feed: { min: null, items: [] },
      ...(all ? { seen: '0.0.0', read: '0.0.0' } : {}),
    });
    await pull(true);
    settle();
    dots();
    if (dialog.open) render();
  }
  (globalThis as typeof globalThis & { mvNews?: unknown }).mvNews = { reset: (all = false) => reset(all), state: load };

  void (async () => {
    const feed = pull();
    await sleep(SETTLE);
    await Promise.race([feed, sleep(WAIT_FEED)]);
    while (updating()) await sleep(200);
    settle();
  })();
  dots();
}
