import type { Ctx } from '../types/ctx.ts';
import type { PlaylistRun } from '../types/model.ts';
import type { ListGroup, ListSource } from '../types/panes.ts';
import type { DocExt, DocHandle, DocItem } from '../types/doc.ts';
import type { ListSwitchApi } from '../types/lists.ts';
import type { FileRun } from '../reader/filequeue.ts';
import type { DocView } from './types.ts';
import { DOC_EXTS, toggleExt } from '../core/doclist.ts';
import { MODES } from '../core/viewmode.ts';
import { fmt, t } from '../core/locale.ts';
import { lastIn } from '../core/listlast.ts';
import { fileQueue, queueInfo } from '../reader/filequeue.ts';
import { icon, iconButton, make, pickCheck, setLabel } from '../ui/dom.ts';
import { listSwitch } from '../ui/listswitch.ts';
import { listTools } from '../ui/listtools.ts';
import { setPic } from '../ui/pic.ts';
import { chip, setLoad, slot, tileRoot } from '../ui/tilekit.ts';

type PageEl = HTMLElement & { _load?: AbortController | null; _done?: boolean };
export type PageSource = ListSource<number>;
export type DocSource = ListSource<DocItem, FileRun<DocItem>>;

export function pageSource(ctx: Ctx, view: DocView): PageSource {
  const ids = new WeakMap<DocHandle, number>();
  let last = 0;
  const id = (): number => {
    const h = view.handle;
    if (!h) return 0;
    if (!ids.has(h)) ids.set(h, ++last);
    return ids.get(h)!;
  };
  const pages = () => view.handle?.pages ?? null,
    count = () => pages()?.count ?? view.facts.count ?? 0;
  return {
    id: 'one',
    icon: 'doc',
    label: () => t('drPages'),
    short: () => t('pvShort'),
    count,
    look: 'lookPdf',
    views: MODES,
    groups() {
      const n = count(),
        items = Array.from({ length: n }, (_, k) => k);
      return n ? [{ key: 'pages', n, items: () => items } satisfies ListGroup<number>] : [];
    },
    key: String,
    sig: () => String(id()),
    build(k) {
      const el = tileRoot(make('div', 'dr-thumb'), { kind: 'page', profile: 'lite' });
      slot(el, 'bk');
      slot(el, 'bl').append(chip(null, String(k + 1), { hotOnly: true }));
      el.setAttribute('aria-label', fmt('bmPage', { n: k + 1 }));
      return el;
    },
    load(el: PageEl, k, _g, away, resized) {
      const source = pages();
      if (!source || el._done) return;
      if (away > 0.5) {
        el._load?.abort();
        el._load = null;
        setLoad(el, false);
        return;
      }
      if (el._load || away > 0.25) return;
      setLoad(el, true);
      const ctl = (el._load = new AbortController()),
        was = source.ratio(k);
      source
        .thumb(k, Math.max(1, Math.round(parseFloat(el.style.width) * devicePixelRatio)), ctl.signal)
        .then((canvas) => {
          if (ctl.signal.aborted) return;
          el._done = true;
          setPic(el.querySelector('.t-bk')!, canvas);
          setLoad(el, false);
          if (Math.abs(source.ratio(k) - was) > 0.01) resized();
        })
        .catch((e: unknown) => {
          if (!ctl.signal.aborted) console.warn(e);
        });
    },
    drop(el: PageEl) {
      el._load?.abort();
      const canvas = el.querySelector('canvas');
      if (canvas) canvas.width = canvas.height = 0;
    },
    ratio: (k) => pages()?.ratio(k),
    caption: (k) => fmt('bmPage', { n: k + 1 }),
    here: () => (pages() ? { group: 'pages', key: String(Math.floor(view.here())) } : null),
    open: (k) => view.jump(k, 'page'),
    openNew(k) {
      const { book, page } = view;
      return book && page
        ? { kind: 'window', run: () => ctx.openWindow({ book: book.id, doc: { page: page.name, at: k } }) }
        : null;
    },
    empty: () => ({ text: t(view.usable ? 'drPageLoading' : 'drNoOpen') }),
    title: () => view.page ?? t('drPages'),
    pos: (n, m) => fmt('ovPos', { n, m }),
  };
}

export function docSource(ctx: Ctx, view: DocView, filtered: () => void): DocSource {
  const docs = () => ctx.doc.list,
    filter = () => docs().filter,
    info = () => queueInfo(docs().items());
  const changed = (): void => ctx.lists.changed('right');
  const open = (it: DocItem): void => {
    const live = docs().live(it);
    if (live) view.open(live.book, live.i);
  };

  function filterPanel() {
    const el = make('div', 'dr-filter'),
      find = make('label', 'dr-find'),
      query = make('input'),
      kinds = make('div', 'dr-kinds'),
      clear = make('button', 'link-btn dr-clear');
    const set = (fn: () => void) => () => {
      fn();
      changed();
      filtered();
    };
    query.type = 'search';
    query.autocomplete = 'off';
    query.spellcheck = false;
    find.append(icon('search'), query);
    kinds.setAttribute('role', 'group');
    const exts = DOC_EXTS.map((k): HTMLButtonElement => {
      const b = pickCheck(make('button', 'icon-btn dr-kind keep-pop', k.toUpperCase()));
      b.dataset.kind = k;
      b.onclick = set(() => filter().setTypes(toggleExt(filter().types, k)));
      return b;
    });
    const marked = pickCheck(
      iconButton(
        'bookmark',
        '',
        set(() => filter().setMarked(!filter().marked)),
        'dr-kind dr-marked keep-pop',
      ),
    );
    kinds.append(...exts, marked);
    clear.onclick = set(() => filter().clear());
    query.addEventListener(
      'input',
      set(() => filter().setQuery(query.value)),
    );
    el.append(find, kinds, clear);
    return {
      label: 'dlFilter',
      el,
      on: () => filter().filtering(),
      sync() {
        const f = filter();
        for (const b of exts) b.setAttribute('aria-pressed', String(f.types.includes(b.dataset.kind as DocExt)));
        marked.setAttribute('aria-pressed', String(f.marked));
        setLabel(marked, t('dlMarked'));
        clear.textContent = t('clearFilters');
        clear.hidden = !f.filtering();
        query.placeholder = t('dlFind');
        query.setAttribute('aria-label', t('dlFind'));
        if (query.value !== f.query) query.value = f.query;
      },
    };
  }

  function follow(): void {
    const { book, page } = view,
      id = docs().source(),
      last = id && lastIn(id);
    if (book && page && docs().index(book, page) >= 0) return;
    const to =
      (last &&
        docs()
          .items()
          .find((it) => it.book.id === last.book && it.page.name === last.page && filter().passes(it))) ||
      (docs().firstMatch() ?? docs().items()[0]);
    if (to) open(to);
  }
  const switching = (): ListSwitchApi => {
    const api = docs();
    return {
      ...api,
      use(id, andOpen) {
        const ok = api.use(id);
        if (ok && andOpen) follow();
        return ok;
      },
      async openTemp(id, andOpen) {
        const forked = await api.openTemp(id);
        if (forked !== null && andOpen) follow();
        return forked;
      },
    };
  };
  const live = (runs: readonly PlaylistRun[]): DocItem[] => docs().resolve(runs);

  return {
    ...fileQueue<DocItem>(ctx, {
      items: () => docs().items(),
      grouped: () => ctx.get('docGrouped'),
      scope: () => docs().source(),
      passes: (it) => filter().passes(it),
      current: (it) => it.book.id === view.book?.id && it.page.name === view.page?.name,
      actions: [{ id: 'remove', icon: 'close', label: 'deckRemove', run: (it) => docs().removeAll([it]) }],
      move: (list, to) => docs().move(list, to),
      remove: (list) => docs().removeAll(list),
      lists: docs,
      icon: 'doc',
    }),
    id: 'all',
    icon: 'list-search',
    label: () => t('drDocs'),
    short: () => t('smList'),
    look: 'lookTextR',
    open,
    openNew: ({ book, page }, _g, target) =>
      target.closest('.t-tr')
        ? null
        : { kind: 'window', run: () => ctx.openWindow({ book: book.id, doc: { page: page.name } }) },
    empty: () => ({ text: t('dlEmpty') }),
    title: () => t('drDocs'),
    tools: (picked, split) =>
      listTools<DocItem>(
        ctx,
        {
          icon: 'doc',
          picked: picked as () => DocItem[],
          filter: filterPanel(),
          arrange: {
            info,
            grouped: () => ctx.get('docGrouped'),
            setGrouped(v) {
              ctx.put('docGrouped', v);
              changed();
            },
            files: (kind, list) => docs().arrangeFiles(kind, list),
            books: (kind, list) => docs().arrangeBooks(kind, list),
          },
          switcher: (at) =>
            listSwitch(ctx, {
              ...at,
              api: switching,
              clear: () => docs().clear(),
              count: (runs) => live(runs).length,
              first(runs) {
                const it = live(runs)[0];
                return it ? ctx.title(it.book) : null;
              },
              words: {
                icon: 'doc',
                tempNow: 'dlTempNow',
                now: 'dlNow',
                count: 'dlCount',
                applied: 'dlApplied',
                here: 'dlHere',
              },
            }),
        },
        split,
      ),
  };
}
