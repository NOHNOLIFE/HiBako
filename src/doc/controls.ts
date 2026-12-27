import type { Ctx } from '../types/ctx.ts';
import type { DocBookmark } from '../types/model.ts';
import type { DocView } from './types.ts';
import type { BarHandle } from '../types/bars.ts';
import type { SliderSpec } from '../ui/dial.ts';
import type { DocLeading } from '../types/prefs.ts';
import { docMarks, markAt, parseJump, stepZoom, zoomRange } from '../core/docreader.ts';
import type { MarkTarget } from '../core/markcommands.ts';
import { docPeek } from './peek.ts';
import { ticks } from './ticks.ts';
import { t } from '../core/locale.ts';
import { make, setIcon, setLabel } from '../ui/dom.ts';
import { ctlBar, pressed } from '../ui/ctlbar.ts';
import { keyRow } from '../ui/keyrow.ts';
import { dial } from '../ui/dial.ts';
import { seekLine } from '../ui/seekline.ts';
import { scrollDial } from '../reader/controlbar-dial.ts';
import { markPlace } from './marks.ts';
import { drawer } from './drawer.ts';

const ORDER = [
  ...['scrollRate', 'markAdd', '|', 'zoom', 'dark'],
  ...['|', 'leading', 'encoding', '|', 'collect', 'copyText', 'locate'],
];
const COLLAPSE = ['dark', 'zoom', 'markAdd', 'scrollRate'];

export interface ControlCommands {
  auto(): void;
  turn(d: 1 | -1): void;
  zoom(value: number): void;
  mark(): void;
  goMark(target: MarkTarget): void;
  seek(ratio: number, drag?: boolean): void;
  land(ratio: number): void;
  typing(): void;
  dark(): void;
  encoding(value: string): void;
  leading(value: DocLeading): void;
  select(on: boolean): void;
}
export interface ControlFlags {
  dark: boolean;
}
export interface ControlHost {
  doc: DocView;
  running(): boolean;
  area: HTMLElement;
  flags(): ControlFlags;
  selecting(): boolean;
}
export interface Controls {
  readonly state: BarHandle;
  sync(): void;
  navigation(): void;
  moved(text: string, ratio: number): void;
  marked(): void;
}

export function controls(ctx: Ctx, host: ControlHost, cmd: ControlCommands): Controls {
  const { doc } = host;
  const keys = keyRow([], {
    ctx,
    page: 'text',
    collapse: COLLAPSE,
    cls: 'dr-keys',
  });
  const shell = ctlBar({ ids: { bar: 'docbar' }, keys });
  const { bar, btn } = shell;
  const auto = btn('auto', 'scroll-down', 'cbAutoScroll', () => cmd.auto(), 'cb-round run'),
    prev = btn('prevDoc', 'book-prev', 'drPrevDoc', () => cmd.turn(-1), 'cb-book'),
    next = btn('nextDoc', 'book-next', 'drNextDoc', () => cmd.turn(1), 'cb-book'),
    mark = btn('markAdd', 'bookmark-add', 'bmAdd', () => cmd.mark()),
    dark = btn('dark', 'moon', 'drDark', () => cmd.dark(), 'cb-toggle');
  const speed = scrollDial(ctx);
  shell.part('scrollRate', speed);
  const percent = (): string => Math.round(doc.zoom * 100) + '%';
  const nudge = (d: number): void => cmd.zoom(stepZoom(doc.zoom, d > 0 ? 1 : -1, doc.format));
  const spec: SliderSpec = {
    min: zoomRange('pdf')[0],
    max: zoomRange('pdf')[1],
    step: 0.05,
    get: () => doc.zoom,
    set: (v) => cmd.zoom(v),
    text: (v) => Math.round(v * 100) + '%',
  };
  const zoom = dial({
    id: 'zoom',
    cls: 'cb-rate',
    title: () => t('drZoom'),
    label: () => t('drZoom') + ' ' + percent(),
    face: (b) => {
      b.textContent = percent();
    },
    click: () => cmd.zoom(1),
    nudge,
    slider: spec,
    presets: [0.75, 1, 1.25, 1.5, 2].map((value) => ({ value, text: value * 100 + '%' })),
  });
  shell.part('zoom', zoom);
  const range = zoom.pop.querySelector<HTMLInputElement>('.dial-range')!;

  shell.mount(auto, prev, next);
  for (const id of ['scrollRate', 'markAdd', 'zoom', 'dark']) shell.key(id);

  const seek = seekLine(''),
    pos = make('button', 'dr-pos cb-pos'),
    posText = make('span', 'cb-pos-t'),
    input = make('input', 'dr-jump');
  pos.type = 'button';
  pos.append(posText);
  input.hidden = true;
  input.inputMode = 'decimal';
  seek.bar.setAttribute('aria-valuemax', '100');
  shell.seek.append(seek.bar);
  shell.info.append(pos, input);

  function editPos(open: boolean): void {
    input.hidden = !open;
    pos.hidden = open;
    if (!open) return;
    cmd.typing();
    input.value = '';
    input.placeholder = pos.textContent ?? '';
    input.focus();
  }
  pos.onclick = () => editPos(true);
  input.onkeydown = (e) => {
    e.stopPropagation();
    const { value } = input;
    if (e.key === 'Enter')
      doc.whenReady((h) => {
        const at = parseJump(value, h.format, h.size ?? 0);
        if (at != null) doc.jump(at);
      });
    if (e.key === 'Enter' || e.key === 'Escape') {
      e.preventDefault();
      editPos(false);
      doc.focus();
    }
  };
  input.onblur = () => editPos(false);

  let ratio = 0,
    text = '',
    scrub = false;
  const encoding = drawer(ctx, host, cmd, keys);
  keys.arrange(ORDER);
  const drawerOpen = (): boolean => keys.drawer.matches(':popover-open');
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape' || !encoding.el.querySelector(':popover-open')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      encoding.hide();
    },
    { capture: true },
  );
  const ratioAt = (e: PointerEvent): number => {
    const r = seek.bar.getBoundingClientRect();
    return r.width ? Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) : 0;
  };
  seek.bar.onpointerdown = (e) => {
    if (e.button !== 0 || !doc.usable) return;
    e.preventDefault();
    scrub = true;
    seek.bar.setPointerCapture(e.pointerId);
  };
  seek.bar.onpointermove = (e) => {
    if (scrub) cmd.seek(ratioAt(e), true);
  };
  seek.bar.onpointerup = (e) => {
    if (scrub) cmd.land(ratioAt(e));
  };
  seek.bar.onlostpointercapture = () => {
    scrub = false;
  };

  const strip = ticks(seek.marks, 'dr-bm');
  docPeek(seek.bar, (e) => {
    const h = doc.handle;
    if (!h) return null;
    const tick = e.target instanceof Element && e.target.closest<HTMLElement>('.dr-bm'),
      bm = tick ? strip.at(tick) : undefined,
      at = bm?.at ?? h.rowAt(ratioAt(e) * doc.scroller.scrollHeight);
    return {
      text: h.preview?.(at) || bm?.name,
      place: h.label(at),
      pic: h.pages?.drawn?.(Math.min(h.pages.count - 1, Math.floor(at))),
    };
  });
  let dirty = true,
    drawn: {
      handle: DocView['handle'];
      page: NonNullable<DocView['page']>;
      size?: number;
      lang: string;
      max: number;
      width: number;
      geometry: number;
      marks: readonly DocBookmark[];
    } | null = null;
  function drawMarks(): void {
    const { book, page, handle, scroller } = doc;
    if (!book || !page || !handle) {
      if (drawn?.page === page && doc.usable) drawn!.handle = null;
      else {
        drawn = null;
        strip.clear();
      }
      return;
    }
    const max = scroller.scrollHeight - scroller.clientHeight;
    if (seek.marks.hidden !== max <= 1) seek.marks.hidden = max <= 1;
    if (max <= 1) return;
    const width = seek.bar.clientWidth,
      geometry = handle.geometryVersion;
    const fresh = drawn?.handle !== handle || drawn.page !== page;
    const layout =
      fresh || drawn?.width !== width || drawn.max !== max || drawn.geometry !== geometry || drawn.size !== handle.size;
    if (!dirty && !layout && drawn?.lang === ctx.lang) return;
    if (fresh) strip.clear();
    const marks = dirty || fresh || !drawn ? docMarks(book, page.name) : drawn.marks;
    dirty = false;
    drawn = { handle, page, size: handle.size, max, geometry, width, lang: ctx.lang, marks };
    let project: ReturnType<typeof handle.projection> | undefined;
    strip.draw(
      book,
      marks,
      width,
      layout,
      (raw) => {
        const at = markAt(page, raw);
        return doc.markRatio(at, (project ??= handle.projection())(at));
      },
      (m) => m.name || markPlace(page, handle, m.at) || t('bookmarks'),
    );
  }
  const resize = new ResizeObserver(() => {
    if (!bar.hidden) drawMarks();
  });
  resize.observe(seek.bar);
  seek.marks.onpointerdown = (e) => e.stopPropagation();
  seek.marks.onclick = (e) => {
    const button = e.target instanceof Element ? e.target.closest<HTMLElement>('.dr-bm') : null;
    const target = button && strip.take(button);
    if (!target) return;
    cmd.goMark(target);
    doc.focus();
  };

  function paint(): void {
    if (bar.hidden) return;
    if (posText.textContent !== text) posText.textContent = text;
    seek.paint(ratio);
    seek.bar.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
    seek.bar.setAttribute('aria-valuetext', text);
    drawMarks();
  }
  function moved(label: string, to: number): void {
    text = label;
    ratio = to;
    paint();
  }
  function navigation() {
    const plan = doc.book && doc.page ? ctx.doc.list.neighbors(doc.book, doc.page) : null;
    for (const [button, d] of [
      [prev, -1],
      [next, 1],
    ] as const) {
      const to = d < 0 ? plan?.prev : plan?.next,
        label = t(d < 0 ? 'drPrevDoc' : 'drNextDoc');
      button.disabled = !to;
      setLabel(button, to ? label + ' · ' + to.name : label);
    }
  }
  function sync(): void {
    const flags = host.flags(),
      pdf = doc.format === 'pdf';
    shell.texts((b) => b.classList.contains('cb-book'));
    navigation();
    const on = host.running();
    setIcon(auto, on ? 'pause' : 'scroll-down');
    auto.label = on ? 'cbAutoScrollStop' : 'cbAutoScroll';
    setLabel(auto, t(auto.label));
    pressed(auto, on);
    pressed(dark, flags.dark);
    setIcon(dark, flags.dark ? 'moon' : 'sun');
    for (const el of [auto, mark, zoom.button, pos]) el.disabled = !doc.usable;
    speed.sync();
    [spec.min, spec.max] = zoomRange(doc.format);
    range.min = String(spec.min);
    range.max = String(spec.max);
    zoom.sync();
    if (drawerOpen()) keys.syncRows();
    const jumpLabel = t(pdf ? 'drJumpPage' : 'drJumpPercent');
    const count = Math.max(100, doc.facts.count ?? 0);
    pos.dataset.room = pdf ? count + ' / ' + count : '100%';
    setLabel(pos, jumpLabel);
    input.setAttribute('aria-label', jumpLabel);
    seek.bar.setAttribute('aria-label', t('drProgress'));
    paint();
  }

  keys.observe();
  const state = ctx.bottomBar.add({
    page: 'text',
    el: bar,
    area: host.area,
    can: () => !!doc.page,
    sync() {
      sync();
      paint();
      keys.layout();
    },
    hide: shell.hidePops,
    focus: () => doc.focus(),
  });
  return {
    state,
    sync,
    moved,
    navigation,
    marked() {
      dirty = true;
      paint();
    },
  };
}
