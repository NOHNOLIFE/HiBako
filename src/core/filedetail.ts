import type { Book, Page, PageKind } from '../types/model.ts';
import { extend } from './lang.ts';
import { clock, extOf, fileOf, shownName } from './model.ts';
import { sizeText } from './exportplan.ts';

extend({
  fdName: ['Name', '名称', '名前', '이름'],
  fdFormat: ['Format', '格式', '形式', '형식'],
  fdType: ['Type', '类型', '種類', '유형'],
  fdSize: ['Dimensions', '尺寸', 'サイズ', '크기'],
  fdBytes: ['File size', '大小', 'ファイルサイズ', '파일 크기'],
  fdPath: ['Path', '路径', 'パス', '경로'],
  fdBook: ['Book', '所属书', '所属する本', '소속 책'],
  fdDuration: ['Duration', '时长', '長さ', '길이'],
});

export interface FileDetailTarget {
  page: Page;
  book: Book;
  kind: PageKind;
}
export interface DetailRow {
  key: string;
  value: string;
}
const KIND_KEYS: Record<PageKind, string> = {
  image: 'kindImage',
  video: 'kindVideo',
  audio: 'kindAudio',
  doc: 'kindDoc',
};

export function fileDetail(
  target: FileDetailTarget,
  opts: { title?: string; t?: (key: string) => string; extra?: DetailRow | null } = {},
): DetailRow[] {
  const { page, book, kind } = target,
    rows: DetailRow[] = [],
    add = (key: string, value: string | null | undefined): void => {
      if (value) rows.push({ key, value });
    };
  const path = shownName(page);
  add('fdName', path.slice(path.lastIndexOf('/') + 1));
  add('fdFormat', extOf(fileOf(page)).toUpperCase());
  add('fdType', opts.t ? opts.t(KIND_KEYS[kind]) : kind);
  add('fdSize', page.w && page.h ? page.w + ' × ' + page.h : '');
  add('fdBytes', page.size ? sizeText(page.size) : '');
  if (opts.extra) rows.push(opts.extra);
  if (path.includes('/')) add('fdPath', path);
  add('fdBook', opts.title ?? book.title);
  add('fdDuration', (kind === 'video' || kind === 'audio') && page.d && page.d > 0 ? clock(page.d) : '');
  return rows;
}
