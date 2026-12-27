import type { Ctx } from '../types/ctx.ts';
import type { Book, Page, Source } from '../types/model.ts';
import type { ShelfState } from './state.ts';
import { fileOf, nameOrder, pageKind, docKind } from '../core/model.ts';
import { keyOf, dirOf, down } from '../core/sources.ts';
import { background } from '../core/books.ts';
import { expired } from '../core/status.ts';
import { HEAD_BYTES, digestHead } from '../core/match.ts';
import { artKey, artWidth } from '../media/art.ts';
import { storage } from '../core/store.ts';
import { forget } from '../reader/thumbs.ts';
import type { MadeThumb } from '../reader/types.ts';
import { defaultKey, namedCover } from '../core/covers.ts';
import { slicer, queue, onSweep, wake } from './sweep.ts';

interface CoverThumb {
  blob: Blob;
  w: number;
  h: number;
  src?: string;
}

const ART_TRIES = 3,
  SHARP = 320;

export function install(ctx: Ctx, S: ShelfState): void {
  const { books } = ctx;
  const firstPage = (b: Book, pages: readonly Page[]): Page | null => {
    const order = nameOrder(dirOf(b));
    return pages.reduce<Page | null>((a, p) => (!a || order(p, a) < 0 ? p : a), null);
  };
  const coverNames = new WeakMap<
    Book,
    { pages: readonly Page[]; n: number; src: readonly Source[]; first: Page | null; named: Page | null }
  >();
  const coverPages = (b: Book): { first: Page | null; named: Page | null } => {
    const pages = b.pages || [];
    let c = coverNames.get(b);
    if (!c || c.pages !== pages || c.n !== pages.length || c.src !== b.sources) {
      const first = firstPage(b, pages);
      c = { pages, n: pages.length, src: b.sources, first, named: first && namedCover(b, first) };
      coverNames.set(b, c);
    }
    return c;
  };
  const coverPage = (b: Book): Page | null => coverPages(b).first;
  const bySource = (b: Book): Map<string, Page[]> => {
    const m = new Map<string, Page[]>();
    for (const p of b.pages) {
      const k = keyOf(p);
      let list = m.get(k);
      if (!list) m.set(k, (list = []));
      list.push(p);
    }
    return m;
  };
  const staleFp = (b: Book): Array<[Source, Page]> => {
    if (!(b.sources?.length > 1)) return [];
    const m = bySource(b);
    return b.sources
      .map((s): [Source, Page | null] => {
        const ps = m.get(s.key);
        return [s, ps ? firstPage(b, ps) : null];
      })
      .filter((pair): pair is [Source, Page] => !!pair[1] && pair[0].fp?.name !== fileOf(pair[1]) && !down(b, pair[0]));
  };
  const needsFp = (b: Book): boolean => staleFp(b).length > 0;
  const sorted = new WeakMap<Book, { pages: readonly Page[]; n: number; src: readonly Source[]; list: Page[] }>();
  const byFileName = (b: Book): Page[] => {
    const pages = b.pages || [];
    let c = sorted.get(b);
    if (!c || c.pages !== pages || c.n !== pages.length || c.src !== b.sources) {
      c = { pages, n: pages.length, src: b.sources, list: [...pages].sort(nameOrder(dirOf(b))) };
      sorted.set(b, c);
    }
    return c.list;
  };
  const width = (p: Page): number | undefined => (pageKind(p) === 'audio' ? artWidth(p) : p.w);
  const tiny = (p: Page | null): boolean => {
    const k = p && pageKind(p);
    return (k === 'audio' && (artWidth(p!) ?? 0) < SHARP) || (k === 'image' && (p!.w ?? SHARP) < SHARP);
  };
  const shown = (b: Book): Page | null => (b.fp?.thumb && b.pages.find((p) => p.name === b.fp!.pic)) || null;
  function songPage(b: Book, best: Page | null): Page | null {
    let n = 0;
    for (const p of byFileName(b)) {
      if (pageKind(p) !== 'audio') continue;
      const w = artWidth(p),
        early = n++ < ART_TRIES;
      if (w == null ? early && !ctx.artwork.skip(b, p) : w >= SHARP) return p;
      if ((w ?? 0) > ((best && width(best)) ?? 0)) best = p;
    }
    return best;
  }
  const picPage = (b: Book, audio = false): Page | null => {
    const { first, named } = coverPages(b),
      now = shown(b);
    if (named && !tiny(named)) return named;
    const pic =
      first && pageKind(first) === 'image'
        ? first
        : (byFileName(b).find((p) => {
            const k = pageKind(p);
            return k === 'image' || (k === 'video' && ((!p.vfail && !p.bad) || p === now));
          }) ?? null);
    if (pic && !tiny(pic)) return pic;
    if (audio && (pic || !b.fp?.thumb || tiny(now))) return songPage(b, pic);
    return pic && now && pageKind(now) === 'audio' ? now : pic;
  };
  const fpFresh = (b: Book): boolean => {
    const p = coverPage(b);
    return !p || (b.fp?.cover?.name === p.name && !!b.fp.cover.hash);
  };
  const docPic = (b: Book): boolean => b.pages.some((p) => p.name === b.fp?.pic && !!docKind(p));
  const picFresh = (b: Book, audio = false): boolean => {
    const q = picPage(b, audio);
    if (!q) return !coverPage(b) || !!b.fp?.text || (!!b.fp?.thumb && !docPic(b));
    return !!b.fp?.thumb && b.fp.pic === q.name;
  };
  const needs = (b: Book, visible?: boolean): boolean =>
    !fpFresh(b) ||
    needsFp(b) ||
    (!picFresh(b, visible) && (!!visible || pageKind(picPage(b) ?? { name: '' }) !== 'video'));
  async function fingerprint(b: Book, p: Page): Promise<{ size: number; hash: string }> {
    const head = await ctx.resolver.openHead(b, p, HEAD_BYTES);
    return { size: head.size, hash: await digestHead(await head.bytes(), head.size) };
  }
  async function ensureCover(b: Book, visible: boolean | 'back' = false): Promise<'busy' | void> {
    if (!ctx.disk.owner) return 'busy';
    await ctx.disk.turn();
    if (!books.has(b.id) || expired(b) || ctx.packPass.locked(b) || !needs(b, !!visible)) return;
    const page = coverPage(b);
    let fingerprinted = false;
    if (page && !fpFresh(b)) {
      const { size, hash } = await fingerprint(b, page);
      if (!books.has(b.id)) return;
      b.fp = { ...b.fp, cover: { name: page.name, size, hash } };
      fingerprinted = true;
    }
    for (let tries = 0; tries <= ART_TRIES + 1 && !picFresh(b, visible === true); tries++) {
      const q = picPage(b, visible === true),
        kind = q && pageKind(q);
      if (!q) {
        const had = !!b.fp?.thumb;
        await storage().thumbs.delete(defaultKey(b.id));
        forget(defaultKey(b.id));
        b.fp = { cover: b.fp?.cover, text: true };
        delete b.coverRatio;
        if (had) ctx.coverChanged(b.id);
        break;
      }
      if (kind === 'video' && !visible) break;
      const raw: unknown =
        kind === 'image'
          ? await ctx.makeThumb(await ctx.resolver.openImage(b, q), { size: 320 })
          : kind === 'audio'
            ? (await ctx.artwork.look(b, q)) && picPage(b, true) === q && (await storage().thumbs.get(artKey(b, q)))
            : await ctx.frames.get(b, q, { tier: visible === 'back' ? 'back' : 'show' });
      if (!books.has(b.id)) return;
      if (raw === ctx.frames.BUSY) {
        if (fingerprinted) await background([b]);
        return 'busy';
      }
      const th = raw as (CoverThumb & Partial<MadeThumb>) | null | undefined | false;
      if (th && kind === 'image' && !q.w && th.iw && th.ih) {
        q.w = th.iw;
        q.h = th.ih;
        if (picPage(b, visible === true) !== q) continue;
      }
      if (!th) continue;
      await ctx.saveThumb(defaultKey(b.id), th);
      ctx.coverChanged(b.id);
      b.fp = { cover: b.fp?.cover, thumb: true, pic: q.name, ...(kind === 'video' && { src: th.src }) };
      b.coverRatio = th.h / th.w;
    }
    for (const [s, p] of staleFp(b)) {
      if (b.fp?.cover?.name === p.name) {
        s.fp = { ...b.fp.cover, name: fileOf(p) };
        continue;
      }
      try {
        const { size, hash } = await fingerprint(b, p);
        s.fp = { name: fileOf(p), size, hash };
      } catch {}
    }
    if (books.has(b.id)) await background([b]);
  }
  let sweeping = false,
    again = false;
  async function sweep(): Promise<void> {
    if (sweeping) {
      again = true;
      return;
    }
    sweeping = true;
    const slice = slicer();
    try {
      do {
        again = false;
        for (const b of [...books.values()]) {
          await slice.tick();
          await ctx.disk.turn();
          if (needs(b, false) && !expired(b)) {
            await queue(() => ensureCover(b));
            slice.rest();
          }
        }
      } while (again);
    } finally {
      sweeping = false;
    }
  }
  onSweep('covers', sweep);
  ctx.on('select', (b) => {
    if (b) queue(() => ensureCover(b));
  });
  ctx.on('thumbs', (keys) => {
    for (const k of keys) {
      const b = k.includes(':art:') && books.get(k.slice(0, k.indexOf(':art:')));
      if (b && (b.fp?.text || tiny(shown(b)))) void queue(() => ensureCover(b, true));
    }
  });
  setTimeout(sweep, 2500);
  const framed = new Set<string>();
  const frameSig = (b: Book): string => b.id + '|' + (picPage(b)?.name ?? '');
  const wantsFrame = (b: Book): boolean =>
    !!ctx.frames.quiet &&
    !expired(b) &&
    !b.customCover &&
    !picFresh(b) &&
    pageKind(picPage(b) ?? { name: '' }) === 'video' &&
    !framed.has(frameSig(b));
  let filming = false,
    refilm = false;
  async function sweepFrames(): Promise<void> {
    if (filming) {
      refilm = true;
      return;
    }
    filming = true;
    refilm = false;
    const slice = slicer();
    try {
      for (const b of [...books.values()]) {
        await slice.tick();
        if (!books.has(b.id) || !wantsFrame(b)) continue;
        for (;;) {
          await ctx.frames.quiet();
          await ctx.disk.turn();
          if (!books.has(b.id) || !wantsFrame(b)) break;
          const sig = frameSig(b),
            r = await S.queue(() => ensureCover(b, 'back'));
          slice.rest();
          if (r !== 'busy') {
            framed.add(sig);
            break;
          }
        }
      }
    } finally {
      filming = false;
      if (refilm) setTimeout(sweepFrames, 800);
    }
  }
  onSweep('frames', sweepFrames);
  ctx.on('books', () => wake('covers', 'frames'));
  setTimeout(sweepFrames, 3000);
  S.queue = queue;
  S.needs = needs;
  S.ensureCover = ensureCover;
  S.picFresh = picFresh;
}
