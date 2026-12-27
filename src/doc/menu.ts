import type { Ctx } from '../types/ctx.ts';
import type { ListSource } from '../types/panes.ts';
import type { Stage } from './stage.ts';
import type { DocView } from './types.ts';
import type { DocMarks } from './marks.ts';
import type { MarkSource } from './marksource.ts';
import { t } from '../core/locale.ts';
import { markPanel } from '../ui/floatpanel.ts';
import type { MarkPanel } from '../ui/floatpanel.ts';
import { collectKey } from '../marks/collect.ts';
import type { CollectOptions } from '../marks/collect.ts';

export const docPick = (doc: DocView): CollectOptions => ({
  file: () => (doc.book && doc.page ? { book: doc.book, page: doc.page } : null),
  spot: () => () => doc.scroller.getBoundingClientRect(),
});
export function docMenu(ctx: Ctx, doc: Stage, marker: DocMarks, source: MarkSource): Pick<MarkPanel, 'close'> {
  const { content } = doc;
  let at = 0;
  const selected = (): boolean => {
    const s = getSelection();
    return !!s && !s.isCollapsed && content.contains(s.anchorNode);
  };
  const menu = markPanel({
    ctx,
    content,
    cls: 'dr-menu',
    source: source as ListSource,
    keys: [
      {
        id: 'menuMark',
        icon: 'bookmark',
        label: () => t('bmAdd'),
        hint: () => t('hkHold') + ' F / \\',
        main: true,
        run: () => marker.add(at),
      },
      collectKey(ctx, docPick(doc)),
      {
        id: 'select',
        icon: 'text-select',
        label: () => t('drSelect'),
        pressed: () => doc.selecting,
        run: () => doc.setSelecting(!doc.selecting),
      },
      {
        id: 'copy',
        icon: 'copy',
        label: () => t('drCopy'),
        hidden: () => !selected(),
        run: () => document.execCommand('copy'),
      },
    ],
    closed: () => doc.focus(),
  });
  content.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (!doc.handle) return;
    at = doc.row(e.clientY);
    menu.open(e.clientX, e.clientY, () => doc.spot(at));
  });
  return menu;
}
