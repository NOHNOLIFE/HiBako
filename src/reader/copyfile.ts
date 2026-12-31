import type { Ctx } from '../types/ctx.ts';
import type { Book, Page } from '../types/model.ts';
import type { MediaPlayer } from '../media/types.ts';
import { t, fmt } from '../core/locale.ts';
import { extend } from '../core/lang.ts';
import { COPY_MAX_BYTES, copyBlock, copyFailKey, copyTooBig } from '../core/copyfile.ts';
import { sizeText } from '../core/exportplan.ts';
import { make, say } from '../ui/dom.ts';
import { raiseNotices, noticeHost } from '../ui/noticelayer.ts';
import { spinner } from '../ui/spinner.ts';
import { withMedia } from '../core/medialease.ts';
import { embeddedPicture } from '../media/audioprobe.ts';
import { convertImage, imageBlob } from './shrink.ts';
import { limits } from './limits.ts';

extend({
  cfNone: ['No current file', '没有当前文件', '現在のファイルがありません', '현재 파일이 없습니다'],
  cfMedia: [
    'Media files cannot be copied',
    '媒体不能复制',
    'メディアはコピーできません',
    '미디어는 복사할 수 없습니다',
  ],
  cfDoc: [
    'Copy text from the text reader on document pages',
    '文档页请在文本阅读器中复制文本',
    '文書ページはテキストリーダーでテキストをコピーしてください',
    '문서 쪽은 텍스트 리더에서 텍스트를 복사하세요',
  ],
  cfClip: [
    'This browser cannot copy images to the clipboard',
    '此浏览器不支持复制图片到剪贴板',
    'このブラウザーは画像をクリップボードにコピーできません',
    '이 브라우저는 이미지를 클립보드에 복사할 수 없습니다',
  ],
  cfDone: ['Image copied', '已复制图片', '画像をコピーしました', '이미지를 복사했습니다'],
  cfScaled: [
    'Image copied, scaled down to {w} × {h}',
    '已复制图片，已缩小至 {w} × {h}',
    '画像をコピーしました（{w} × {h} に縮小）',
    '이미지를 복사했습니다({w} × {h}로 축소)',
  ],
  cfBusy: ['Copying image', '正在复制图片', '画像をコピー中', '이미지 복사 중'],
  cfBig: [
    'the image is too large (over {size})',
    '图片过大（超过 {size}）',
    '画像が大きすぎます（{size} 超）',
    '이미지가 너무 큽니다({size} 초과)',
  ],
  cfFail: ['Copy failed: {why}', '复制失败：{why}', 'コピーに失敗しました：{why}', '복사 실패: {why}'],
  cfPerm: [
    'the browser did not allow writing to the clipboard',
    '浏览器不允许写入剪贴板',
    'ブラウザーがクリップボードへの書き込みを許可しませんでした',
    '브라우저가 클립보드 쓰기를 허용하지 않았습니다',
  ],
  cfGone: [
    'the original file cannot be read',
    '读不到原文件',
    '元のファイルを読み込めません',
    '원본 파일을 읽을 수 없습니다',
  ],
  cfConvert: ['image conversion failed', '图片转换失败', '画像の変換に失敗しました', '이미지를 변환하지 못했습니다'],
  cfDecode: [
    'the image cannot be decoded',
    '图片无法解码',
    '画像をデコードできません',
    '이미지를 디코딩할 수 없습니다',
  ],
});

class Refused extends Error {
  key: string;
  vars: Record<string, string | number>;
  constructor(key: string, vars: Record<string, string | number> = {}) {
    super(key);
    this.key = key;
    this.vars = vars;
  }
}

const clipboard = (): boolean =>
  typeof ClipboardItem !== 'undefined' && !!navigator.clipboard && typeof navigator.clipboard.write === 'function';
export function canCopyFile(ctx: Pick<Ctx, 'media'>): string | null {
  const why = copyBlock({ kind: ctx.media.focus()?.kind, clipboard: clipboard() });
  return why && t(why);
}

async function framePng(el: HTMLVideoElement) {
  const w = el.videoWidth,
    h = el.videoHeight;
  if (!w || !h || el.readyState < 2) throw new Refused('cfDecode');
  const canvas = new OffscreenCanvas(w, h);
  canvas.getContext('2d')!.drawImage(el, 0, 0);
  return { blob: await canvas.convertToBlob(), w, h, scaled: false };
}

export async function copyFile(
  ctx: Pick<Ctx, 'media' | 'resolver' | 'canCopyFile'>,
  player?: MediaPlayer,
): Promise<void> {
  async function png(book: Book, page: Page) {
    if (player?.kind === 'video') return framePng(player.el as HTMLVideoElement);
    const res = player ? undefined : await ctx.resolver.openImage(book, page);
    const src = res
      ? await imageBlob(res)
      : await withMedia(ctx.resolver, { book, page }, { purpose: 'art', timeout: limits.read }, embeddedPicture);
    if (!src) throw new Refused('cfDecode');
    const big = copyTooBig(src.size, page.w, page.h);
    if (big) throw new Refused(big, { size: sizeText(COPY_MAX_BYTES) });
    const out = await convertImage(src, { kind: 'copy' }, res);
    if (!out.ok) {
      if (out.reason === 'large') throw new Refused('cfBig', { size: sizeText(COPY_MAX_BYTES) });
      throw new Refused(out.reason === 'decode' ? 'cfDecode' : 'cfConvert');
    }
    return { blob: out.blob, w: out.tw, h: out.th, scaled: out.tw !== out.w || out.th !== out.h };
  }
  function busy(): () => void {
    const host = make('div', 'copy-busy'),
      timer = setTimeout(() => {
        host.append(spinner({ text: t('cfBusy'), delay: 0 }));
        noticeHost().append(host);
        raiseNotices();
      }, 500);
    return () => {
      clearTimeout(timer);
      host.remove();
    };
  }
  function reason(e: unknown): string {
    if (e instanceof Refused) return fmt(e.key, e.vars);
    const name = (e as { name?: string } | null)?.name,
      key = copyFailKey(name);
    return key ? t(key) : String((e as { message?: string } | null)?.message || name || '');
  }

  const blocked = player ? (clipboard() ? null : t('cfClip')) : ctx.canCopyFile(),
    tg = player ?? ctx.media.focus();
  if (blocked || !tg) return say(blocked ?? t('cfNone'));
  let failure: unknown = null;
  const result = png(tg.book, tg.page);
  const blob = result.then(
    (out) => out.blob,
    (e: unknown) => {
      failure = e;
      throw e;
    },
  );
  const stop = busy();
  blob.catch(() => {});
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    const { w, h, scaled } = await result;
    say(scaled ? fmt('cfScaled', { w, h }) : t('cfDone'));
  } catch (e) {
    say(fmt('cfFail', { why: reason(failure ?? e) }));
    return;
  } finally {
    stop();
  }
}
