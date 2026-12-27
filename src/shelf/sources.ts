import type { Ctx } from '../types/ctx.ts';
import type { FolderBook, Source } from '../types/model.ts';
import type { ShelfState } from './state.ts';
import type { SourceRow } from '../core/bookhib.ts';
import { sourceRows } from '../core/bookhib.ts';
import { planRefs } from '../core/bookremoval.ts';
import { state } from '../core/bookstate.ts';
import { books } from '../core/books.ts';
import { emit } from '../core/events.ts';
import { extend } from '../core/lang.ts';
import { LibraryError } from '../core/library.ts';
import { fmt, t, title } from '../core/locale.ts';
import { withoutSources } from '../core/shape.ts';
import { allPages, keyOf } from '../core/sources.ts';
import { goneSources, sourceState } from '../core/status.ts';
import { confirm } from '../ui/confirm.ts';
import { backdropClose, dialogHeader, onClosed } from '../ui/dialog.ts';
import { copy, icon, iconButton, make, safe, say, setLabel } from '../ui/dom.ts';
import { dropInto } from './drop.ts';
import { addSources } from './import.ts';
import { choose } from './pick.ts';
import { recheck } from './refresh.ts';
import { folder, saveDraft } from './relink.ts';

extend({
  srcEdit: ['Edit sources', '编辑来源', 'ソースを編集', '소스 편집'],
  srcOf: ['Edit sources · {name}', '编辑来源 · {name}', 'ソースを編集 · {name}', '소스 편집 · {name}'],
  srcGone: ['Not found', '找不到', '見つかりません', '찾을 수 없음'],
  srcAsk: ['Needs permission', '需要授权', '許可が必要', '권한 필요'],
  srcCopy: ['Copy path', '复制路径', 'パスをコピー', '경로 복사'],
  srcFolder: ['Add folder', '添加文件夹', 'フォルダーを追加', '폴더 추가'],
  srcPack: ['Add archive', '添加压缩包', '圧縮ファイルを追加', '압축 파일 추가'],
  srcNote: [
    'Books with several sources can’t save data with the book; if it’s on, it will be turned off. Consider putting the files into one folder or archive before adding them.',
    '多来源的书不能用随书存档，已开启的会停用。建议先把文件整理进同一个文件夹或压缩包，再添加。',
    'ソースが複数ある本では「本と一緒に保存」を使えず、オンの場合は停止します。先にファイルを 1 つのフォルダーか圧縮ファイルにまとめてから追加するのがおすすめです。',
    '소스가 여러 개인 책은 책과 함께 저장을 쓸 수 없으며, 켜져 있으면 꺼집니다. 먼저 파일을 폴더나 압축 파일 하나로 정리한 뒤 추가하는 것이 좋습니다.',
  ],
  srcInto: ['Add to book', '追加到这本书', '本に追加', '책에 추가'],
  srcLast: [
    'This is the only source. To drop it, delete the book instead',
    '这是唯一的来源，不需要时请直接删除这本书',
    '唯一のソースです。不要な場合は本ごと削除してください',
    '유일한 소스입니다. 필요 없으면 책을 삭제하세요',
  ],
  srcClean: ['Clean up missing', '清理缺失', '見つからないものを整理', '없는 항목 정리'],
  srcAskDrop: ['Delete this source?', '删除这个来源？', 'このソースを削除しますか？', '이 소스를 삭제할까요?'],
  srcAskClean: [
    'Clean up {n} missing sources?',
    '清理 {n} 个缺失来源？',
    '見つからないソース {n} 個を整理しますか？',
    '찾을 수 없는 소스 {n}개를 정리할까요?',
  ],
  srcLoses: [
    'Also deleted: {list}. This cannot be undone.',
    '会一并删除：{list}，无法撤销。',
    '同時に削除：{list}。元に戻せません。',
    '함께 삭제: {list}. 되돌릴 수 없습니다.',
  ],
  srcPages: ['records of {n} pages', '{n} 页的记录', '{n} ページ分の記録', '{n}페이지의 기록'],
  srcMarks: ['{n} bookmarks', '{n} 个书签', 'しおり {n} 件', '책갈피 {n}개'],
  srcRefs: [
    '{n} pages used in collections',
    '收藏夹引用的 {n} 页',
    'コレクションで使用中の {n} ページ',
    '컬렉션에서 쓰는 {n}페이지',
  ],
  srcSafe: [
    'Files on your computer are not affected.',
    '电脑里的文件不受影响。',
    'パソコン内のファイルには影響しません。',
    '컴퓨터의 파일에는 영향이 없습니다.',
  ],
  srcDrive: [
    'If a drive is just disconnected, reconnect it and try again.',
    '如果只是硬盘没接上，请先接上再试。',
    'ドライブが外れているだけなら、接続してからやり直してください。',
    '드라이브가 분리된 것뿐이라면 연결한 뒤 다시 시도하세요.',
  ],
  srcMore: ['{n} more', '还有 {n} 个', '他 {n} 個', '{n}개 더'],
});
const NAMES_MAX = 5;

export function sourceKey({ path, pack, state }: SourceRow): HTMLButtonElement {
  const el = make('button', 'bd-copy' + (state === 'gone' ? ' is-gone' : '')),
    cut = path.lastIndexOf('/') + 1;
  el.dataset.tip = [state && t(state === 'gone' ? 'srcGone' : 'srcAsk'), t('srcCopy'), path].filter(Boolean).join('\n');
  el.append(icon(pack ? 'pack' : 'folder'));
  if (cut) el.append(make('span', 'bd-dir', path.slice(0, cut)));
  el.append(make('span', 'bd-file', path.slice(cut)));
  el.onclick = safe(() => copy(path));
  return el;
}

async function drop(ctx: Ctx, id: string, row?: SourceRow): Promise<void> {
  const gone = !row || row.state === 'gone';
  const before = folder(books.get(id));
  if (gone && before) await recheck([before]);
  const book = folder(books.get(id));
  if (!book) return;
  const missing = (s: Source) => !gone || sourceState(book, s) === 'gone',
    targets = row ? row.sources.filter((s) => book.sources.includes(s) && missing(s)) : goneSources(book);
  if (!targets.length) return;
  if (targets.length === book.sources.length) return say(t('srcLast'));
  const keys = new Set(targets.map((s) => s.key)),
    { removed } = withoutSources(book, keys),
    refs = planRefs(
      books.values(),
      (ref) => ref.book === book.id && removed.has(ref.page),
      (b) => state(b).base?.instance,
    ),
    names = sourceRows(book)
      .filter((r) => r.sources.some((s) => targets.includes(s)))
      .map((r) => r.path),
    count = (key: string, n: number) => (n > 0 ? [fmt(key, { n })] : []),
    loses = [
      ...count('srcPages', removed.size),
      ...count('srcMarks', book.bookmarks.filter((m) => removed.has(m.page)).length),
      ...count(
        'srcRefs',
        [...refs.values()].reduce((n, x) => n + x.pages.size, 0),
      ),
    ];
  const message = [
    row ? t('srcAskDrop') : fmt('srcAskClean', { n: names.length }),
    ...names.slice(0, NAMES_MAX),
    ...count('srcMore', names.length - NAMES_MAX),
    '',
    ...(loses.length ? [fmt('srcLoses', { list: loses.join(t('packImportSep')) })] : []),
    t('srcSafe'),
    ...(gone ? [t('srcDrive')] : []),
  ].join('\n');
  if (!(await confirm(message, { ok: t(row ? 'remove' : 'srcClean'), danger: true }))) return;
  await saveDraft(book, () => {
    if (targets.some((s) => !book.sources.includes(s) || !missing(s))) throw new LibraryError('conflict');
    return { ...withoutSources(book, keys), thumbs: [], refs };
  });
  ctx.media.queue.remap(book.id, removed);
  ctx.redrawShelf();
  emit('books');
}

export function install(ctx: Ctx, S: ShelfState): void {
  const dialog = make('dialog', 'src-edit'),
    { head, sync } = dialogHeader({ id: 'srcTitle', onClose: () => dialog.close() }),
    cover = make('span', 'src-cover'),
    list = make('div', 'src-list scroll-grid'),
    more = make('div', 'add-more'),
    note = make('p', 'src-note'),
    clean = make('button', 'src-clean danger');
  let id: string | null = null;
  const live = (): FolderBook | undefined => (id ? folder(books.get(id)) : undefined);
  const button = (name: string, kind: 'folder' | 'pack') => {
    const el = make('button');
    el.append(icon(name), make('span'));
    el.onclick = safe(async () => {
      const to = id,
        items = await choose(kind);
      if (to && items.length) await addSources(to, items);
    });
    return el;
  };
  const addFolder = button('folder-plus', 'folder'),
    addPack = button('pack', 'pack');
  clean.onclick = safe(() => (id ? drop(ctx, id) : undefined));
  dialog.setAttribute('aria-labelledby', 'srcTitle');
  head.prepend(cover);
  more.append(addFolder, addPack, clean);
  dialog.append(head, list, more, note);
  document.body.append(dialog);
  backdropClose(dialog);
  onClosed(dialog, () => {
    id = null;
    dropInto(null);
  });

  function line(b: FolderBook, row: SourceRow, pages: Map<string, number>, only: boolean): HTMLElement {
    const el = make('div', 'src-row'),
      keys = make('div', 'btn-group src-acts'),
      del = iconButton('trash', t('remove'), () => (only ? say(t('srcLast')) : drop(ctx, b.id, row)));
    if (only) {
      setLabel(del, t('srcLast'));
      del.setAttribute('aria-disabled', 'true');
    }
    if (row.state) keys.append(iconButton('link', t('restore'), () => S.restoreOne(b)));
    keys.append(del);
    el.append(sourceKey(row));
    if (row.state) el.append(make('span', 'flag is-warn', t(row.state === 'gone' ? 'srcGone' : 'srcAsk')));
    const n = row.sources.reduce((sum, s) => sum + (pages.get(s.key) ?? 0), 0);
    el.append(make('span', 'src-n', n + ' ' + t('pages')), keys);
    return el;
  }
  function render(): void {
    const b = live();
    if (!b) return dialog.close();
    const rows = sourceRows(b),
      gone = goneSources(b).length,
      pages = new Map<string, number>();
    for (const p of allPages(b)) pages.set(keyOf(p), (pages.get(keyOf(p)) ?? 0) + 1);
    sync(fmt('srcOf', { name: title(b) }));
    list.replaceChildren(...rows.map((r) => line(b, r, pages, rows.length === 1)));
    addFolder.lastChild!.textContent = t('srcFolder');
    addPack.lastChild!.textContent = t('srcPack');
    clean.textContent = t('srcClean') + ' ' + gone;
    clean.hidden = !gone;
    note.textContent = t('srcNote');
  }

  S.editSources = (b) => {
    if (!folder(b)) return;
    id = b.id;
    ctx.pic.show(cover, b);
    dropInto({
      book() {
        const el = make('div', 'src-into'),
          x = live();
        el.append(cover.cloneNode(true), make('span', '', x && title(x)));
        return el;
      },
      text: (only) => t(only ? 'srcOnly' : 'srcInto'),
      take: (items, odd) => (id ? addSources(id, items, odd) : undefined),
    });
    render();
    if (!dialog.open) dialog.showModal();
  };
  S.onEscape(() => {
    if (!dialog.open) return false;
    dialog.close();
    return true;
  });
  for (const ev of ['books', 'lang', 'synced'] as const)
    ctx.on(ev, () => {
      if (dialog.open) render();
    });
}
