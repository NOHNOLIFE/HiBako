import type { Ctx } from '../types/ctx.ts';
import type { OverviewPage, SheetPage } from '../types/route.ts';
import { make } from './dom.ts';
import { ctlBar } from './ctlbar.ts';
import type { BarHandle } from '../types/bars.ts';
import { keyRow } from './keyrow.ts';
import type { KeyItem, KeyRow } from './keyrow.ts';
import { closedBar, edgeRefresh, scrollEnds } from './gesture.ts';
import { isTyping } from './keyfocus.ts';
import { t } from '../core/locale.ts';

export type SheetMoveAction = 'left' | 'right' | 'up' | 'down' | 'pageUp' | 'pageDown' | 'home' | 'end';
export interface SheetShellHooks {
  keydown?(e: KeyboardEvent): boolean;
  escape?(e: Event): boolean | void;
  beforeOpen?(): void;
  setup(): boolean;
  opening?(): void;
  show(): void;
  move(act: SheetMoveAction): void;
  choose(): void;
  closed?(): void;
  cleanup(): void;
}
export interface SheetShellOptions {
  id: string;
  page: OverviewPage;
  bodyClass: string;
  line: readonly HTMLElement[];
  extra: HTMLElement;
  keys: readonly KeyItem[];
  ctx: Pick<Ctx, 'host' | 'route' | 'topBar' | 'bottomBar'>;
  can(): boolean;
  signal?: AbortSignal;
  hooks: SheetShellHooks;
}
export interface SheetShell extends SheetPage {
  dialog: HTMLDialogElement;
  name: HTMLElement;
  pos: HTMLElement;
  scroller: HTMLDivElement;
  body: HTMLDivElement;
  readonly bar: BarHandle;
  readonly keys: KeyRow;
  reload(): void;
}

type SheetAction = SheetMoveAction | 'choose';
const ACTS: Record<string, SheetAction | undefined> = {
  arrowleft: 'left',
  a: 'left',
  arrowright: 'right',
  d: 'right',
  arrowup: 'up',
  w: 'up',
  arrowdown: 'down',
  s: 'down',
  pageup: 'pageUp',
  pagedown: 'pageDown',
  home: 'home',
  end: 'end',
  ' ': 'choose',
  enter: 'choose',
};
export const plainKey = (e: KeyboardEvent): boolean => !e.ctrlKey && !e.metaKey && !e.altKey;
const hit = (target: EventTarget | null, sel: string): HTMLElement | null =>
  target instanceof Element ? target.closest<HTMLElement>(sel) : null;

export function sheetShell({
  id,
  page,
  bodyClass,
  line,
  extra,
  keys,
  ctx,
  can,
  signal,
  hooks,
}: SheetShellOptions): SheetShell {
  const dialog = make('dialog', 'overview'),
    name = make('strong', 'mv-barname ov-title'),
    pos = make('small', 'mv-barmeta ov-pos');
  dialog.id = id;
  name.id = id + 'Title';
  dialog.setAttribute('aria-labelledby', name.id);
  const row = keyRow(keys, {
      ctx,
      page,
      signal,
      cls: 'sheet-keys',
      groups: [[]],
      collapse: keys.flatMap((k) => ('sep' in k ? [] : [k.id])).reverse(),
    }),
    shell = ctlBar({ keys: row });
  shell.bar.classList.add('ov-tools');
  shell.seek.classList.add('bar-line');
  shell.seek.append(...line);
  shell.bar.append(extra);
  shell.texts();
  row.observe();
  let bar!: BarHandle;
  const wear = (): void => {
    bar = ctx.bottomBar.add({ page, el: shell.bar, sync: row.layout, hide: row.hide, label: () => t('filters') });
  };
  wear();
  const scroller = make('div', 'ov-scroll'),
    body = make('div', bodyClass);
  scroller.tabIndex = -1;
  scroller.setAttribute('role', 'listbox');
  scroller.append(body);
  dialog.append(scroller);
  scrollEnds({ scroller, signal });
  document.body.append(dialog);
  let kept: number | null = null;
  const off = ctx.route.on(() => {
    if (!ctx.route.pages.includes(page)) kept = null;
  });
  signal?.addEventListener('abort', off);
  const s: SheetShell = {
    dialog,
    name,
    pos,
    scroller,
    body,
    get bar() {
      return bar;
    },
    keys: row,
    can,
    open() {
      hooks.beforeOpen?.();
      if (dialog.open || !hooks.setup()) return;
      hooks.opening?.();
      wear();
      ctx.topBar.head(page, [name, pos]);
      dialog.show();
      scroller.focus({ preventScroll: true });
      hooks.show();
      if (kept != null) scroller.scrollTop = kept;
      edgeRefresh();
    },
    close() {
      if (!dialog.open) return;
      kept = scroller.scrollTop;
      dialog.close();
      hooks.closed?.();
      hooks.cleanup();
    },
    live: () => dialog.open,
    reload() {
      hooks.cleanup();
      if (hooks.setup()) hooks.show();
      else ctx.route.back();
    },
  };
  const taken = (e: KeyboardEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };
  const down = (e: KeyboardEvent): void => {
    const target = e.target instanceof Element ? e.target : null;
    if (
      !dialog.open ||
      (e.defaultPrevented && !closedBar(e)) ||
      e.isComposing ||
      document.querySelector('dialog:modal')
    )
      return;
    if (hooks.keydown?.(e) || isTyping(target)) return;
    if (e.key === 'Escape') {
      if (document.querySelector('.hover-pop:popover-open, [popover=auto]:popover-open')) return;
      taken(e);
      if (!hooks.escape?.(e) && !closedBar(e)) ctx.route.back();
      return;
    }
    if (!plainKey(e) || target?.closest('[popover]')) return;
    const act = ACTS[e.key.toLowerCase()];
    if (!act || (hit(e.target, 'button') && act === 'choose')) return;
    taken(e);
    if (act === 'choose') {
      if (!e.repeat) hooks.choose();
    } else hooks.move(act);
  };
  addEventListener('keydown', down, { signal });
  let downBlank = false;
  const blank = (e: MouseEvent): boolean => {
    const el = e.target;
    if (!(el instanceof Element) || !scroller.contains(el) || el.closest('[data-k], .il-head, .ov-none, button, input'))
      return false;
    const box = scroller.getBoundingClientRect();
    return e.clientX < box.left + scroller.clientLeft + scroller.clientWidth;
  };
  scroller.addEventListener('pointerdown', (e) => {
    downBlank = e.button === 0 && blank(e);
  });
  scroller.addEventListener('click', (e) => {
    if (downBlank && e.button === 0 && blank(e)) ctx.route.back();
    downBlank = false;
  });
  return s;
}
