import type { Book, BookId, VirtualBook } from '../types/model.ts';
import type { Ctx } from '../types/ctx.ts';
import type { AddToItem } from './types.ts';
import { extend } from '../core/lang.ts';
import { summarize, freshTitle } from '../core/range.ts';
import { clock } from '../core/model.ts';
import { modal, onClosed, backdropClose } from '../ui/dialog.ts';
import { segments } from '../ui/form.ts';
import { newPages, makePages } from '../core/virtual.ts';
import { closeCollect } from './collect.ts';
import { say, icon, make, setLabel } from '../ui/dom.ts';

const $ = <T extends Element>(sel: string, root: ParentNode = document): T => root.querySelector(sel) as T;

type AddToWhere = 'end' | 'start';
interface AddToState {
  items: AddToItem[];
  title: string;
  where: AddToWhere;
  sel: number;
  ids: string[];
  input: HTMLInputElement | null;
  done: ((book: Promise<Book | null> | null) => void) | null;
}

extend({
  addToTitle: ['Add to collection', '添加到收藏夹', 'コレクションに追加', '컬렉션에 추가'],
  addToPick: ['Collect to', '收藏到', '追加先', '추가할 위치'],
  addToNow: [
    'Collect to: {s} · {at}',
    '收藏到：《{s}》 · {at}',
    '追加先：「{s}」 · {at}',
    '추가할 위치: 「{s}」 · {at}',
  ],
  addToUnset: ['Collect to: not chosen', '收藏到：未选择', '追加先：未選択', '추가할 위치: 선택 안 함'],
  addToNew: ['New collection', '新建收藏夹', '新しいコレクション', '새 컬렉션'],
  addToName: ['Collection name', '收藏夹名', 'コレクション名', '컬렉션 이름'],
  addToWhere: ['Position', '位置', '位置', '위치'],
  addToEnd: ['At the end', '末尾', '末尾', '끝'],
  addToStart: ['At the start', '开头', '先頭', '처음'],
  addToDone: ['Added to “{s}”', '已收藏到《{s}》', '「{s}」に追加しました', '「{s}」에 추가했습니다'],
  addToSome: [
    'Added to “{s}”: {n} ({m} already there)',
    '已收藏 {n} 项到《{s}》，{m} 项已在其中',
    '「{s}」に {n} 件を追加しました（{m} 件は追加済み）',
    '「{s}」에 {n}개를 추가했습니다({m}개는 이미 있음)',
  ],
  addToNone: ['Already in “{s}”', '已在《{s}》里', '「{s}」に追加済みです', '이미 「{s}」에 있습니다'],
  addToHave: ['{n} already in', '已有 {n}', '追加済み {n}', '이미 {n}개'],
  addToImages: ['{n} images', '{n} 页图片', '画像 {n} 枚', '이미지 {n}장'],
  addToMedia: ['{n} media files', '{n} 个媒体', 'メディア {n} 件', '미디어 {n}개'],
  addToDocs: ['{n} documents', '{n} 个文档', '文書 {n} 件', '문서 {n}개'],
  addToTime: ['{time} in total', '共 {time}', '合計 {time}', '총 {time}'],
  addToUnknown: [
    '{n} of unknown length not counted',
    '{n} 个时长未知，未计入',
    '{n} 件は長さ不明のため含めていません',
    '{n}개는 길이를 몰라 포함하지 않았습니다',
  ],
  addToPages: ['{n} pages', '{n} 页', '{n} ページ', '{n}쪽'],
});
let last: BookId | null = null,
  lastWhere: AddToWhere = 'end';

export function install(ctx: Ctx): void {
  const { t, fmt } = ctx;
  const dialog = modal({
    id: 'addTo',
    titleId: 'addToHead',
    className: 'addto',
    html: '<p class="at-sum" id="addToSum"></p><div class="at-list scroll-grid" id="addToList" role="listbox" tabindex="0"></div><div class="at-where"><span id="addToWhereLabel"></span></div><footer><button type="button" id="addToCancel"></button><button type="button" id="addToOk" class="primary"></button></footer>',
  });
  const sum = $<HTMLParagraphElement>('#addToSum', dialog),
    listEl = $<HTMLDivElement>('#addToList', dialog),
    ok = $<HTMLButtonElement>('#addToOk', dialog),
    cancel = $<HTMLButtonElement>('#addToCancel', dialog);
  let st: AddToState | null = null;
  const where = segments<AddToWhere>({
    options: [
      { value: 'end', label: () => t('addToEnd') },
      { value: 'start', label: () => t('addToStart') },
    ],
    get: () => st?.where ?? lastWhere,
    set(v) {
      if (st) st.where = v;
    },
  });
  $('.at-where', dialog).append(where.el);
  const books = (): Book[] => ctx.orderBooks(ctx.virtual.list() as Book[]),
    current = (): VirtualBook | undefined => ctx.virtual.list().find((v) => v.id === last);
  function summary(items: readonly AddToItem[]): string {
    const s = summarize(items),
      parts: string[] = [];
    if (s.images) parts.push(fmt('addToImages', { n: s.images }));
    if (s.docs) parts.push(fmt('addToDocs', { n: s.docs }));
    if (s.media) {
      let m = fmt('addToMedia', { n: s.media });
      if (s.seconds || s.unknown < s.media) m += ' · ' + fmt('addToTime', { time: clock(s.seconds) });
      if (s.unknown) m += ' (' + fmt('addToUnknown', { n: s.unknown }) + ')';
      parts.push(m);
    }
    return parts.join(' · ');
  }
  function row(id: string, label: string, cover: Node | Book, count?: string): HTMLDivElement {
    const el = make('div', 'at-item'),
      face = make('span', 'at-cover');
    el.id = 'at-opt-' + id;
    el.setAttribute('role', 'option');
    el.dataset.id = id;
    if (cover instanceof Node) face.append(cover);
    else ctx.pic.show(face, cover);
    el.append(face, make('span', 'at-name', label));
    if (count) el.append(make('span', 'at-count', count));
    return el;
  }
  function build(): void {
    if (!st) return;
    const rows: HTMLDivElement[] = [];
    const fresh = row('new', t('addToNew'), icon('plus')),
      input = make('input', 'at-input');
    input.type = 'text';
    input.maxLength = 200;
    input.value = st.title;
    input.dataset.id = 'addto-name';
    input.setAttribute('aria-label', t('addToName'));
    $<HTMLElement>('.at-name', fresh).after(input);
    rows.push(fresh);
    st.input = input;
    const adds = newPages(null, makePages(st.items));
    for (const v of books()) {
      const have = adds.length - newPages(v as VirtualBook, adds).length,
        pages = fmt('addToPages', { n: v.pages.length });
      rows.push(row(v.id, ctx.title(v), v, have ? fmt('addToHave', { n: have }) + ' · ' + pages : pages));
    }
    st.ids = rows.map((r) => r.dataset.id ?? '');
    listEl.replaceChildren(...rows);
  }
  function paint(): void {
    if (!st) return;
    for (const r of listEl.children as HTMLCollectionOf<HTMLElement>) {
      const on = r.dataset.id === st.ids[st.sel];
      r.setAttribute('aria-selected', String(on));
      if (on) listEl.setAttribute('aria-activedescendant', r.id);
    }
    if (st.input) st.input.hidden = st.ids[st.sel] !== 'new';
    listEl.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  }
  function finish(v: Promise<Book | null> | null): void {
    const done = st?.done;
    if (!done || !st) return;
    st.done = null;
    done(v);
    if (dialog.open) dialog.close();
  }
  async function commit(book: Book | null, items: AddToItem[], at: AddToWhere, title = ''): Promise<Book | null> {
    const all = newPages(null, makePages(items)).length;
    if (items.length && !all) return null;
    const to = book ?? ctx.virtual.create({ title, items, where: at }),
      n = book ? ctx.virtual.append(book, items, at).length : all;
    if ((n || !book) && !(await ctx.virtual.saved(to))) return null;
    if (ctx.books.get(to.id) !== to) return null;
    last = to.id;
    lastWhere = at;
    if (all) say(fmt(!n ? 'addToNone' : n < all ? 'addToSome' : 'addToDone', { s: ctx.title(to), n, m: all - n }));
    return to;
  }
  function confirm(): void {
    if (!st?.done) return;
    const { items, where: at } = st,
      id = st.ids[st.sel],
      targets = ctx.virtual.list();
    if (id === 'new') {
      const taken = targets.map((v) => ctx.title(v));
      finish(commit(null, items, at, st.input?.value.trim() || freshTitle(st.title, taken)));
    } else {
      const book = targets.find((v) => v.id === id);
      finish(book ? commit(book, items, at) : null);
    }
  }
  const pick = (k: number): void => {
    if (!st) return;
    st.sel = Math.max(0, Math.min(st.ids.length - 1, k));
    paint();
  };
  listEl.addEventListener('click', (e) => {
    const target = e.target as Element | null,
      r = target?.closest<HTMLElement>('.at-item');
    if (!r || !st) return;
    pick(st.ids.indexOf(r.dataset.id ?? ''));
    if (r.dataset.id === 'new' && target !== st.input) st.input?.focus();
  });
  listEl.addEventListener('dblclick', (e) => {
    const target = e.target as Element | null;
    if (target?.closest('.at-item') && target !== st?.input) confirm();
  });
  ok.addEventListener('click', confirm);
  cancel.addEventListener('click', () => finish(null));
  $<HTMLElement>('[data-close]', dialog).addEventListener('click', () => finish(null));
  dialog.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (!st || e.isComposing) return;
    const target = e.target as Element | null;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      pick(st.sel + (e.key === 'ArrowDown' ? 1 : -1));
    } else if (e.key === 'Enter' && !e.repeat && !(target?.tagName === 'BUTTON' && target !== ok)) {
      e.preventDefault();
      confirm();
    }
  });
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    finish(null);
  });
  onClosed(dialog, () => finish(null));
  backdropClose(dialog, () => finish(null));
  const labels = (): void => {
    const adding = !st || st.items.length > 0,
      title = t(adding ? 'addToTitle' : 'addToPick');
    $('#addToHead', dialog).textContent = title;
    $('#addToWhereLabel', dialog).textContent = t('addToWhere');
    where.el.setAttribute('aria-label', t('addToWhere'));
    where.sync();
    cancel.textContent = t('cancel');
    ok.textContent = t(adding ? 'add' : 'confirmOk');
    listEl.setAttribute('aria-label', title);
    setLabel($<HTMLElement>('[data-close]', dialog), t('close'));
  };
  ctx.on('lang', labels);
  function ask(items: AddToItem[], title: string): Promise<Book | null> {
    closeCollect();
    finish(null);
    const taken = ctx.virtual.list().map((v) => ctx.title(v));
    const cur: AddToState = (st = {
      items,
      title: freshTitle(title, taken),
      where: lastWhere,
      sel: 0,
      ids: [],
      input: null,
      done: null,
    });
    labels();
    sum.textContent = summary(items);
    sum.hidden = !items.length;
    build();
    cur.sel = Math.max(0, last ? cur.ids.indexOf(last) : -1);
    return new Promise<Book | null>((resolve) => {
      cur.done = resolve;
      dialog.showModal();
      paint();
      listEl.focus();
    });
  }
  ctx.addTo = {
    open: (items, { title } = {}) =>
      items.length
        ? ask(items, title ?? (ctx.current ? ctx.title(ctx.current) : t('virtualName')))
        : Promise.resolve(null),
    pick: () => ask([], t('virtualName')),
    file(item) {
      const book = current();
      return book ? commit(book, [item], lastWhere) : ask([item], t('virtualName'));
    },
    label() {
      const book = current(),
        at = t(lastWhere === 'end' ? 'addToEnd' : 'addToStart');
      return book ? fmt('addToNow', { s: ctx.title(book), at }) : t('addToUnset');
    },
  };
}
