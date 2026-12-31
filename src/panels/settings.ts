import { extend } from '../core/lang.ts';
import { resetPrefs } from '../core/prefs.ts';
import { dialogHeader, backdropClose } from '../ui/dialog.ts';
import type { Ctx } from '../types/ctx.ts';
import type { SettingContent, SettingItem, SettingToggle } from '../types/runtime.ts';
import { dropdown } from '../ui/dropdown.ts';
import { bindSwitch, moreTip, segments } from '../ui/form.ts';
import { $, iconButton, setLabel, safe, make, icon } from '../ui/dom.ts';
import { t } from '../core/locale.ts';
import { bindAction, settingAction } from './settingAction.ts';
extend({
  setBack: ['Back to settings', '返回设置', '設定に戻る', '설정으로 돌아가기'],
  setGeneral: ['General', '常规', '一般', '일반'],
  setReading: ['Reading', '阅读', '閲覧', '읽기'],
  resetPrefs: ['Reset', '重置', 'リセット', '초기화'],
  confirmResetPrefs: [
    'Restore all settings and the layout to their defaults? The page will reload. Books, bookmarks, tags and reading progress are kept.',
    '将所有设置和界面布局恢复为默认？页面会重新载入。书、书签、标签和阅读进度不受影响。',
    'すべての設定とレイアウトを既定に戻しますか？ ページを再読み込みします。本・しおり・タグ・読書位置はそのままです。',
    '모든 설정과 레이아웃을 기본값으로 되돌릴까요? 페이지를 다시 불러옵니다. 책, 책갈피, 태그, 읽기 위치는 유지됩니다.',
  ],
  visits: ['Anonymous statistics', '匿名统计', '匿名の統計', '익명 통계'],
  visitsHint: [
    'Sent at most once a day, to learn how many people use HiBako.\n\nIncluded: app version, language, system, browser, country, whether it is installed, whether touch is available, the week you started, the site you first came from, and once a week your total hours of use, rounded to half an hour.\n\nNot included: files, titles, what you viewed or any device identifier. IP addresses are not stored.\n\nCloudflare also counts page visits; this switch does not affect that.',
    '每天最多发送一次，用来了解有多少人在用。\n\n包含：应用版本、语言、系统、浏览器、国家、是否安装、是否支持触屏、从哪一周开始使用、首次来自哪个网站，以及每周一次的总使用时长（取整到半小时）。\n\n不含：文件、书名、看了什么和设备标识，也不保存 IP 地址。\n\nCloudflare 另外统计网页访问量，不受此开关控制。',
    '利用者数を把握するため、1 日に最大 1 回送信します。\n\n含む：アプリのバージョン、言語、OS、ブラウザ、国、インストールの有無、タッチ対応、使い始めた週、最初に来たときの参照元サイト、週 1 回の合計利用時間（30 分単位）。\n\n含まない：ファイル、書名、見た内容、端末の識別子。IP アドレスも保存しません。\n\nCloudflare によるページ訪問数の集計は別に行われ、このスイッチの対象外です。',
    '이용자 수를 파악하기 위해 하루에 최대 한 번 보냅니다.\n\n포함: 앱 버전, 언어, 운영체제, 브라우저, 국가, 설치 여부, 터치 지원 여부, 사용을 시작한 주, 처음 방문할 때 거쳐 온 사이트, 주 1회 총 사용 시간(30분 단위).\n\n제외: 파일, 책 제목, 본 내용, 기기 식별자. IP 주소도 저장하지 않습니다.\n\nCloudflare의 페이지 방문 수 집계는 별도이며 이 스위치의 영향을 받지 않습니다.',
  ],
  resetDone: ['Settings restored to defaults', '已重置设置', '既定の設定に戻しました', '기본 설정으로 복원했습니다'],
});

const visibility = new WeakMap<HTMLDialogElement, (on: boolean) => void>();
let nested: { page: HTMLDialogElement; restore(focus: boolean): void } | null = null;

export function openSettingsPage(page: HTMLDialogElement): void {
  if (page.open) return;
  const shell = $<HTMLDialogElement>('settings');
  if (nested) {
    nested.page.close();
    nested.restore(shell.open && page !== shell);
  }
  if (!shell.open || page === shell) return page.showModal();

  const from = document.activeElement,
    back = iconButton('chevron-down', t('setBack'), () => page.close(), 'set-back'),
    head = page.querySelector(':scope > header')!;
  back.dataset.label = 'setBack';
  head.prepend(back);
  visibility.get(shell)?.(false);
  shell.dataset.page = page.id;
  shell.setAttribute('aria-labelledby', page.getAttribute('aria-labelledby')!);
  shell.append(page);
  const events = new AbortController(),
    { signal } = events;
  function restore(focus: boolean) {
    if (nested?.restore !== restore) return;
    nested = null;
    events.abort();
    back.remove();
    document.body.append(page);
    delete shell.dataset.page;
    shell.setAttribute('aria-labelledby', 'settingsTitle');
    if (!shell.open || !focus) return;
    visibility.get(shell)?.(true);
    if (from instanceof HTMLElement && from.isConnected) from.focus({ preventScroll: true });
  }
  nested = { page, restore };
  shell.addEventListener(
    'cancel',
    (e) => {
      e.preventDefault();
      page.close();
    },
    { signal },
  );
  shell.addEventListener(
    'beforetoggle',
    (e) => {
      if (e.target === shell && e.newState === 'closed') page.close();
    },
    { signal },
  );
  head.lastElementChild!.addEventListener('click', () => shell.close(), { signal });
  page.addEventListener(
    'beforetoggle',
    (e) => {
      if (e.target !== page || e.newState !== 'closed') return;
      events.abort();
      queueMicrotask(() => restore(true));
    },
    { signal },
  );
  page.show();
  back.focus({ preventScroll: true });
}

export interface PanelEntry {
  icon: string;
  label: string;
  act?: string;
  href?: string;
}
export interface PanelSpec {
  id: string;
  title: string;
  panel?: 'storage';
  groups: Array<[group: string, title: string]>;
  foot?: () => SettingContent & { el: HTMLElement };
  entries?: readonly PanelEntry[];
}

export function createPanel(ctx: Ctx, spec: PanelSpec) {
  const groups = spec.groups.map(([g]) => g),
    titles = Object.fromEntries(spec.groups);
  const dialog = make('dialog', 'set-panel');
  dialog.id = spec.id;
  dialog.setAttribute('aria-labelledby', spec.id + 'Title');
  const header = dialogHeader({ id: spec.id + 'Title', onClose: () => dialog.close() }),
    body = make('div', 'set-body scroll-grid');
  dialog.append(header.head, body);
  const entryBtns: Array<[HTMLElement, string]> = [];
  if (spec.entries) {
    const box = make('div', 'set-entries btn-group');
    for (const e of spec.entries) {
      if (e.href && box.lastElementChild?.matches('button')) box.append(make('span', 'sep'));
      const b = make(e.href ? 'a' : 'button', 'icon-btn');
      if (e.href) Object.assign(b, { href: e.href, target: '_blank', rel: 'noopener noreferrer' });
      if (e.act) b.dataset.act = e.act;
      entryBtns.push([b, e.label]);
      b.append(icon(e.icon));
      box.append(b);
    }
    header.head.insertBefore(box, header.close);
  }
  document.body.append(dialog);
  backdropClose(dialog);

  const rows: SettingContent[] = [];
  let built = false,
    visible = false,
    release: Array<() => void> = [];
  function syncAll() {
    if (!visible) return;
    header.sync(t(spec.title));
    for (const [b, key] of entryBtns) setLabel(b, t(key));
    for (const row of rows) row.sync();
  }
  function row(s: SettingItem<Ctx>) {
    const el = make('div', 'set-row');
    el.dataset.id = s.id;
    if (s.type === 'custom') {
      el.classList.add('set-custom');
      rows.push(s.render(ctx, el));
      return el;
    }
    const text = make('div', 'set-text'),
      name = make('span', 'set-label'),
      more = s.more ? moreTip() : null;
    name.id = 'set-' + s.id;
    text.append(name);
    if (more) name.after(more);
    el.append(text);
    rows.push({
      sync() {
        name.textContent = t(s.label);
        if (more) setLabel(more, t(s.more!));
      },
    });
    if (s.type === 'toggle' || s.type === 'choice') {
      const set = safe(async (value: unknown) => {
        try {
          await s.set(value);
        } finally {
          syncAll();
        }
      });
      if (s.type === 'toggle') {
        el.classList.add('f-toggle');
        el.setAttribute('aria-labelledby', name.id);
        el.append(make('span', 'f-sw'));
        rows.push(bindSwitch(el, { get: () => !!s.get(), set }));
      } else {
        const options = s.options.map((o) => ({ value: o.value, label: () => o.text ?? t(o.label!) }));
        if (options.length <= 3) {
          const group = segments({ options, get: s.get, set });
          group.el.setAttribute('aria-labelledby', name.id);
          el.append(group.el);
          rows.push(group);
        } else {
          const sel = dropdown({
            cls: 'set-select',
            pick: (value) => set(options.find((o) => String(o.value) === value)!.value),
          });
          sel.button.setAttribute('aria-describedby', name.id);
          rows.push({
            sync: () =>
              sel.sync(
                options.map((o) => ({ value: String(o.value), label: o.label() })),
                String(s.get()),
              ),
            activate: () => sel.hide,
          });
          el.append(sel.el);
        }
      }
    } else {
      const action = settingAction(
        s.danger ? 'danger' : '',
        s.action ?? s.label,
        s.icon,
        s.run,
        s.type === 'navigate' ? 'navigate' : undefined,
      );
      action.el.setAttribute('aria-describedby', name.id);
      rows.push(action);
      el.append(action.el);
    }
    return el;
  }
  function build() {
    const mine = ctx.settings.filter((s) => s.panel === spec.panel);
    for (const g of new Set([...groups, ...mine.map((s) => s.group)])) {
      const items = mine.filter((s) => s.group === g);
      if (!items.length) continue;
      const sec = make('section', 'set-group');
      const list = make('div', 'set-list f-group');
      list.append(...items.map(row));
      body.append(sec);
      if (!titles[g]) {
        sec.append(list);
        continue;
      }
      const h = make('h3'),
        fold = make('button', 'set-fold'),
        title = make('span');
      fold.append(icon('chevron-down'), title);
      h.id = 'set-group-' + g;
      h.append(fold);
      sec.setAttribute('aria-labelledby', h.id);
      rows.push({
        sync: () => {
          title.textContent = t(titles[g]!);
        },
      });
      const set = (open: boolean) => {
        sec.classList.toggle('folded', !open);
        fold.setAttribute('aria-expanded', String(open));
        list.hidden = !open;
      };
      set(!!spec.panel || g === groups.find((x) => titles[x]));
      fold.onclick = () => set(list.hidden !== false);
      sec.append(h, list);
    }
    if (spec.foot) {
      const foot = spec.foot();
      rows.push(foot);
      body.append(foot.el);
    }
    built = true;
  }
  function show(on: boolean) {
    if (visible === on) return;
    visible = on;
    if (!on) {
      for (const off of release) off();
      release = [];
      return;
    }
    if (!built) build();
    syncAll();
    for (const row of rows) if (row.activate) release.push(row.activate());
  }
  visibility.set(dialog, show);
  dialog.addEventListener('beforetoggle', (e) => {
    if (e.target === dialog) show(e.newState === 'open');
  });
  let pending = false;
  function later() {
    if (pending || !visible) return;
    pending = true;
    queueMicrotask(() => {
      pending = false;
      syncAll();
    });
  }
  ctx.on('lang', later);
  ctx.on('pref', later);
  return { dialog, open: () => openSettingsPage(dialog) };
}

export function visitSwitch(ctx: Ctx, visits: Pick<SettingToggle, 'get' | 'set'>): void {
  ctx.settings.push({ id: 'visits', group: 'general', type: 'toggle', label: 'visits', more: 'visitsHint', ...visits });
}

export function install(ctx: Ctx): void {
  function foot() {
    const el = make('div', 'set-foot'),
      b = make('button'),
      label = make('span');
    el.dataset.id = 'resetPrefs';
    b.append(icon('history'), label);
    bindAction(b, async () => {
      if (await ctx.confirm(t('confirmResetPrefs'), { ok: t('resetPrefs') })) await resetPrefs();
    });
    el.append(b);
    const box = import('../stats/box.ts').then((m) => m.createBox(ctx));
    void box.then((x) => el.append(x.el));
    return {
      el,
      sync() {
        label.textContent = t('resetPrefs');
      },
      activate() {
        void box.then((x) => x.show());
        return () => void box.then((x) => x.hide());
      },
    };
  }
  const panel = createPanel(ctx, {
    id: 'settings',
    title: 'settings',
    groups: [
      ['install', ''],
      ['general', 'setGeneral'],
      ['reading', 'setReading'],
    ],
    foot,
    entries: [
      { icon: 'news', label: 'news', act: 'news' },
      { icon: 'help', label: 'help', act: 'help' },
      { icon: 'discord', label: 'discord', href: 'https://discord.gg/kfCtHuX8Bm' },
      { icon: 'x', label: 'xAccount', href: 'https://x.com/HiBako_X' },
      { icon: 'github', label: 'github', href: 'https://github.com/NOHNOLIFE/HiBako' },
      { icon: 'license', label: 'licenses', href: 'THIRD-PARTY-NOTICES.txt' },
    ],
  });
  ctx.actions.settings = panel.open;
}
