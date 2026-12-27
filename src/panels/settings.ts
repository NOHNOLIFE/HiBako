import { extend } from '../core/lang.ts';
import { resetPrefs } from '../core/prefs.ts';
import { dialogHeader, backdropClose } from '../ui/dialog.ts';
import type { Ctx } from '../types/ctx.ts';
import type { SettingContent, SettingItem } from '../types/runtime.ts';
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
      set(!!spec.panel || g === groups[0]);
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
      ['general', 'setGeneral'],
      ['reading', 'setReading'],
    ],
    foot,
    entries: [
      { icon: 'keyboard', label: 'help', act: 'help' },
      { icon: 'news', label: 'news', act: 'news' },
      { icon: 'github', label: 'github', href: 'https://github.com/NOHNOLIFE/HiBako' },
      { icon: 'license', label: 'licenses', href: 'THIRD-PARTY-NOTICES.txt' },
    ],
  });
  ctx.actions.settings = panel.open;
  ctx.actions.help = () => openSettingsPage($('help'));
}
