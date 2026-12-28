import type { Ctx } from '../types/ctx.ts';
import type { OverviewPage } from '../types/route.ts';
import type { ListGroup, ListPane, ListSide, ListSource, OverviewSheet, PaneTools, SortKey } from '../types/panes.ts';
import type { SheetKit } from './sheettools.ts';
import { make } from './dom.ts';
import { onNewWindow } from './newwin.ts';
import { getLook } from './viewmode.ts';
import { itemList } from './itemlist.ts';
import type { ItemList } from './itemlist.ts';
import { bookName } from './virtmark.ts';
import { fullName } from './names.ts';
import { scopeBar, sourceOf } from './listpane.ts';
import type { ThumbedEl } from './listpane.ts';

export function listSheet(
  ctx: Ctx,
  { sheet }: SheetKit,
  { id, page, side }: { id: string; page: OverviewPage; side: ListSide },
): OverviewSheet {
  const scope = scopeBar(ctx),
    toolbox = new WeakMap<ListSource, PaneTools>(),
    sorters = new WeakMap<ListSource, SortKey>();
  let src: ListSource | null = null,
    list: ItemList<unknown, ListGroup<unknown>> | null = null;
  const pane = (): ListPane | undefined => ctx.lists.pane(ctx.route.base(), side);
  const s = sheet(id, page, 'ov-list', {
    scope: scope.el,
    can: () => !!pane() && pane()!.can?.() !== false,
    look: () => src?.look ?? pane()?.look ?? (side === 'left' ? 'lookReaderL' : 'lookReaderR'),
    views: () => src?.views,
    escape: () => list?.escape(),
    find: () => src!.find,
    empty: () => src!.empty().text,
    setup() {
      const p = pane();
      if (!p) return false;
      src = sourceOf(ctx, p);
      scope.sync(p);
      list = itemList({
        ...src,
        scroller: s.scroller,
        into: s.body,
        look: () => getLook(ctx, src!.look, src!.views),
        roomy: true,
        bulk: s.bulk,
        dragStart: () => ctx.fileCard.hide(),
        select: (k, byKey) => {
          pos(k);
          const it = byKey ? list!.at(k) : null,
            info = it && src!.detail?.(it.item, it.g);
          if (info) ctx.fileCard.show(list!.node(k), info);
          else if (byKey) ctx.fileCard.hide();
        },
      });
      const from = src;
      if (from.tools && !toolbox.has(from))
        toolbox.set(
          from,
          from.tools(() => (src === from && list ? list.picked() : []), true),
        );
      if (from.sort && !sorters.has(from)) sorters.set(from, from.sort());
      wear();
      return true;
    },
    show() {
      fill();
      list!.select(Math.max(0, list!.find(start())), false);
      list!.reveal(list!.sel, 'center');
    },
    filter() {
      const whole = !s.filtered(),
        it = list!.at(list!.sel),
        had = it && { group: it.g.key, key: src!.key(it.item, it.g) };
      fill();
      list!.select(Math.max(0, list!.find(whole ? start() : had)), false);
      list!.reveal(list!.sel, whole ? 'center' : 'nearest');
    },
    move: (act) => list!.move(act),
    choose: () => void (list!.tap(list!.sel) || pick(list!.at(list!.sel))),
    cleanup() {
      ctx.fileCard.hide();
      list?.destroy();
      list = null;
    },
  });
  const start = () => src!.start?.() ?? src!.here?.();
  function pos(k: number): void {
    const it = list?.at(k);
    s.pos.replaceChildren();
    delete s.pos.dataset.tip;
    if (!it) return;
    const where = src!.pos(k + 1, list!.total),
      name = it.g.name?.();
    if (!name) return void (s.pos.textContent = where);
    const el = make('span');
    bookName(el, name, !!it.g.virt);
    s.pos.dataset.tip = where + ' · ' + fullName(name);
    s.pos.replaceChildren(where + ' · ', el);
  }
  function wear(): void {
    const tools = toolbox.get(src!);
    scope.el.hidden = !!tools && pane()!.sources().length < 2;
    s.wear({ tools, sort: tools?.sort ?? sorters.get(src!), typed: !!src!.kind, edit: !!src!.edit });
  }
  function head(): void {
    toolbox.get(src!)?.sync();
    sorters.get(src!)?.sync();
    wear();
    s.name.dataset.tip = fullName(src!.title());
    bookName(s.name, src!.title(), !!src!.virt?.());
    s.note.textContent = src!.note?.() ?? '';
    s.note.hidden = !s.note.textContent;
  }
  function counted(): void {
    s.count(list!.total);
    s.none(!list!.total);
  }
  function fill(): void {
    head();
    list!.update({ text: s.query(), kinds: s.kinds() });
    counted();
    list!.setCur(list!.find(src!.here?.()));
    pos(list!.sel);
  }
  function pick(it: { item: unknown; g: ListGroup<unknown> } | null): void {
    if (!it) return;
    const from = src!;
    ctx.route.back();
    from.open(it.item, it.g);
  }
  ctx.lists.on((at, why) => {
    const p = pane();
    if (at !== side || !list || !s.live() || !p) return;
    if (typeof why === 'object') return list.refresh((x: ThumbedEl) => !!x._tk && why.keys.has(x._tk));
    if (why !== 'data') return list.setCur(list.find(src!.here?.()));
    if (sourceOf(ctx, p) !== src) return s.reload();
    scope.sync(p);
    head();
    list.update();
    counted();
    list.setCur(list.find(src.here?.()));
    pos(list.sel);
  });
  ctx.on('look', (key) => {
    const p = pane();
    if (!list || !s.live() || !p || (key !== p.look && key !== src!.look)) return;
    if (sourceOf(ctx, p) !== src) return s.reload();
    list.relayout();
    list.reveal(list.sel, 'nearest');
  });
  ctx.fileCard.attach(s.scroller, (target) => {
    const it = list?.itemOf(target),
      info = it && src!.detail?.(it.item, it.g);
    return it && info ? { el: it.el, ...info } : null;
  });
  onNewWindow((target) => {
    const it = s.scroller.contains(target) && !target.closest('input') ? list?.itemOf(target) : null,
      hit = it && src!.openNew?.(it.item, it.g, target);
    return hit ? { el: it.el, ...hit } : null;
  });
  s.scroller.addEventListener('click', (e) => {
    if (e.target instanceof Element && !e.target.closest('.t-tr,input,button')) pick(list?.itemOf(e.target) ?? null);
  });
  return s;
}
