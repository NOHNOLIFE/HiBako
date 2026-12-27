import { importQueue } from '../core/importqueue.ts';
import type { ImportEnd, ImportJob } from '../core/importqueue.ts';
import { fsOf } from '../core/handles.ts';
import { t, fmt } from '../core/locale.ts';
import { make, icon, iconButton, setLabel, say, fade, showing } from '../ui/dom.ts';
import { noticeHost, raiseNotices } from '../ui/noticelayer.ts';
import { sameBatch } from './addlist.ts';
import type { AddItem } from './addlist.ts';
import { extend } from '../core/lang.ts';

extend({
  impRunning: ['Importing…', '正在导入…', '読み込み中…', '가져오는 중…'],
  impReading: ['Reading the file list…', '正在读取文件列表…', 'ファイル一覧を読み込み中…', '파일 목록을 읽는 중…'],
  impCount: [
    'Scanned {folders} folders · {files} files',
    '已扫描 {folders} 个文件夹 · {files} 个文件',
    'フォルダー {folders} 個 · ファイル {files} 個を走査',
    '폴더 {folders}개 · 파일 {files}개 확인',
  ],
  impFiles: ['Scanned {files} files', '已扫描 {files} 个文件', 'ファイル {files} 個を走査', '파일 {files}개 확인'],
  impSaving: ['Saving…', '正在保存…', '保存中…', '저장 중…'],
  impBooks: ['{n} imported', '已导入 {n} 本', '{n} 冊を読み込み済み', '{n}권 가져옴'],
  impEmpty: ['No usable content found', '没找到有效内容', '有効な内容が見つかりません', '유효한 내용이 없습니다'],
  impEmptyN: [
    '{n} batches had no usable content',
    '有 {n} 批没找到有效内容',
    '{n} 件は有効な内容がありません',
    '{n}건은 유효한 내용이 없습니다',
  ],
  impWaiting: ['{n} more waiting', '另有 {n} 批等待', 'ほか {n} 件が待機中', '{n}건 대기 중'],
  impIssues: [
    'Problems during import',
    '导入时遇到问题',
    '読み込みで問題がありました',
    '가져오는 중 문제가 발생했습니다',
  ],
  impStop: ['Stop', '停止', '中止', '중지'],
  impStopping: ['Stopping…', '正在停止…', '中止しています…', '중지하는 중…'],
  impStopped: ['Import stopped', '已停止导入', '読み込みを中止しました', '가져오기를 중지했습니다'],
  impDone: ['Import finished', '导入结束', '読み込みが終わりました', '가져오기가 끝났습니다'],
  impSame: [
    'This is already being imported',
    '这批内容已在导入中',
    'この内容はすでに読み込み中です',
    '이미 가져오는 중인 항목입니다',
  ],
});

const LINGER = 1800,
  LINGER_EMPTY = 3800,
  REFRESH = 100;
let bar: HTMLElement | null = null,
  head: HTMLElement,
  count: HTMLElement,
  sub: HTMLElement,
  stopBtn: HTMLButtonElement,
  drawTimer = 0,
  hideTimer = 0,
  active = false;

function build(): HTMLElement {
  const el = make('div', 'import-bar surf'),
    mark = make('span', 'ib-mark'),
    text = make('div', 'ib-text');
  el.id = 'importBar';
  el.hidden = true;
  const ring = make('span', 'mv-spin-ring');
  ring.setAttribute('aria-hidden', 'true');
  const ok = icon('check'),
    warn = icon('alert');
  ok.classList.add('ib-ok');
  warn.classList.add('ib-warn');
  mark.append(ring, ok, warn);
  head = make('strong', 'ib-title');
  head.setAttribute('role', 'status');
  count = make('span', 'ib-count');
  sub = make('span', 'ib-sub');
  stopBtn = make('button', 'ib-stop') as HTMLButtonElement;
  stopBtn.type = 'button';
  stopBtn.onclick = () => {
    queue.stop();
    draw();
  };
  const line = make('div', 'ib-line');
  line.append(head, count);
  text.append(line, sub);
  el.append(mark, text, stopBtn);
  noticeHost().append(el);
  return el;
}
const setText = (el: HTMLElement, value: string): void => {
  if (el.textContent !== value) el.textContent = value;
};
function draw(): void {
  clearTimeout(drawTimer);
  drawTimer = 0;
  if (!bar || !active) return;
  const s = queue.state();
  setText(head, t(s.stopping ? 'impStopping' : 'impRunning'));
  setText(count, fmt('impBooks', { n: s.books.toLocaleString() }));
  const detail = s.saving
    ? t('impSaving')
    : s.folders || s.files
      ? fmt(s.folders ? 'impCount' : 'impFiles', {
          folders: s.folders.toLocaleString(),
          files: s.files.toLocaleString(),
        })
      : t('impReading');
  setText(sub, s.waiting ? detail + ' · ' + fmt('impWaiting', { n: s.waiting }) : detail);
  setText(stopBtn, t('impStop'));
  stopBtn.disabled = !s.stoppable;
}
function changed(): void {
  if (!active) {
    active = true;
    clearTimeout(hideTimer);
    bar ??= build();
    bar.classList.remove('done', 'empty');
    fade(bar, true);
    raiseNotices();
    draw();
  } else if (!drawTimer) drawTimer = setTimeout(draw, REFRESH);
}
function done({ books, empty, stopped }: ImportEnd): void {
  active = false;
  clearTimeout(drawTimer);
  drawTimer = 0;
  if (!bar) return;
  const added = books ? fmt('impBooks', { n: books }) : '',
    nothing = !books && !!empty && !stopped;
  bar.classList.add('done');
  setText(head, stopped ? t('impStopped') : nothing ? t('impEmpty') : added || t('impDone'));
  setText(count, '');
  setText(sub, stopped ? added : books && empty ? fmt('impEmptyN', { n: empty }) : '');
  bar.classList.toggle('empty', nothing);
  const el = bar;
  hideTimer = setTimeout(() => fade(el, false), nothing ? LINGER_EMPTY : LINGER);
}

let card: HTMLElement | null = null,
  cardTitle: HTMLElement,
  cardList: HTMLElement,
  cardClose: HTMLButtonElement;
function buildCard(): HTMLElement {
  const el = make('div', 'import-issues surf'),
    top = make('div', 'ii-head');
  el.id = 'importIssues';
  el.hidden = true;
  el.setAttribute('role', 'alert');
  cardTitle = make('strong');
  cardClose = iconButton('close', '', () => fade(el, false)) as HTMLButtonElement;
  cardList = make('ul', 'ii-list');
  cardList.dataset.nodrag = '';
  top.append(icon('alert'), cardTitle, cardClose);
  el.append(top, cardList);
  noticeHost().append(el);
  return el;
}
export function reportImportProblems(problems: readonly string[]): void {
  if (!problems.length) return;
  card ??= buildCard();
  if (!showing(card)) cardList.replaceChildren();
  for (const text of problems)
    if (![...cardList.children].some((li) => li.textContent === text)) cardList.append(make('li', '', text));
  cardTitle.textContent = t('impIssues');
  setLabel(cardClose, t('close'));
  fade(card, true);
  raiseNotices();
}

const queue = importQueue<readonly AddItem[]>({
  fs: () => fsOf(),
  same: sameBatch,
  changed,
  duplicate: () => say(t('impSame')),
  done,
});
export const enqueueImport = (
  how: string,
  items: readonly AddItem[] | Promise<readonly AddItem[]>,
  run: (items: readonly AddItem[], job: ImportJob) => Promise<number>,
): Promise<void> =>
  queue.push(how, items, run).catch((e: unknown) => {
    console.warn(e);
    reportImportProblems([t('failed')]);
  });
