import type { Book, Bookmark, ImageBookmark, MediaBookmark, Page, PageName, Seconds } from '../types/model.ts';
import type { MarkTarget } from '../core/markcommands.ts';
import type { Ctx } from '../types/ctx.ts';
import type { CropRect } from '../types/imagejob.ts';
import type { HerePos, MarkItem, MarkPos, MarkRef, MarksApi, OriginLook, TargetPos } from './types.ts';
import { extend } from '../core/lang.ts';
import { list, isMedia, key, pageMarks } from './list.ts';
import { install as names } from './names.ts';
import { install as tiles } from './tile.ts';
import type { TileLook } from './tile.ts';
import type { CueWhere } from '../ui/cue.ts';
import type { MarkGroup } from './source.ts';
import type { ListSource } from '../types/panes.ts';
import { install as rename } from './rename.ts';
import { install as snaps } from './snap.ts';
import { install as panel } from './panel.ts';
import { install as actions } from './actions.ts';
import { install as origin } from './origin.ts';
import { install as source } from './source.ts';
import { install as playerMarks } from '../media/marks.ts';

export interface MediaPlayer {
  book: Book;
  page: Page;
  kind: 'video' | 'audio';
  state: string;
  el: HTMLMediaElement;
  marks?: { _sig: string | null };
}
export interface ThumbView {
  url: string;
  w: number;
  h: number;
}
export type MarkTileEl = HTMLElement & {
  _cur?: boolean;
  _tk?: string;
  _target?: MarkTarget;
  _text?: string;
  _inFile?: boolean;
};
export interface TileItemInfo {
  item: MarkTileEl;
  book: Book | undefined;
  bm: Bookmark | undefined;
  id: string | undefined;
  gone: boolean;
}
export interface LastJump extends MarkTarget {
  top: number;
  t: Seconds | null;
}
export type CropAt = Pick<HerePos, 'i' | 'f' | 'x' | 'h'>;
export type Settled = (th?: ThumbView | null) => void;
export interface MarksShared {
  thumbed(keys: string[]): void;
  where(book: Book, x: MarkItem): string;
  name(book: Book | null | undefined, bm: Bookmark | null | undefined): string;
  fresh(book: Book, pageName: PageName): string;
  fallback(book: Book, bm: Bookmark): string;
  tile(book: Book, x: MarkItem, look?: TileLook): MarkTileEl;
  tileSig(book: Book, x: MarkItem): string;
  syncTile(item: HTMLElement, book: Book, x: MarkItem, withBook?: boolean): void;
  face(tile: HTMLElement, book: Book, x: MarkItem, profile?: 'lite' | 'full', sized?: Settled): void;
  itemOf(el: Element | null | undefined): TileItemInfo | null;
  shape(): number;
  shown(book: Book): readonly MarkItem[];
  editItem(item: HTMLElement): void;
  openNew(target: MarkTarget): { kind: 'window'; run(): void } | null;
  snap(book: Book, bm: ImageBookmark, page: Page, p: HerePos): Promise<void>;
  shoot(book: Book, bm: MediaBookmark, player: MediaPlayer): Promise<void>;
  cropAt(page: Page, p: CropAt): CropRect | null;
  dropThumb(k: string): Promise<void>;
  paint(holder: HTMLElement, book: Book, x: MarkItem, settled?: Settled): void;
  release(el: HTMLElement): void;
  one: ListSource<MarkItem, MarkGroup>;
  close(): void;
  aim: TargetPos | null;
  aimAt(e?: MouseEvent): CueWhere | null;
  spotHere(player?: MediaPlayer): CueWhere | null;
  spotFile: MarksApi['spotFile'];
  last: LastJump | null;
  goTo(book: Book, x: MarkItem): void;
  add(player?: MediaPlayer): Promise<boolean>;
  markRange(player?: MediaPlayer): Promise<boolean> | undefined;
  target(player?: MediaPlayer): TargetPos | null;
  here(): HerePos | null;
  seat(i: number, m: MarkPos | Bookmark): number;
  starts(): number[] | null;
  drop(target: MarkTarget): Promise<boolean>;
  changed(book: Book): void;
  nearest(order?: () => Book[]): MarkRef | null;
  cancel(): void;
  originLook(book: Book | null | undefined, page: Page): OriginLook;
  showOrigin(book: Book | null | undefined, page: Page, player?: MediaPlayer): boolean;
  shelfBooks(): Book[];
  emptyKey(bookOnly?: boolean): string;
  pinned(): boolean;
  playing: MarksApi['playing'];
  drawPlayer(p: MediaPlayer): void;
  drawBar: MarksApi['drawBar'];
  attachPlayer(player: unknown): void;
}

extend({
  smResults: ['Results', '筛选结果', '絞り込み', '필터 결과'],
  smBook: ['Book', '本书', 'この本', '현재 책'],
  smShelf: ['Shelf', '全书架', '本棚全体', '전체 책장'],
  bmAdd: ['Add bookmark', '添加书签', 'しおりを追加', '책갈피 추가'],
  bmNone: [
    'No bookmarks yet — hold F or \\ to add one',
    '还没有书签，长按 F 或 \\ 添加',
    'しおりはまだありません。F か \\ を長押しで追加',
    '아직 책갈피가 없습니다. F 또는 \\를 길게 눌러 추가하세요',
  ],
  bmAllGone: [
    'The bookmarked files no longer exist',
    '书签所在的文件都已不存在',
    'しおりのファイルが見つかりません',
    '책갈피한 파일이 더 이상 없습니다',
  ],
  bmAdded: ['Bookmark added', '已添加书签', 'しおりを追加しました', '책갈피를 추가했습니다'],
  bmExists: [
    'There is already a bookmark here',
    '这里已有书签',
    'ここにはすでにしおりがあります',
    '여기에 이미 책갈피가 있습니다',
  ],
  bmKeep: ['Keep holding to add a bookmark', '继续按住添加书签', '押し続けるとしおりを追加', '계속 누르면 책갈피 추가'],
  bmN: ['Bookmark {n} / {m}', '书签 {n} / {m}', 'しおり {n} / {m}', '책갈피 {n} / {m}'],
  bmWrap: [
    'Back to the first bookmark',
    '已回到第一个书签',
    '最初のしおりに戻りました',
    '첫 번째 책갈피로 돌아왔습니다',
  ],
  bmWrapBack: [
    'Back to the last bookmark',
    '已回到最后一个书签',
    '最後のしおりに戻りました',
    '마지막 책갈피로 돌아왔습니다',
  ],
  bmPage: ['Page {n}', '第 {n} 页', '{n} ページ目', '{n}페이지'],
  bmGone: ['File missing', '文件已不存在', 'ファイルなし', '파일 없음'],
  bmDelete: ['Delete bookmark', '删除书签', 'しおりを削除', '책갈피 삭제'],
  bmCount: ['{n} bookmarks', '{n} 个书签', 'しおり {n} 件', '책갈피 {n}개'],
  smFile: ['Current file', '当前文件', '現在のファイル', '현재 파일'],
  smNow: ['Current', '当前', '現在', '현재'],
  smList: ['List', '列表', 'リスト', '목록'],
  smListEmpty: [
    'No bookmarks in this list yet',
    '当前列表里还没有书签',
    'このリストにしおりはまだありません',
    '이 목록에는 아직 책갈피가 없습니다',
  ],
  bmDocDelete: [
    'Bookmarks inside this document: {n}. Deleting removes them too.',
    '这个文档内有 {n} 个书签，删除后会一并删除。',
    'この文書には {n} 件のしおりがあります。削除するとまとめて消えます。',
    '이 문서 안에 책갈피 {n}개가 있습니다. 삭제하면 함께 지워집니다.',
  ],
  rangeKeep: ['Keep holding to add a range', '继续按住，范围收藏', '押し続けると範囲を追加', '계속 누르면 범위 추가'],
  bmAllHidden: [
    'The bookmarks are all in hidden files',
    '书签都在被隐藏的文件里',
    'しおりはすべて非表示のファイルにあります',
    '책갈피가 모두 숨겨진 파일에 있습니다',
  ],
  smEmpty: [
    'No bookmarks in the current list yet — hold F or \\ while reading to add one',
    '当前列表里还没有书签，阅读时长按 F 或 \\ 添加',
    '現在のリストにしおりはまだありません。読書中に F か \\ を長押しで追加',
    '현재 목록에 아직 책갈피가 없습니다. 읽는 중에 F 또는 \\를 길게 눌러 추가하세요',
  ],
  smFiltered: [
    'No bookmarks in the current shelf filter results — clear or change the filters',
    '当前书架筛选结果中没有书签，可清除或更换筛选条件',
    '本棚の絞り込み結果にしおりはありません。絞り込みを解除するか変更してください',
    '현재 책장 필터 결과에 책갈피가 없습니다. 필터를 지우거나 바꿔 보세요',
  ],
  smWidth: ['Bookmark list width', '书签列表宽度', 'しおり一覧の幅', '책갈피 목록 너비'],
});
export function install(ctx: Ctx): void {
  const S = {} as MarksShared;
  names(ctx, S);
  tiles(ctx, S);
  rename(ctx, S);
  snaps(ctx, S);
  actions(ctx, S);
  origin(ctx, S);
  ctx.on('select', () => {
    S.cancel();
    S.close();
    if (S.last?.book !== ctx.current) S.last = null;
    ctx.lists.changed('left');
    ctx.lists.changed('left', 'show');
  });
  ctx.on('lang', () => {
    for (const p of ctx.player.list() as MediaPlayer[]) {
      if (p.marks) p.marks._sig = null;
      S.drawPlayer(p);
    }
  });
  S.thumbed = (keys) => {
    const set = new Set(keys.filter((k) => k.includes(':bm:')));
    if (!set.size) return;
    ctx.lists.changed('left', { keys: set });
  };
  ctx.on('thumbs', (keys) => S.thumbed(keys));

  source(ctx, S);
  panel(ctx, S);
  playerMarks(ctx, S);
  ctx.marks = {
    list,
    pages: pageMarks,
    thumbKey: key,
    isMedia,
    face: S.face,
    shape: S.shape,
    nearest: () => S.nearest(S.shelfBooks),
    drawBar: (...a) => S.drawBar(...a),
    playing: S.playing,
    attachPlayer: (player) => S.attachPlayer(player),
    where: S.where,
    name: S.name,
    changed: S.changed,
    add: (player) => S.add(player as MediaPlayer | undefined),
    markRange: (player) => S.markRange(player as MediaPlayer | undefined),
    target: (player) => S.target(player as MediaPlayer | undefined),
    spotHere: (player) => S.spotHere(player as MediaPlayer | undefined),
    spotFile: S.spotFile,
    here: () => S.here(),
    seat: (i, pos) => S.seat(i, pos),
    starts: () => !!S.starts(),
    originLook: (book, page) => S.originLook(book, page),
    showOrigin: (book, page, player) => S.showOrigin(book, page, player as MediaPlayer | undefined),
  };
}
