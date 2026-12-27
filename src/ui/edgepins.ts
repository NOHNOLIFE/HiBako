import { make, icon, iconButton, setIcon, setLabel, say } from './dom.ts';
import type { Row } from './form.ts';
import { hoverPop } from './hoverpop.ts';
import { BAR_H, edgeHolds, SIDE_GAP, sideRoom, TOPBAR_H } from '../core/edgefit.ts';
import { SIDE_MIN } from '../core/tilegrid.ts';
import { extend } from '../core/lang.ts';
import { t } from '../core/locale.ts';
import type { Ctx } from '../types/ctx.ts';
import type { PageId } from '../types/route.ts';
import type { PrefKey, WindowSize } from '../types/prefs.ts';

extend({
  epEdges: ['Edge bars', '边栏', 'サイドバー', '가장자리 바'],
  epTop: ['Top bar', '顶栏', '上バー', '위쪽 바'],
  epBottom: ['Bottom bar', '底栏', '下バー', '아래쪽 바'],
  epLeft: ['Left bar', '左栏', '左バー', '왼쪽 바'],
  epRight: ['Right bar', '右栏', '右バー', '오른쪽 바'],
  epPin: ['Pin edge bars', '固定边栏', 'サイドバーを固定', '가장자리 바 고정'],
  epPinAll: ['Pin all bars', '固定全部边栏', 'すべてのバーを固定', '모든 바 고정'],
  epHideAll: ['Unpin all bars', '取消全部固定', 'すべての固定を解除', '모든 고정 해제'],
  epLater: [
    'Takes effect in a larger window',
    '窗口放大后生效',
    'ウィンドウを広げると有効になります',
    '창을 키우면 적용됩니다',
  ],
  epNoTop: [
    'This page has no top bar',
    '本页没有顶栏',
    'このページに上バーはありません',
    '이 페이지에는 위쪽 바가 없습니다',
  ],
  epNoBottom: [
    'This page has no bottom bar',
    '本页没有底栏',
    'このページに下バーはありません',
    '이 페이지에는 아래쪽 바가 없습니다',
  ],
  epNoLeft: [
    'This page has no left bar',
    '本页没有左栏',
    'このページに左バーはありません',
    '이 페이지에는 왼쪽 바가 없습니다',
  ],
  epNoRight: [
    'This page has no right bar',
    '本页没有右栏',
    'このページに右バーはありません',
    '이 페이지에는 오른쪽 바가 없습니다',
  ],
});

export type Edge = 'top' | 'bottom' | 'left' | 'right';
export const EDGES: readonly Edge[] = ['top', 'bottom', 'left', 'right'];

export const EDGE_PREFS = {
  library: { top: 'topPinLibrary', bottom: 'barPinLibrary' },
  reader: { top: 'topPinReader', bottom: 'cbPin', left: 'shelfmarks', right: 'preview' },
  player: { top: 'topPinPlayer', bottom: 'deckBarPin', left: 'deckMarksPin', right: 'deckListPin' },
  text: { top: 'topPinText', bottom: 'docBarPin', left: 'docMarksPin', right: 'docListPin' },
  marks: { top: 'topPinOverview', bottom: 'barPinOverview' },
  thumbs: { top: 'topPinOverview', bottom: 'barPinOverview' },
} as const satisfies Record<PageId, Partial<Record<Edge, PrefKey>>>;

const COARSE = matchMedia('(pointer: coarse)');
export const sideMin = (): number => (COARSE.matches ? 280 : SIDE_MIN);
const thickness = (edge: Edge): number => (edge === 'top' ? TOPBAR_H : edge === 'bottom' ? BAR_H : sideRoom(sideMin()));
function edgeRoom(edge: Edge, pinned: (edge: Edge) => boolean): boolean {
  const after = edge === 'left' ? 'right' : edge === 'top' ? 'bottom' : null;
  return edgeHolds(
    edge === 'left' || edge === 'right' ? innerWidth : innerHeight,
    thickness(edge),
    after && pinned(after) ? thickness(after) : 0,
  );
}
const wanted =
  (ctx: Pick<Ctx, 'get'>, page: PageId) =>
  (edge: Edge): boolean => {
    const key = (EDGE_PREFS[page] as Partial<Record<Edge, PrefKey>>)[edge];
    return !!key && ctx.get(key) === true;
  };
export function pinnedSpace(ctx: Pick<Ctx, 'get'>, page: PageId): WindowSize {
  const on = wanted(ctx, page),
    side = (edge: Edge, key: 'width' | 'shelfmarksWidth'): number =>
      on(edge) ? Math.max(sideMin(), ctx.get(key)) + 2 * SIDE_GAP : 0;
  return {
    width: side('left', 'shelfmarksWidth') + side('right', 'width'),
    height: (on('top') ? TOPBAR_H : 0) + (on('bottom') ? BAR_H : 0),
  };
}
export function edgeDocked(ctx: Pick<Ctx, 'get'>, page: PageId, edge: Edge): boolean {
  if (page === 'player' && (edge === 'top' || edge === 'bottom') && document.fullscreenElement) return false;
  const on = wanted(ctx, page);
  return on(edge) && edgeRoom(edge, on);
}

export const pinClass = (edge: 'top' | 'bottom', page: PageId, on: boolean): boolean =>
  document.documentElement.classList.toggle(
    `pin-${edge}-${page === 'marks' || page === 'thumbs' ? 'overview' : page}`,
    on,
  );

export interface EdgePin {
  pinned(): boolean;
  pin(on: boolean): void;
  why?(): string | null | undefined;
}
const reg: Record<PageId, Partial<Record<Edge, EdgePin>>> = {
  library: {},
  reader: {},
  player: {},
  text: {},
  marks: {},
  thumbs: {},
};
const listeners = new Set<() => void>();

export function registerEdge(page: PageId, edge: Edge, pin: EdgePin, signal?: AbortSignal): void {
  reg[page][edge] = pin;
  signal?.addEventListener('abort', () => {
    if (reg[page][edge] === pin) delete reg[page][edge];
    edgesChanged();
  });
  edgesChanged();
}
export function edgesChanged(): void {
  for (const fn of [...listeners]) fn();
}
export const edgePinned = (page: PageId, edge: Edge): boolean => !!reg[page][edge]?.pinned();
export const setEdge = (page: PageId, edge: Edge, on: boolean): void => reg[page][edge]?.pin(on);

const NAME: Record<Edge, string> = { top: 'epTop', bottom: 'epBottom', left: 'epLeft', right: 'epRight' };
const ABSENT: Record<Edge, string> = { top: 'epNoTop', bottom: 'epNoBottom', left: 'epNoLeft', right: 'epNoRight' };
function whyNot(page: PageId, edge: Edge): string | null {
  const pin = reg[page][edge];
  return pin ? pin.why?.() || null : t(ABSENT[edge]);
}
const BAR_ICON: Record<Edge, string> = { top: 'edge-t', bottom: 'edge-b', left: 'edge-l', right: 'edge-r' };
function edgeIcon(): HTMLSpanElement {
  const el = make('span', 'edge-ico');
  el.append(icon('edges'));
  for (const edge of EDGES) {
    const bar = icon(BAR_ICON[edge]);
    bar.classList.add('edge-bar');
    bar.dataset.edge = edge;
    el.append(bar);
  }
  return el;
}

interface EdgeGroupHost {
  on(edge: Edge): boolean;
  set(edge: Edge, on: boolean): void;
  why(edge: Edge): string | null;
  later(edge: Edge): boolean;
}
function edgeGroup({ on, set, why, later }: EdgeGroupHost): Row {
  const el = make('div', 'edge-group');
  el.setAttribute('role', 'group');
  const usable = (): Edge[] => EDGES.filter((e) => !why(e)),
    allOn = (): boolean => usable().every(on);
  const items = EDGES.map((edge) => {
    const b = iconButton(
      'chevron-down',
      '',
      () => {
        const reason = why(edge);
        if (reason) return say(reason);
        set(edge, !on(edge));
        sync();
      },
      'edge-btn',
    );
    b.dataset.edge = edge;
    return { b, edge };
  });
  const middle = iconButton(
    'edge-in',
    '',
    () => {
      const to = !allOn();
      for (const e of usable()) if (on(e) !== to) set(e, to);
      sync();
    },
    'edge-btn',
  );
  middle.dataset.edge = 'all';
  el.append(...items.map((x) => x.b), middle);
  function sync(): void {
    for (const { b, edge } of items) {
      const reason = why(edge);
      setLabel(b, t(NAME[edge]) + (later(edge) ? '\n' + t('epLater') : ''));
      b.setAttribute('aria-pressed', String(!reason && on(edge)));
      b.setAttribute('aria-disabled', String(!!reason));
      if (reason) b.dataset.tip = reason;
    }
    const full = allOn();
    setIcon(middle, full ? 'edge-out' : 'edge-in');
    setLabel(middle, t(full ? 'epHideAll' : 'epPinAll'));
  }
  return { el, sync };
}

export interface EdgeKey {
  readonly button: HTMLButtonElement;
  readonly pop: HTMLElement;
  sync(): void;
  hide(): void;
}
export function edgeKey(page: PageId, { signal }: { signal?: AbortSignal } = {}): EdgeKey {
  const button = make('button', 'cb-btn edge-key'),
    pop = make('div', 'edge-pop'),
    group = edgeGroup({
      on: (edge) => edgePinned(page, edge),
      later: (edge) => !edgeRoom(edge, (e) => edgePinned(page, e)),
      set(edge, on) {
        setEdge(page, edge, on);
        edgesChanged();
      },
      why: (edge) => whyNot(page, edge),
    });
  button.type = 'button';
  button.dataset.id = 'edges';
  button.setAttribute('aria-haspopup', 'true');
  button.setAttribute('aria-expanded', 'false');
  button.append(edgeIcon());
  pop.append(group.el);
  const handle = hoverPop(
    button,
    pop,
    () => group.sync(),
    () => t('epPin'),
  );
  pop.addEventListener('toggle', (e) =>
    button.setAttribute('aria-expanded', String((e as ToggleEvent).newState === 'open')),
  );
  button.addEventListener('click', (e) => {
    if (!handle.open()) return handle.show();
    if ((e as PointerEvent).pointerType !== 'mouse') handle.hide();
  });
  function sync(): void {
    const lit = EDGES.filter((e) => edgePinned(page, e));
    for (const bar of button.querySelectorAll<SVGElement>('.edge-bar'))
      bar.classList.toggle('lit', lit.includes(bar.dataset.edge as Edge));
    button.dataset.lit = lit.map((e) => e[0]).join('');
    setLabel(button, t('epEdges') + (lit.length ? ' · ' + lit.map((e) => t(NAME[e])).join(' ') : ''));
    group.sync();
  }
  listeners.add(sync);
  signal?.addEventListener('abort', () => listeners.delete(sync));
  sync();
  return { button, pop, sync, hide: handle.hide };
}
