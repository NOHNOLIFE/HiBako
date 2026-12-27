import { extend } from '../core/lang.ts';
import { t } from '../core/locale.ts';
import { icon, make, say, setLabel } from './dom.ts';

extend({
  sortAsc: ['ascending', '正序', '昇順', '오름차순'],
  sortDesc: ['descending', '反序', '降順', '내림차순'],
  byFile: ['Filename', '文件名', 'ファイル名', '파일명'],
  byTime: ['Modified', '修改时间', '更新日時', '수정일'],
  byTitle: ['Title', '书名', '書名', '책 이름'],
  byFolder: ['Folder time', '文件夹时间', 'フォルダー日時', '폴더 시간'],
  sortFew: [
    'Fewer than two items, nothing to sort',
    '不足两项，无需排序',
    '2 件未満のため、並べ替えは不要です',
    '항목이 두 개 미만이라 정렬할 필요가 없습니다',
  ],
});

const SORT_ICON: Record<string, string> = {
  nameAsc: 'sort-name-asc',
  nameDesc: 'sort-name-desc',
  timeAsc: 'sort-time-asc',
  timeDesc: 'sort-time-desc',
  folderOld: 'sort-time-asc',
  folderNew: 'sort-time-desc',
  addedOld: 'sort-added-asc',
  addedNew: 'sort-added-desc',
  shuffle: 'shuffle',
  default: 'sliders',
  shelf: 'library',
  pages: 'sort-pages',
};
export type SortLine<K extends string> = readonly [name: string, asc: K, desc?: K];
export const FILE_LINES = [
  ['byFile', 'nameAsc', 'nameDesc'],
  ['byTime', 'timeAsc', 'timeDesc'],
] as const;

export interface SortRows<K extends string> {
  el: HTMLElement;
  label(kind: K): string;
  sync(on?: K | null): void;
}
export function sortRows<K extends string>(
  lines: readonly SortLine<K>[],
  run: (kind: K) => unknown,
  why?: (kind: K) => string | null,
): SortRows<K> {
  const el = make('div', 'sort-rows');
  const keys = lines.flatMap(([name, asc, desc]) => {
    const row = make('div', 'sort-row');
    el.append(row);
    return (desc ? [asc, desc] : [asc]).map((kind) => {
      const b = make('button', 'sort-key'),
        text = kind === asc ? make('span', 'sort-name') : null;
      b.dataset.sort = kind;
      b.append(icon(SORT_ICON[kind] ?? 'sort'), ...(text ? [text] : []));
      b.addEventListener('click', () => {
        const reason = why?.(kind);
        if (reason) say(reason);
        else void run(kind);
      });
      row.append(b);
      return { b, text, kind, name, dir: desc && (kind === asc ? 'sortAsc' : 'sortDesc') };
    });
  });
  const label = ({ name, dir }: (typeof keys)[number]): string => t(name) + (dir ? ' · ' + t(dir) : '');
  return {
    el,
    label: (kind) => label(keys.find((k) => k.kind === kind)!),
    sync(on) {
      for (const k of keys) {
        const reason = why?.(k.kind);
        if (k.text) k.text.textContent = t(k.name);
        if (k.dir) setLabel(k.b, label(k));
        if (reason) k.b.dataset.tip = reason;
        else if (!k.dir) delete k.b.dataset.tip;
        k.b.setAttribute('aria-disabled', String(!!reason));
        if (on !== undefined) k.b.setAttribute('aria-pressed', String(k.kind === on));
      }
    },
  };
}

export function sortHead(): { el: HTMLElement; sync(scope: string, picking: boolean): void } {
  const el = make('div', 'bulk-head'),
    text = make('p');
  el.append(text);
  return {
    el,
    sync(scope, picking) {
      el.classList.toggle('picking', picking);
      text.textContent = t('shelfSort') + ' · ' + scope;
    },
  };
}
