import type { Ctx } from '../types/ctx.ts';
import type { Book } from '../types/model.ts';
import { t } from '../core/locale.ts';
import { make, icon } from '../ui/dom.ts';
import { iconAct } from '../ui/form.ts';
import { markKit } from '../media/trackbar.ts';
import { fileCard } from './filecard.ts';
import type { KeyRow } from '../ui/keyrow.ts';

export function install(ctx: Ctx, keys: KeyRow): void {
  const showing = () => ctx.controlBar.showing();
  const file = () => ctx.media.focus();

  const kit = markKit(ctx, {
    button(id, name, label, action) {
      const b = make('button', 'cb-btn');
      b.dataset.id = id;
      b.dataset.label = label;
      b.append(icon(name));
      b.addEventListener('click', action);
      return b;
    },
    file,
    after: () => later(),
  });
  keys.add({ id: 'bookmark', el: kit.buttons.bookmark, tier: 1 });
  const copy = iconAct({
    icon: 'copy',
    label: () => t('cbCopy'),
    click: () => void ctx.actions.copyFile(),
    why: () => (file() ? ctx.canCopyFile() : t('cbNoFile')),
  });
  const { cover } = fileCard(ctx, { file, player: () => file()?.player ?? null }, keys);
  keys.add({ id: 'section', el: kit.buttons.section, tier: 2 });
  keys.add({ id: 'cover', ...cover, tier: 2 });
  keys.add({ id: 'copy', ...copy, tier: 2 });
  keys.add({ id: 'origin', el: kit.buttons.origin, tier: 2 });
  function states(): void {
    kit.states();
    if (keys.drawer.matches(':popover-open')) keys.syncRows();
  }
  let frame = 0;
  function later() {
    if (!frame)
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (showing()) states();
      });
  }
  ctx.on('controlbar', (on: boolean, _reason?: 'pin') => void (on && states()));
  ctx.on('media', (key) => showing() && (key === 'time' ? undefined : states()));
  const redraw = (_book?: Book) => showing() && states();
  ctx.on('cover', redraw);
  ctx.on('marks', redraw);
  ctx.on('synced', (book, k) => k.includes('bookmarks') && redraw(book));
  ctx.on('range', () => showing() && states());
  ctx.on('fold', () => showing() && states());
  ctx.on('select', () => showing() && states());
  ctx.on('lang', () => showing() && states());
  states();
}
