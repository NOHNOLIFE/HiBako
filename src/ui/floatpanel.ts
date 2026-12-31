import type { Ctx } from '../types/ctx.ts';
import type { ListSource } from '../types/panes.ts';
import { t } from '../core/locale.ts';
import { CARD } from '../core/tilegrid.ts';
import { showCue } from './cue.ts';
import type { CueHandle, CueWhere, Tone } from './cue.ts';
import { icon, make, safe, say, setLabel } from './dom.ts';
import { popFrom } from './hoverpop.ts';
import { itemList } from './itemlist.ts';
import { wireItems } from './listpane.ts';
import type { ThumbedEl } from './listpane.ts';
import { renaming } from './rename.ts';

export interface PanelKey {
  id: string;
  icon: string;
  label(): string;
  hint?(): string;
  run(): unknown;
  main?: boolean;
  tone?: Tone;
  spot?(): CueWhere;
  hidden?(): boolean;
  why?(): string | null;
  pressed?(): boolean;
  wire?(el: HTMLButtonElement, close: () => void, hot: (on: boolean) => void): void;
  sync?(el: HTMLButtonElement): void;
}
export interface MarkPanelOptions {
  ctx: Ctx;
  content: HTMLElement;
  cls?: string;
  keys: readonly PanelKey[];
  source: ListSource;
  closed?(): void;
  signal?: AbortSignal;
}
export interface MarkPanel {
  el: HTMLElement;
  open(x?: number | null, y?: number | null, where?: CueWhere | null): void;
  close(): void;
  readonly isOpen: boolean;
}

export function markPanel(o: MarkPanelOptions): MarkPanel {
  const { ctx, keys, source, content, signal } = o,
    panel = make('div', ('bm-panel surf ' + (o.cls ?? '')).trim()),
    top = make('div', 'bm-top'),
    head = make('div', 'bm-head'),
    body = make('div', 'bm-grid'),
    none = make('p', 'bm-empty');
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.append(top, head, body);
  panel.addEventListener('contextmenu', (e) => e.preventDefault());
  const list = itemList({
    ...source,
    edit: undefined,
    scroller: body,
    look: () => ({ view: source.card ? 'mix' : 'fit' }),
    ...(!source.card && { grid: { cols: 3, gap: CARD.compact.gap }, shape: () => ctx.marks.shape() }),
  });
  body.append(none);
  let cue: CueHandle | null = null,
    spot: CueWhere | null = null;

  function hide(): boolean {
    if (panel.hidden) return false;
    panel.hidden = true;
    list.clear();
    cue?.hide();
    return true;
  }
  const close = (): void => {
    if (hide()) o.closed?.();
  };
  const els = keys.map((k) => {
    const b = make('button', k.main ? 'bm-add tone-' + (k.tone ?? 'mark') : 'icon-btn bm-side');
    b.dataset.id = k.id;
    b.append(icon(k.icon));
    b.addEventListener('click', () => {
      const why = k.why?.();
      if (why) return say(why);
      hide();
      void safe(() => {
        try {
          return k.run();
        } finally {
          o.closed?.();
        }
      })();
    });
    const hot = (on: boolean): void => {
      if (spot) cue?.set(on ? k.tone! : 'mark', (on && k.spot?.()) || spot);
    };
    if (k.tone) {
      b.addEventListener('pointerenter', () => hot(true));
      b.addEventListener('pointerleave', () => b.dataset.popped == null && hot(false));
    }
    k.wire?.(b, close, (on) => hot(on || b.matches(':hover')));
    return b;
  });
  top.append(...els);
  function render(): void {
    keys.forEach((k, i) => {
      const b = els[i],
        why = k.why?.(),
        hint = k.hint?.();
      b.hidden = !!k.hidden?.();
      setLabel(b, k.label());
      if (why || hint) b.dataset.tip = k.label() + (why ? ' · ' + why : ` (${hint})`);
      b.setAttribute('aria-disabled', String(!!why));
      if (k.pressed) b.setAttribute('aria-pressed', String(k.pressed()));
      k.sync?.(b);
    });
    panel.setAttribute('aria-label', t('bookmarks'));
    list.update();
    head.replaceChildren(make('span', '', t('bookmarks')), make('span', 'count', list.total ? String(list.total) : ''));
    none.hidden = !!list.total;
    none.textContent = list.total ? '' : source.empty().text;
    list.setCur(list.find(source.here?.()));
  }
  const offs = [
    wireItems(
      ctx,
      body,
      () => ({ list, src: source }),
      (item, g) => {
        hide();
        source.open(item, g);
        o.closed?.();
      },
    ),
    ctx.lists.on((side, why) => {
      if (side !== 'left' || panel.hidden) return;
      if (why === 'data') render();
      else if (typeof why === 'object') list.refresh((x: ThumbedEl) => !!x._tk && why.keys.has(x._tk));
      else list.setCur(list.find(source.here?.()), true);
    }),
  ];
  document.body.append(panel);
  signal?.addEventListener('abort', () => {
    for (const off of offs) off();
    list.destroy();
    panel.remove();
  });
  dismissable({ panel, close, content, signal });
  return {
    el: panel,
    open(x = null, y = null, where = null) {
      panel.hidden = false;
      spot = where;
      cue = where && showCue(where);
      render();
      placePanel(panel, x, y, els[0], content);
      list.relayout();
      list.rest();
      list.reveal(list.cur, 'seen');
    },
    close,
    get isOpen() {
      return !panel.hidden;
    },
  };
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
function placePanel(
  panel: HTMLElement,
  x: number | null,
  y: number | null,
  anchor: HTMLElement,
  area: HTMLElement,
): void {
  const { style } = panel;
  panel.classList.remove('up');
  style.top = style.bottom = style.maxHeight = '';
  const w = panel.offsetWidth,
    h = panel.offsetHeight;
  let left: number;
  if (x == null || y == null) {
    const m = area.getBoundingClientRect();
    left = m.left + (m.width - w) / 2;
    style.top = clamp(m.top + Math.max(0, (m.height - h) / 2.6), 8, innerHeight - h - 8) + 'px';
  } else {
    left = x - panel.clientLeft - anchor.offsetLeft - anchor.offsetWidth / 2;
    const edge = panel.clientTop + anchor.offsetTop + anchor.offsetHeight / 2,
      up = y - edge + h > innerHeight - 8 && y > innerHeight / 2,
      at = Math.max(8, (up ? innerHeight - y : y) - edge);
    panel.classList.toggle('up', up);
    style.top = up ? 'auto' : at + 'px';
    style.bottom = up ? at + 'px' : 'auto';
    style.maxHeight = innerHeight - 8 - at + 'px';
  }
  style.left = clamp(left, 8, innerWidth - w - 8) + 'px';
}

interface DismissOptions {
  panel: HTMLElement;
  close(): void;
  content: HTMLElement;
  signal?: AbortSignal;
}
function dismissable({ panel, close, content, signal }: DismissOptions): void {
  const asking = (): boolean => !!document.querySelector('#confirmBox[open]');
  document.addEventListener(
    'pointerdown',
    (e) => {
      const target = e.target as Node | null;
      if (panel.hidden || panel.contains(target) || popFrom(panel)?.contains(target) || asking()) return;
      close();
      if (content.contains(target)) e.stopPropagation();
    },
    { capture: true, signal },
  );
  window.addEventListener(
    'keydown',
    (e) => {
      if (panel.hidden || e.key !== 'Escape' || renaming(panel) || popFrom(panel) || asking()) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      close();
    },
    { capture: true, signal },
  );
}
