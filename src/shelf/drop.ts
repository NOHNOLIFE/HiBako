import type { FileHost } from '../types/platform.ts';
import { skipped } from '../core/scan.ts';
import { t } from '../core/locale.ts';
import { $, safe } from '../ui/dom.ts';
import type { AddItem } from './addlist.ts';
import type { SkippedCounter } from '../types/provider.ts';
import { importAs, importTarget, showImportTarget } from './import.ts';
import { hasFiles, dragCounter, itemsOfDrop } from './addlist.ts';
import { extend } from '../core/lang.ts';

let files: FileHost;

extend({
  dropImages: ['Drop to add images', '松开即可添加散图', 'ドロップして画像を追加', '놓으면 이미지가 추가됩니다'],
});
const byId = <T extends HTMLElement = HTMLElement>(id: string) => $(id) as T;
const drag = dragCounter();
let onlyImages = false;
let target: ReturnType<typeof importTarget> | undefined;
export interface DropInto {
  text(only: boolean): string;
  book(): HTMLElement;
  take(items: Promise<AddItem[]>, odd: SkippedCounter): unknown;
}
let into: DropInto | null = null;
export function dropInto(to: DropInto | null): void {
  into = to;
}
const dropOverlay = byId<HTMLDivElement>('dropOverlay'),
  zones = [...dropOverlay.querySelectorAll<HTMLElement>('.zone')];
const imagesOnly = (dt: DataTransfer | null): boolean => {
  const items = [...(dt?.items || [])];
  return (
    items.length > 0 &&
    items.every(
      (x) => x.kind === 'file' && /^((image|video|audio)\/|application\/pdf$|text\/(plain|markdown)$)/.test(x.type),
    )
  );
};
const zoneAt = (e: DragEvent): string | null => {
  if (dropOverlay.hidden || into) return null;
  if (onlyImages) return 'loose';
  for (const z of zones) {
    const r = z.getBoundingClientRect();
    if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom)
      return z.dataset.zone ?? null;
  }
  return null;
};
function overlay(show: boolean, dt?: DataTransfer | null): void {
  if (show) {
    target = importTarget();
    showImportTarget(byId('dropTarget'), target);
    onlyImages = imagesOnly(dt ?? null);
    byId('dropTarget').hidden = !!into;
    dropOverlay.classList.toggle('images', onlyImages || !!into);
    dropOverlay.querySelector('.box > .i > use')?.setAttribute('href', onlyImages ? '#i-image-plus' : '#i-folder-plus');
    dropOverlay.querySelector('.src-into')?.remove();
    if (into) byId('dropText').after(into.book());
    byId('dropText').textContent = into?.text(onlyImages) ?? t(onlyImages ? 'dropImages' : 'dropHere');
    dropOverlay.hidden = false;
    if (dropOverlay.showPopover && !dropOverlay.matches(':popover-open'))
      try {
        dropOverlay.showPopover();
      } catch {}
  } else {
    target = undefined;
    dropOverlay.hidden = true;
    for (const z of zones) z.classList.remove('over');
    if (dropOverlay.hidePopover && dropOverlay.matches(':popover-open'))
      try {
        dropOverlay.hidePopover();
      } catch {}
  }
}
export function install(host: FileHost): void {
  files = host;
  window.addEventListener('dragenter', (e) => {
    if (hasFiles(e)) {
      drag.enter();
      if (dropOverlay.hidden) overlay(true, e.dataTransfer);
    }
  });
  window.addEventListener('dragleave', (e) => {
    if (hasFiles(e) && drag.leave()) overlay(false);
  });
  window.addEventListener('dragover', (e) => {
    if (hasFiles(e)) {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      const at = onlyImages ? null : zoneAt(e);
      for (const z of zones) z.classList.toggle('over', z.dataset.zone === at);
    }
  });
  window.addEventListener('drop', (e) => {
    const zone = zoneAt(e),
      destination = target;
    drag.reset();
    overlay(false);
    if (!hasFiles(e)) return;
    e.preventDefault();
    const odd = skipped(),
      items = itemsOfDrop(e, files),
      to = into;
    if (to) return safe(() => to.take(items, odd))();
    safe(() => importAs(zone === 'merge' ? 'one' : zone === 'loose' ? 'loose' : 'many', items, destination, odd))();
  });
}
