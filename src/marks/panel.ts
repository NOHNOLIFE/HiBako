import type { Ctx } from '../types/ctx.ts';
import type { FileRef, ListSource } from '../types/panes.ts';
import type { MarksShared, MediaPlayer } from './bookmarks.ts';
import { extend } from '../core/lang.ts';
import { t } from '../core/locale.ts';
import { markPanel } from '../ui/floatpanel.ts';
import type { PanelKey } from '../ui/floatpanel.ts';
import { collectKey } from './collect.ts';

extend({
  videoArtOff: [
    'This file is not a video',
    '当前文件不是视频',
    'このファイルは動画ではありません',
    '이 파일은 동영상이 아닙니다',
  ],
});

export function mediaKeys(ctx: Ctx, file: () => FileRef | null, player: () => MediaPlayer | undefined): PanelKey[] {
  return [
    {
      id: 'menuMark',
      icon: 'bookmark',
      label: () => t('bmAdd'),
      hint: () => t('hkHold') + ' F / \\',
      main: true,
      run: () => ctx.marks.add(player()),
    },
    collectKey(ctx, { file, range: () => ctx.marks.markRange(player()) }),
    {
      id: 'cover',
      icon: 'cover',
      label: () => t('coverHere'),
      why: () => (ctx.canSetCover(player()) ? null : t('fcNoCover')),
      run: () => ctx.actions.setCover!(player()),
    },
    {
      id: 'videoArt',
      icon: 'video-art',
      label: () => t('videoArtHere'),
      hidden: () => player()?.kind === 'audio',
      why: () => (ctx.canSetVideoArt?.(player()) ? null : t('videoArtOff')),
      run: () => ctx.actions.setVideoArt!(player()),
    },
  ];
}
export function install(ctx: Ctx, S: MarksShared): void {
  const { main } = ctx;
  let file: FileRef | null = null;
  const menu = markPanel({
    ctx,
    content: main,
    source: S.one as ListSource,
    keys: mediaKeys(
      ctx,
      () => file,
      () => undefined,
    ),
    closed() {
      S.aim = null;
      main.focus();
    },
  });
  function open(e?: MouseEvent): void {
    if (!ctx.current) return;
    const where = S.aimAt(e);
    file = S.aim ? { book: ctx.current, page: ctx.current.pages[S.aim.i] } : ctx.media.focus();
    menu.open(e?.clientX, e?.clientY, where);
  }
  main.addEventListener('contextmenu', (e) => {
    if (!ctx.current) return;
    e.preventDefault();
    open(e);
  });
  ctx.actions.bookmarks = () => (menu.isOpen ? menu.close() : open());
  S.close = menu.close;
}
