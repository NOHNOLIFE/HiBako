import type { Ctx } from '../types/ctx.ts';
import type { DetailRow, FileDetailTarget } from '../core/filedetail.ts';
import type { MediaPlayer } from '../media/types.ts';
import type { Row } from '../ui/form.ts';
import { extend } from '../core/lang.ts';
import { fileDetail } from '../core/filedetail.ts';
import { isLong } from '../core/imagecrop.ts';
import { t, title } from '../core/locale.ts';
import { make, say, setLabel } from '../ui/dom.ts';
import { detailDialog, detailLine, dropDialog, onClosed } from '../ui/dialog.ts';
import { iconAct } from '../ui/form.ts';
import type { KeyRow } from '../ui/keyrow.ts';
import { fileName } from '../ui/names.ts';
import { blank } from '../ui/pic.ts';
import { baseName } from './fileitem.ts';

extend({
  cbDetail: ['File details', '文件详情', 'ファイル詳細', '파일 상세'],
  cbNoFile: ['No current file', '没有当前文件', '現在のファイルがありません', '현재 파일 없음'],
  fcRead: ['Show in reader', '在阅读页显示', '閲覧画面で表示', '읽기 화면에서 보기'],
  fcNoCover: [
    'This file has no picture to use as a cover',
    '这个文件没有可作封面的画面',
    'このファイルには表紙にできる画像がありません',
    '이 파일에는 표지로 쓸 그림이 없습니다',
  ],
});

export interface FileCardHost {
  file(): FileDetailTarget | null;
  player?(): MediaPlayer | null;
  extra?(): DetailRow | null;
}
function preview(ctx: Ctx, cls: string, whole = false) {
  const el = make('span', cls);
  let slot = make('span'),
    size: [number, number] | null = null;
  function fit({ book, page }: FileDetailTarget): void {
    const [w, h] = size ?? [page.w ?? 0, page.h ?? 0],
      long = whole && isLong(w, h);
    el.style.setProperty('--ar', String(long ? w / h : 1 / ctx.pic.ratio(book, page)));
    if (long) el.dataset.long = h > w ? 'y' : 'x';
  }
  return {
    el,
    fit,
    draw(file: FileDetailTarget | null): void {
      ctx.pic.drop(slot);
      el.replaceChildren((slot = make('span')));
      size = null;
      if (!file) return blank(slot, 'txt');
      fit(file);
      ctx.pic.show(slot, file.book, file.page, {
        frame: whole ? 'whole' : undefined,
        ready(w, h) {
          if (w && h) size = [w, h];
          fit(file);
        },
      });
    },
    drop: () => ctx.pic.drop(slot),
  };
}
const details = (host: FileCardHost, file: FileDetailTarget): DetailRow[] =>
  fileDetail(file, { t, title: title(file.book), extra: host.extra?.() });

function showDetail(ctx: Ctx, host: FileCardHost): void {
  const file = host.file();
  if (!file) return;
  const art = preview(ctx, 'dt-art', true),
    { dialog, list, sync } = detailDialog('fileDetailTitle', 'file-detail', art.el);
  sync(t('cbDetail'));
  list.append(...details(host, file).flatMap(({ key, value }) => detailLine(t(key), value)));
  onClosed(dialog, () => {
    art.drop();
    dropDialog(dialog);
  });
  dialog.showModal();
  art.draw(file);
}

export function fileCard(ctx: Ctx, host: FileCardHost, keys: KeyRow): Record<'cover' | 'copy' | 'locate', Row> {
  const none = (): string | null => (host.file() ? null : t('cbNoFile'));
  const el = make('button', 'cb-file keep-pop'),
    art = preview(ctx, 'cb-file-art'),
    info = make('span', 'cb-file-info');
  el.dataset.id = 'currentFile';
  el.append(art.el, info);
  el.addEventListener('click', () => (none() ? say(none()!) : showDetail(ctx, host)));
  let shown: unknown, drawn: unknown;
  function sync(): void {
    const file = host.file(),
      rows = file ? details(host, file) : [],
      now = file ? file.book.id + '/' + file.page.name : '',
      meta = ['fdType', 'fdSize', 'fdDuration', 'fdPages', 'fdBytes']
        .flatMap((key) => rows.find((x) => x.key === key)?.value ?? [])
        .join(' · '),
      look = [now, meta, ctx.lang].join('|');
    if (look !== shown) {
      shown = look;
      const name = file ? baseName(file.page) : t('cbNoFile');
      info.replaceChildren(file ? fileName(file.page) : make('span', '', name), make('small', '', meta));
      el.setAttribute('aria-disabled', String(!file));
      setLabel(el, file ? t('cbDetail') + ' · ' + name : name);
    }
    if (now === drawn) return file ? art.fit(file) : undefined;
    drawn = now;
    art.draw(file);
  }
  keys.add({ id: 'currentFile', el, tier: 2, lead: true, sync });
  const player = () => host.player?.() ?? undefined,
    noArt = (): string | null =>
      none() ?? (player()?.state !== 'failed' && ctx.canSetCover(player()) ? null : t('fcNoCover'));
  return {
    cover: iconAct({
      icon: 'cover',
      label: () => t('coverHere'),
      click: () => ctx.actions.setCover?.(player()),
      why: noArt,
    }),
    copy: iconAct({
      icon: 'copy',
      label: () => t('cbCopy'),
      click: () => void ctx.actions.copyFile(player()),
      why: () => (player() ? noArt() : (none() ?? ctx.canCopyFile())),
    }),
    locate: iconAct({
      icon: 'locate',
      label: () => t('fcRead'),
      click: () => ctx.media.follow.locate(host.file()),
      why: none,
    }),
  };
}
