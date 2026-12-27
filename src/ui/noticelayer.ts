const FLOAT = 'data-float';
let modals: HTMLDialogElement[] = [],
  watcher: MutationObserver | null = null,
  bottom: HTMLElement | null = null,
  top: HTMLElement | null = null,
  seq = 0;
const floats = new Set<HTMLElement>(),
  raised = new WeakMap<HTMLElement, number>();

export const openPopovers = (root: ParentNode): HTMLElement[] => [
  ...root.querySelectorAll<HTMLElement>(`:popover-open:not(.leaving, [${FLOAT}])`),
];

function parent(): HTMLElement | null {
  return modals.some((d) => d.hasAttribute('data-mask')) ? null : (modals.at(-1) ?? document.body);
}

function place(el: HTMLElement, raise: boolean): void {
  const to = parent(),
    open = el.matches(':popover-open');
  if (!to) {
    if (open) el.hidePopover();
    return;
  }
  if (open && !raise && el.parentElement === to) return;
  const active = document.activeElement,
    focused = active instanceof HTMLElement && el.contains(active) ? active : null;
  if (el.parentElement !== to) {
    to.append(el);
    watcher!.observe(to, { childList: true });
  } else if (open) el.hidePopover();
  try {
    el.showPopover();
  } catch {}
  raised.set(el, seq);
  focused?.focus({ preventScroll: true });
}

const layers = (): HTMLElement[] => [...floats, ...[top, bottom].filter((el) => el !== null)];

function flush(records: MutationRecord[]): void {
  const before = modals;
  let changed = false;
  for (const { type, target } of records) {
    if (type !== 'attributes' || !(target instanceof HTMLDialogElement)) continue;
    modals = modals.filter((d) => d !== target);
    if (target.matches(':modal')) modals.push(target);
    changed = true;
  }
  modals = modals.filter((d) => d.isConnected && d.matches(':modal'));
  if (changed || modals.length !== before.length) seq++;
  for (const el of layers()) place(el, changed);
}

function setup(): void {
  if (watcher) return flush(watcher.takeRecords());
  modals = [...document.querySelectorAll('dialog')].filter((d) => d.matches(':modal'));
  watcher = new MutationObserver(flush);
  watcher.observe(document.documentElement, { subtree: true, attributeFilter: ['open'] });
  watcher.observe(document.body, { childList: true });
  document.addEventListener(
    'beforetoggle',
    (e) => {
      if ((e as ToggleEvent).newState === 'open' && !(e.target as Element).hasAttribute(FLOAT)) seq++;
    },
    true,
  );
  document.addEventListener('fullscreenchange', () => {
    seq++;
    for (const el of layers()) place(el, true);
  });
}

function mark(el: HTMLElement): void {
  el.popover = 'manual';
  el.setAttribute(FLOAT, '');
}

function container(className: string): HTMLElement {
  const el = document.createElement('div');
  el.className = className;
  mark(el);
  for (const type of ['keydown', 'keyup'] as const)
    el.addEventListener(type, (e) => {
      if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
    });
  return el;
}

const stale = (el: HTMLElement): boolean => raised.get(el) !== seq;

export function noticeHost(): HTMLElement {
  if (bottom) return bottom;
  setup();
  bottom = container('notice-layer');
  const notice = document.getElementById('notice');
  if (notice) bottom.append(notice);
  place(bottom, true);
  return bottom;
}

export function topNoticeHost(): HTMLElement {
  if (top) return top;
  setup();
  top = container('notice-layer notice-top');
  place(top, true);
  return top;
}

export function raiseNotices(): void {
  noticeHost();
  setup();
  for (const el of [top, bottom]) if (el) place(el, stale(el));
}

export function followTop(el: HTMLElement): void {
  setup();
  const fresh = !floats.has(el);
  if (fresh) {
    mark(el);
    floats.add(el);
  }
  place(el, fresh);
  if (fresh) for (const n of [top, bottom]) if (n) place(n, true);
}

export function unfollowTop(el: HTMLElement): void {
  floats.delete(el);
  if (el.matches(':popover-open')) el.hidePopover();
}
