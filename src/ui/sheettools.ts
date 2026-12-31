import { getLook, lookButton } from './viewmode.ts';
import { bulkButton } from './bulkmenu.ts';
import { pickCheck, say, setLabel } from './dom.ts';
import { sheetShell, plainKey } from './sheet.ts';
import type { SheetMoveAction } from './sheet.ts';
import { extend } from '../core/lang.ts';
import { kindIcon } from '../core/model.ts';
import type { PageKind } from '../types/model.ts';
import type { ListView, LookKey, TileMode } from '../types/prefs.ts';
import type { OverviewSheet, PaneTools } from '../types/panes.ts';
import type { OverviewPage } from '../types/route.ts';
import type { Ctx } from '../types/ctx.ts';

extend({
  ovCount: ['{n} items', '{n} 项', '{n} 件', '{n}개'],
  ovKinds: ['Type', '类型', '種類', '유형'],
  ovNoFilter: [
    'Everything here is of one type, so there is nothing to filter',
    '这里只有一种内容，没有可筛选的条件',
    'ここには 1 種類しかないため、絞り込めません',
    '한 종류만 있어 필터할 것이 없습니다',
  ],
  ovNoBulk: [
    'This list has no batch actions',
    '这个列表没有批量操作',
    'このリストに一括操作はありません',
    '이 목록에는 일괄 작업이 없습니다',
  ],
});

export interface SheetHooks {
  find(): string | undefined;
  look(): LookKey;
  views?(): readonly ListView[] | undefined;
  scope: HTMLElement;
  can(): boolean;
  empty?(): string;
  escape?(e: Event): boolean | void;
  setup(): boolean;
  show(): void;
  filter(): void;
  move(act: SheetMoveAction): void;
  relayout?(): void;
  choose(): void;
  cleanup(): void;
}
export interface SheetKit {
  sheet(id: string, page: OverviewPage, bodyClass: string, hooks: SheetHooks): OverviewSheet;
}

const KINDS: Array<[PageKind, string]> = (['image', 'video', 'audio', 'doc'] as const).map((k) => [k, kindIcon(k)]),
  KIND_LABEL: Record<PageKind, string> = { image: 'kindImage', video: 'kindVideo', audio: 'kindAudio', doc: 'kindDoc' };
export function install(ctx: Ctx): SheetKit {
  const { t, make } = ctx;
  function sheet(id: string, page: OverviewPage, bodyClass: string, hooks: SheetHooks): OverviewSheet {
    const mode = (): TileMode => getLook(ctx, hooks.look(), hooks.views?.()).view as TileMode,
      view = lookButton(ctx, hooks.look, { cls: 'ov-layout', views: hooks.views }),
      lay = view.button;
    ctx.on('look', (key) => {
      if (key !== hooks.look()) return;
      shell.dialog.dataset.view = mode();
      if (shell.dialog.open) hooks.relayout?.();
    });
    const bulk = bulkButton('ov-bulk', 'ov-bulk-pop');
    const find = make('label', 'ov-find search'),
      q = make('input'),
      none = make('div', 'ov-none'),
      noneText = make('span'),
      clear = make('button', 'link-btn'),
      note = make('span', 'ov-note');
    note.hidden = true;
    const count = make('span', 'bar-count'),
      switcher = make('div', 'bar-switch'),
      extra = make('div', 'bar-extra surf'),
      panel = make('div', 'filter-panel'),
      typeRow = make('div', 'fp-cell'),
      typeName = make('span', 'fp-label');
    let tools: PaneTools | undefined,
      sorted: HTMLElement | null = null;
    panel.id = id + 'Filter';
    panel.hidden = true;
    panel.append(typeRow);
    extra.append(panel);
    const kinds = new Set<PageKind>(),
      filterBtn = ctx.iconButton('filter', '', () => openFilter(!!panel.hidden), 'ov-filter filter-key'),
      badge = make('span', 'nbadge'),
      kindBox = make('div', 'ov-kinds fp-flags');
    filterBtn.append(badge);
    filterBtn.setAttribute('aria-controls', panel.id);
    typeRow.append(typeName, kindBox);
    function openFilter(on: boolean): void {
      if (filterBtn.getAttribute('aria-disabled') === 'true') return say(filterBtn.dataset.tip ?? '');
      panel.hidden = !on;
      filterBtn.setAttribute('aria-expanded', String(on));
    }
    kindBox.setAttribute('role', 'group');
    const sorts: HTMLElement[] = [];
    const refocus = () => shell.scroller.focus({ preventScroll: true });
    const kindBtns = KINDS.map(([k, name]) => {
      const b = ctx.iconButton(
        name,
        '',
        (e) => {
          if (kinds.has(k)) kinds.delete(k);
          else kinds.add(k);
          syncKinds();
          hooks.filter();
          if (e?.detail) refocus();
        },
        'ov-kind toggle',
      );
      b.dataset.kind = k;
      return pickCheck(b);
    });
    kindBox.append(...kindBtns);
    function syncKinds(): void {
      for (const b of kindBtns) {
        const k = b.dataset.kind as PageKind,
          label = t(KIND_LABEL[k]);
        b.setAttribute('aria-pressed', String(kinds.has(k)));
        setLabel(b, label);
      }
      typeName.textContent = t('ovKinds');
      syncFilter();
    }
    function syncFilter(): void {
      setLabel(filterBtn, t('filters'));
      if (filterBtn.getAttribute('aria-disabled') === 'true') filterBtn.dataset.tip = t('ovNoFilter');
      filterBtn.classList.toggle('on', tools ? tools.filter.on() : kinds.size > 0);
      badge.textContent = kinds.size ? String(kinds.size) : '';
    }
    syncKinds();
    q.type = 'search';
    q.autocomplete = 'off';
    q.spellcheck = false;
    find.append(ctx.icon('search'), q);
    none.hidden = true;
    none.append(noneText, clear);
    clear.onclick = () => {
      q.value = '';
      kinds.clear();
      syncKinds();
      hooks.filter();
      refocus();
    };
    q.addEventListener('input', () => hooks.filter());
    const reset = () => {
      q.value = '';
      kinds.clear();
      syncKinds();
    };
    const shell = sheetShell({
      id,
      bodyClass,
      page,
      can: hooks.can,
      line: [hooks.scope, switcher, find, note, count, filterBtn],
      extra,
      keys: [
        { id: 'bulk', el: bulk.btn, pop: bulk.pop, mid: true },
        { id: 'view', el: lay, mid: true },
      ],
      ctx,
      hooks: {
        keydown(e) {
          if (e.target === q) {
            if (e.key === 'Escape' || e.key === 'Enter' || e.key === 'ArrowDown') {
              e.preventDefault();
              if (e.key === 'Escape' && q.value) {
                q.value = '';
                hooks.filter();
              }
              refocus();
            }
            return true;
          }
          if (!(
            ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f') ||
            (plainKey(e) && e.key === '/')
          ))
            return false;
          e.preventDefault();
          if (!hooks.find()) return true;
          shell.bar.show(true);
          q.focus();
          q.select();
          return true;
        },
        escape: (e) => hooks.escape?.(e),
        beforeOpen() {
          reset();
          shell.dialog.dataset.view = mode();
        },
        setup: () => hooks.setup(),
        opening() {
          view.sync();
          const hint = hooks.find();
          find.classList.toggle('off', !hint);
          q.placeholder = hint ? t(hint) : '';
          q.setAttribute('aria-label', q.placeholder);
          syncKinds();
        },
        show: () => hooks.show(),
        move: (act) => hooks.move(act),
        choose: () => hooks.choose(),
        closed() {
          reset();
          none.hidden = true;
          panel.hidden = true;
          filterBtn.setAttribute('aria-expanded', 'false');
        },
        cleanup: () => hooks.cleanup(),
      },
    });
    const { dialog, scroller, body } = shell;
    scroller.append(none);
    const s: OverviewSheet = {
      dialog,
      name: shell.name,
      pos: shell.pos,
      note,
      bulk,
      scroller,
      body,
      lay,
      wear(src) {
        const off = !src.tools && !src.typed;
        if (tools !== src.tools) {
          tools = src.tools;
          switcher.replaceChildren(...(tools ? [tools.el] : []));
          typeRow.replaceChildren(typeName, tools ? tools.filter.el : kindBox);
        }
        switcher.hidden = !tools;
        if (off) panel.hidden = true;
        filterBtn.setAttribute('aria-disabled', String(off));
        filterBtn.setAttribute('aria-expanded', String(!panel.hidden));
        if (sorted) sorted.hidden = true;
        if ((sorted = src.sort?.btn ?? null)) {
          sorted.hidden = false;
          const key = page + (sorts.indexOf(sorted) + 1 || sorts.push(sorted));
          if (!shell.keys.get(key))
            shell.keys.add({ id: key, el: sorted, pop: src.sort!.pop, mid: true }, 'bulk', true);
        }
        bulk.btn.setAttribute('aria-disabled', String(!src.edit));
        if (!src.edit) {
          bulk.btn.disabled = false;
          bulk.badge.textContent = '';
          setLabel(bulk.btn, t('ovNoBulk'));
        }
        syncFilter();
      },
      count(n) {
        count.textContent = String(n);
        count.dataset.unit = ctx.fmt('ovCount', { n: '' }).trim();
      },
      mode,
      query: () => q.value,
      kinds: () => kinds,
      filtered: () => !!q.value.trim() || kinds.size > 0,
      none(on: boolean) {
        none.hidden = !on;
        clear.hidden = !s.filtered();
        noneText.textContent = (!s.filtered() && hooks.empty?.()) || t('ovNoMatch');
        clear.textContent = t(kinds.size ? 'clearFilters' : 'ovClear');
      },
      can: shell.can,
      open: shell.open,
      live: shell.live,
      reload: shell.reload,
      close: shell.close,
    };
    return s;
  }
  return { sheet };
}
