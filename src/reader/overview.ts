import type { Ctx } from '../types/ctx.ts';
import { extend } from '../core/lang.ts';
import { sideShell } from '../ui/listside.ts';
import { listSheet } from '../ui/listsheet.ts';
import { install as sheets } from '../ui/sheettools.ts';
import { install as bookSource } from './booksource.ts';

extend({
  pvThumbs: ['Content preview', '内容预览', '内容プレビュー', '콘텐츠 미리보기'],
  ovOpen: ['Full-screen preview (X)', '全屏预览（X）', '全画面プレビュー（X）', '전체 화면 미리보기 (X)'],
  smOvOpen: [
    'Full-screen shelf bookmarks (Shift+X)',
    '全屏书架书签（Shift+X）',
    '全画面の本棚しおり（Shift+X）',
    '전체 화면 책장 책갈피 (Shift+X)',
  ],
  ovPos: ['Page {n} / {m}', '第 {n} / {m} 页', '{n} / {m} ページ', '{n} / {m} 페이지'],
  ovFindPages: ['Search file names', '搜索文件名', 'ファイル名を検索', '파일 이름 검색'],
  ovFindMarks: [
    'Search titles, file names',
    '搜索作品名、文件名',
    '作品名・ファイル名を検索',
    '작품명, 파일 이름 검색',
  ],
  ovNoMatch: ['No matching items', '没有符合条件的项', '該当する項目はありません', '일치하는 항목 없음'],
  ovClear: ['Clear search', '清除搜索', '検索をクリア', '검색 지우기'],
});
export function install(ctx: Ctx): void {
  ctx.prefs.add('preview', false).add('width', 256);
  bookSource(ctx);
  sideShell(ctx, 'right', {
    id: 'preview',
    full: 'thumbs',
    widthPref: 'width',
    gesturePref: 'gestureRight',
    widthLabel: 'width',
    openLabel: 'ovOpen',
  });
  const kit = sheets(ctx);
  ctx.overview = {
    thumbs: listSheet(ctx, kit, { id: 'overview', page: 'thumbs', side: 'right' }),
    marks: listSheet(ctx, kit, { id: 'shelfOverview', page: 'marks', side: 'left' }),
  };
}
