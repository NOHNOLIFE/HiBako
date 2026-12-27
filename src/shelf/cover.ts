import type { Ctx } from '../types/ctx.ts';
import type { CropRect } from '../types/imagejob.ts';
import type { Book, Bookmark, Page } from '../types/model.ts';
import { resolveMark, shotTarget, acceptsShot } from '../core/markcommands.ts';
import { pageNumber } from '../core/pageindex.ts';
import { extend } from '../core/lang.ts';
import { forget } from '../reader/thumbs.ts';
import { frameKey } from '../reader/frames.ts';
import { frameOf } from '../reader/grab.ts';
import { hasMediaPage } from '../core/mediasource.ts';
import { pageKind, at, isDocMark } from '../core/model.ts';
import { expired } from '../core/status.ts';
import { storage } from '../core/store.ts';
import { artKey, hasArt } from '../media/art.ts';
import { ratioCrop } from '../core/imagecrop.ts';
import { PICK_TYPES } from './addlist.ts';
import { customKey, defaultKey } from '../core/covers.ts';
import { dialogHeader, onClosed } from '../ui/dialog.ts';
import { sayKey } from '../ui/dom.ts';
import { bookName } from '../ui/virtmark.ts';
import { setCur, hotTracker, setTier } from '../ui/tilekit.ts';
import { columns } from '../core/tilegrid.ts';
extend({
  coverSet: ['Set cover', '设置封面', '表紙を設定', '표지 설정'],
  coverNone: [
    'No bookmarks to pick from yet. You can choose an image instead.',
    '还没有可选的书签，可以直接选择一张图片。',
    '選べるしおりがまだありません。画像を直接選べます。',
    '선택할 책갈피가 아직 없습니다. 이미지를 직접 선택할 수 있습니다.',
  ],
  coverFile: ['Choose image', '选择图片', '画像を選択', '이미지 선택'],
  coverReset: ['Reset cover', '重置封面', '表紙をリセット', '표지 초기화'],
  coverDone: ['Cover set', '已设置封面', '表紙を設定しました', '표지를 설정했습니다'],
  coverHere: ['Set as cover', '设为封面', '表紙に設定', '표지로 설정'],
  videoArtHere: ['Set as video thumbnail', '设为视频图', '動画のサムネイルに設定', '동영상 썸네일로 설정'],
  videoArtDone: [
    'Video thumbnail set',
    '已设置为视频的图',
    '動画のサムネイルを設定しました',
    '동영상 썸네일을 설정했습니다',
  ],
  coverResetDone: [
    'Cover reset to the default',
    '已恢复默认封面',
    '既定の表紙に戻しました',
    '기본 표지로 되돌렸습니다',
  ],
});
interface ThumbData {
  blob: Blob;
  w: number;
  h: number;
}
interface VideoPlayer {
  book: Book;
  page: Page;
  kind: string;
  state?: string;
  el?: HTMLVideoElement | null;
}
interface CoverTarget {
  b: Book;
  page: Page;
  f?: number;
  player: VideoPlayer | null;
}
const cropFor = (page: Page, f: number): CropRect | null => ratioCrop(page.w ?? 0, page.h ?? 0, 0.5, f);
let regrab: ((b: Book) => Promise<boolean>) | null = null;
export const recoverCover = (b: Book): Promise<boolean> => regrab?.(b) ?? Promise.resolve(false);
export function install(ctx: Ctx): void {
  const { t, make } = ctx;
  const dialog = make('dialog', 'cover-pick'),
    name = make('span', 'cp-name'),
    hint = make('p', 'cp-hint empty'),
    grid = make('div', 'cp-grid scroll-grid'),
    foot = make('div', 'cp-foot'),
    resetBtn = make('button'),
    fileBtn = make('button');
  dialog.setAttribute('aria-labelledby', 'coverTitle');
  const { head, title, sync } = dialogHeader({ id: 'coverTitle', onClose: () => dialog.close() }) as {
      head: HTMLElement;
      title: HTMLHeadingElement;
      sync: (text: string) => void;
    },
    heading = make('div', 'cp-title');
  heading.append(title, name);
  head.prepend(heading);
  foot.append(resetBtn, fileBtn);
  dialog.append(head, hint, grid, foot);
  document.body.append(dialog);
  hotTracker(grid, { tile: '.cp-item' });
  const tier = () => setTier(grid, columns(Math.max(0, grid.clientWidth - 16), { min: 96, gap: 12 }).w);
  let book: Book | null = null;
  function open(b: Book | null | undefined): void {
    if (!b || dialog.open) return;
    book = b;
    sync(t('coverSet'));
    bookName(name, ctx.title(b), ctx.virtual.is(b));
    name.dataset.tip = ctx.title(b);
    fileBtn.textContent = t('coverFile');
    resetBtn.textContent = t('coverReset');
    resetBtn.disabled = !b.customCover;
    const items = ctx.marks.list(b).filter((x) => {
      const kind = x.i >= 0 ? pageKind(b.pages[x.i]) : null;
      return kind !== 'doc' && !isDocMark(x.bm) && !(kind === 'audio' && ctx.marks.isMedia(x.bm));
    });
    hint.textContent = items.length ? '' : t('coverNone');
    hint.hidden = !!items.length;
    dialog.style.setProperty('--box-ar', String(1 / ctx.marks.shape()));
    grid.replaceChildren(
      ...items.map((x) => {
        const btn = make('button', 'cp-item');
        btn.setAttribute('aria-label', ctx.marks.where(b, x));
        ctx.marks.face(btn, b, x, 'full');
        if (b.customCover?.bm === x.bm.id) setCur(btn, true);
        const target = shotTarget(b, x.bm);
        btn.onclick = () => {
          dialog.close();
          ctx.safe(choose)(target);
        };
        return btn;
      }),
    );
    dialog.showModal();
    tier();
    window.addEventListener('resize', tier);
    (
      (grid.querySelector('.is-cur') || grid.firstChild || head.querySelector('.icon-btn')) as HTMLElement | null
    )?.focus();
  }
  async function apply(b: Book, th: ThumbData, bm: string | null): Promise<void> {
    if (ctx.books.get(b.id) !== b) return;
    await ctx.saveThumb(customKey(b.id), th);
    b.customCover = { bm, r: th.h / th.w, at: Date.now() };
    if (!(await ctx.persist(b)).ok) return;
    ctx.coverChanged(b.id);
    ctx.refreshCard(b);
    sayKey('coverDone', undefined);
  }
  async function grab(b: Book, page: Page, bm: Bookmark): Promise<ThumbData | null> {
    try {
      if (ctx.marks.isMedia(bm)) {
        const target = shotTarget(b, bm),
          time = bm.t ?? 0;
        const valid = () => acceptsShot(ctx.books, target) && hasMediaPage(ctx.books, b, page);
        const [th] = await ctx.frames.capture(b, page, 'point', 320, async () => (valid() ? [time] : []));
        return valid() ? (th ?? null) : null;
      }
      if (!page.w || !page.h) {
        const probe = await ctx.makeThumb(await ctx.resolver.openImage(b, page), { size: 1 });
        if (probe.iw && probe.ih) {
          page.w = probe.iw;
          page.h = probe.ih;
        }
      }
      return await ctx.makeThumb(await ctx.resolver.openImage(b, page), {
        size: 320,
        crop: cropFor(page, bm.f ?? 0),
      });
    } catch {
      return null;
    }
  }
  async function choose(target: ReturnType<typeof shotTarget>): Promise<void> {
    const b = target.book,
      bm = resolveMark(ctx.books, target);
    if (!bm || !acceptsShot(ctx.books, target)) return;
    let th: ThumbData | null = null;
    const page = b.pages[pageNumber(b, bm.page)];
    if (page && !expired(b)) th = await grab(b, page, bm);
    if (!th) {
      const rec = await storage().thumbs.get(ctx.marks.thumbKey(b, bm));
      if (rec?.blob) th = { blob: rec.blob, w: rec.w, h: rec.h };
    }
    if (!th) {
      sayKey('failed', undefined);
      return;
    }
    if (acceptsShot(ctx.books, target) && (!page || hasMediaPage(ctx.books, b, page))) await apply(b, th, target.id);
  }
  function here(player?: unknown): CoverTarget | null {
    if (player) {
      const p = player as VideoPlayer;
      return p.kind === 'video' || hasArt(p.page) ? { b: p.book, page: p.page, player: p } : null;
    }
    const b = ctx.current,
      view = ctx.view;
    if (!b?.pages.length) return null;
    const panes = view.panes;
    const s = panes[0].starts;
    if (s.length !== b.pages.length + 1) return null;
    let i: number, f: number;
    if (view.single) {
      const a = view.anchor() as { name: string; f: number } | null;
      i = a ? b.pages.findIndex((p) => p.name === a.name) : -1;
      f = a?.f ?? 0.5;
    } else {
      const mid = at(s, view.top + ctx.main.clientHeight / 2),
        focus = ctx.media.focus();
      i = focus?.book === b ? focus.i : mid.i;
      f = i === mid.i ? mid.f : 0.5;
    }
    const page = b.pages[i],
      kind = page && pageKind(page);
    if (!page || kind === 'doc' || (kind === 'audio' && !hasArt(page))) return null;
    return {
      b,
      page,
      f,
      player:
        kind === 'video'
          ? ((ctx.player.list() as VideoPlayer[]).find((p) => p.book === b && p.page === page) ?? null)
          : null,
    };
  }
  async function frameNow({ b, page, player: p }: CoverTarget): Promise<ThumbData> {
    const v = p?.el;
    if (v && p.state === 'ready' && v.readyState >= 2 && !v.seeking) return frameOf(v, { size: 320 });
    const time = (p && (ctx.player.api as unknown as { time(p: VideoPlayer): number }).time(p)) || 0;
    const [th] = await ctx.frames.capture(b, page, 'point', 320, async () => [time]);
    if (!th) throw new DOMException('', 'EncodingError');
    return th;
  }
  async function setCover(player?: unknown): Promise<void> {
    const h = here(player);
    if (!h) return;
    const { b, page } = h;
    let th: ThumbData | null = null;
    try {
      const kind = pageKind(page);
      if (kind === 'video') th = await frameNow(h);
      else if (kind === 'audio')
        th = ((await ctx.artwork.look(b, page)) && (await storage().thumbs.get(artKey(b, page)))) || null;
      else
        th = await ctx.makeThumb(await ctx.resolver.openImage(b, page), {
          size: 320,
          crop: cropFor(page, h.f ?? 0.5),
        });
    } catch {}
    if (!th) {
      sayKey('failed', undefined);
      return;
    }
    if (hasMediaPage(ctx.books, b, page)) await apply(b, th, null);
  }
  const videoHere = (player?: unknown): CoverTarget | null => {
    const h = here(player);
    return h && pageKind(h.page) === 'video' ? h : null;
  };
  async function setVideoArt(player?: unknown): Promise<void> {
    const h = videoHere(player);
    if (!h) return;
    const { b, page } = h;
    let th: ThumbData | null = null;
    try {
      th = await frameNow(h);
    } catch {}
    if (!th) {
      sayKey('failed', undefined);
      return;
    }
    if (!hasMediaPage(ctx.books, b, page)) return;
    const key = frameKey(b, page),
      src = 'set@' + Date.now();
    await storage().thumbs.put(key, { blob: th.blob, w: th.w, h: th.h, src });
    forget(key);
    ctx.emit('thumbs', [key]);
    for (const x of ctx.books.values()) {
      const pic = x.fp?.thumb ? x.fp.pic : undefined,
        p = pic != null ? x.pages.find((q) => q.name === pic) : undefined;
      if (!p || pageKind(p) !== 'video' || frameKey(x, p) !== key) continue;
      await ctx.saveThumb(defaultKey(x.id), th);
      x.fp = { ...x.fp, src };
      x.coverRatio = th.h / th.w;
      if (!(await ctx.persist(x)).ok) return;
      ctx.coverChanged(x.id);
      ctx.refreshCard(x);
    }
    sayKey('videoArtDone', undefined);
  }
  async function reset(b: Book): Promise<void> {
    if (!b.customCover) return;
    delete b.customCover;
    if (!(await ctx.persist(b)).ok) return;
    forget(customKey(b.id));
    await storage().thumbs.delete(customKey(b.id));
    ctx.coverChanged(b.id);
    ctx.refreshCard(b);
    sayKey('coverResetDone', undefined);
  }
  resetBtn.onclick = () => {
    const b = book;
    dialog.close();
    if (b) ctx.safe(reset)(b);
  };
  async function fromFile(b: Book): Promise<void> {
    const file = await ctx.host.files.openFile([
      { description: t('coverFile'), accept: { 'image/*': PICK_TYPES['image/*'] } },
    ]);
    if (!file) return;
    const th = await ctx.makeThumb(file, { size: 320 }).catch(() => null);
    if (!th) return sayKey('failed', undefined);
    if (book === b) dialog.close();
    await apply(b, th, null);
  }
  fileBtn.onclick = () => book && ctx.safe(fromFile)(book);
  onClosed(dialog, () => {
    window.removeEventListener('resize', tier);
    book = null;
    grid.replaceChildren();
  });
  regrab = async (b) => {
    const cc = b.customCover,
      bm = cc?.bm != null ? b.bookmarks.find((m) => m.id === cc.bm) : undefined,
      page = bm ? b.pages.find((p) => p.name === bm.page) : undefined;
    if (!cc || !bm || !page || expired(b)) return false;
    const target = shotTarget(b, bm);
    const th = await grab(b, page, bm);
    if (!th || b.customCover !== cc || !acceptsShot(ctx.books, target) || !hasMediaPage(ctx.books, b, page))
      return false;
    await ctx.saveThumb(customKey(b.id), th);
    if (Math.abs(cc.r - th.h / th.w) > 0.01) {
      cc.r = th.h / th.w;
      if (!(await ctx.persist(b)).ok) return false;
    }
    ctx.coverChanged(b.id);
    ctx.refreshCard(b);
    return true;
  };
  ctx.pickCover = open;
  ctx.actions.setCover = setCover;
  ctx.canSetCover = (player) => !!here(player);
  ctx.actions.setVideoArt = setVideoArt;
  ctx.canSetVideoArt = (player) => !!videoHere(player);
}
