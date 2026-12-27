import { fade, make, showing } from './dom.ts';
import { atEdge, edgeReveal, leaveWatch } from './edge.ts';
import { LEAVE } from './topbar.ts';
import { edgeBar, still, summon } from './gesture.ts';
import type { BarHandle, BarPage, BottomBar, Reveal } from '../types/bars.ts';
import { openPopovers } from './noticelayer.ts';
import { EDGE_PREFS, edgeDocked, edgesChanged, pinClass, registerEdge } from './edgepins.ts';
import { inUse } from './inuse.ts';
import { t } from '../core/locale.ts';
import type { Ctx } from '../types/ctx.ts';
import type { PageId } from '../types/route.ts';

const AREA_MIN = 380;

export function bottomBar(ctx: Pick<Ctx, 'get' | 'put'>): BottomBar {
  const root = document.documentElement,
    bar = make('div', 'bar-panel edge-bar'),
    pages = new Map<PageId, BarPage>();
  let at: PageId | null = null,
    now: BarPage | undefined,
    docked = false,
    open = false,
    auto = false,
    sticky = false;
  bar.id = 'bottombar';
  bar.hidden = true;
  document.body.append(bar);

  const pinned = (page: PageId): boolean => ctx.get(EDGE_PREFS[page].bottom) === true,
    fits = (p: BarPage): boolean => edgeDocked(ctx, p.page, 'bottom') && (p.canDock?.() ?? true),
    wanted = (): boolean => !!now && fits(now),
    ready = (): boolean => !!now && !document.querySelector('dialog:modal') && (now.can?.() ?? true),
    hover = (): boolean => !ctx.get('gestureBottom'),
    hold = (): boolean => !!openPopovers(document).length;
  const leaving = leaveWatch({
    leave: LEAVE,
    inside(e) {
      if (!(e.target instanceof Element)) return false;
      if (e.target.closest('#bottombar, .mv-subs-pop')) return true;
      if (!atEdge('bottom', e) || e.target.closest('.mv-side-r, .sm-dock')) return false;
      const box = bar.getBoundingClientRect();
      return e.clientX >= box.left && e.clientX <= box.right;
    },
    idle: () => !hold() && !inUse(bar) && !bar.querySelector('input:focus'),
    close: () => show(false),
  });
  function state(on: boolean): void {
    if (!now) return;
    now.el.hidden = !on;
    if (on) now.sync?.();
    else now.hide?.();
    if (on === open) return;
    open = on;
    now.changed?.(on);
  }
  function show(on: boolean, how?: Reveal): void {
    sticky = false;
    leaving.stay();
    if (on ? !now : docked) return;
    if (on && !docked && how !== 'auto' && !summon(false)) return;
    auto = on && !docked && how === 'hover';
    sticky = on && !docked && !!how && how !== 'hover';
    fade(bar, on);
    root.classList.toggle('bottom-open', on && !docked);
    state(on);
  }
  const mark = (): void => pages.forEach((p, page) => pinClass('bottom', page, fits(p)));
  function settle(keep = false): void {
    const want = wanted();
    docked = false;
    if (!want && !(keep && ready())) show(false);
    docked = want;
    bar.classList.toggle('docked', want);
    root.classList.toggle('bottom-pinned', want);
    mark();
    if (want || keep) show(want || (showing(bar) && ready()), 'tap');
  }
  const redock = (): void => {
    if (docked !== wanted()) settle();
  };
  const refit = (): void => (mark(), redock());
  addEventListener('resize', refit);
  document.addEventListener('fullscreenchange', refit);
  function fit(): void {
    const area = now?.area?.getBoundingClientRect(),
      box = area && area.width >= AREA_MIN ? area : undefined;
    bar.style.setProperty('--dockL', (box?.left ?? 0) + 'px');
    bar.style.setProperty('--dock', (box ? innerWidth - box.right : 0) + 'px');
  }
  const sizes = new ResizeObserver(fit);
  function wear(next: BarPage | undefined): void {
    if (next === now) return;
    state(false);
    now?.el.classList.remove('on');
    sizes.disconnect();
    now = next;
    next?.el.classList.add('on');
    if (next?.area) sizes.observe(next.area);
    else fit();
  }
  function turn(page: PageId, keep: boolean): void {
    at = page;
    still(
      bar,
      () => (wear(pages.get(page)), settle(keep && showing(bar))),
      showing(bar) || edgeDocked(ctx, page, 'bottom'),
    );
  }

  bar.addEventListener('click', (e) => {
    const target = e.target instanceof Element ? e.target : null;
    if (target?.closest('.dial-pop, .mv-bar, input')) return;
    if (e.detail === 0 && target?.closest('.hover-pop, .keys-more')) return;
    now?.focus?.();
  });
  edgeBar({
    side: 'bottom',
    el: bar,
    shown: () => showing(bar),
    pinned: () => docked,
    can: ready,
    hover,
    hold,
    show,
    label: () => now?.label?.() ?? t('controlBar'),
  });
  edgeReveal({
    side: 'bottom',
    allow: () => !showing(bar) && ready() && hover(),
    open: () => show(true, 'hover'),
  });
  document.addEventListener('pointermove', (e) => {
    if (!showing(bar) || e.pointerType !== 'mouse' || docked || sticky) return;
    if (e.target instanceof Node && bar.contains(e.target)) auto = true;
    if (auto) leaving.watch(e);
  });

  return {
    el: bar,
    show,
    turn,
    add(p, signal) {
      const { page } = p,
        here = (): boolean => now === p;
      p.el.classList.add('bar-body');
      p.el.hidden = true;
      bar.append(p.el);
      pages.set(page, p);
      const handle: BarHandle = {
        show: (on) => here() && show(on),
        showing: () => here() && showing(bar),
        dock() {
          if (here()) redock();
        },
        docked: () => here() && docked,
        pin(on) {
          if (pinned(page) === on) return;
          if (p.pin) return p.pin(on);
          ctx.put(EDGE_PREFS[page].bottom, on);
          handle.dock();
          p.pinChanged?.();
          edgesChanged();
        },
        pinned: () => pinned(page),
      };
      registerEdge(page, 'bottom', handle, signal);
      signal?.addEventListener('abort', () => {
        if (pages.get(page) === p) pages.delete(page);
        if (here()) wear(undefined);
        p.el.remove();
      });
      if (at === page) turn(page, showing(bar));
      return handle;
    },
  };
}
