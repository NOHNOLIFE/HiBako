import type { Book, MediaKind, Page, Seconds } from '../types/model.ts';
import type { PlayMerge } from '../types/prefs.ts';
import type { Ctx } from '../types/ctx.ts';
import type { StitchSegment } from '../core/stitch.ts';
import type { Segment } from '../core/mergerules.ts';
import type { TimeRange } from '../core/timeline.ts';
import type { MediaPlayer, MediaState, MergeNextTarget, MergedTimeline, MediaFileRef } from './types.ts';
import { mediaSource } from '../core/mediasource.ts';
import { pageKind } from '../core/model.ts';
import { stitch, finder, mergeOf } from '../core/stitch.ts';
import { clipOf } from '../core/timeline.ts';
import { linksOf, joinName, nextSpan, cutBack } from '../core/mergerules.ts';
import { durations } from './durations.ts';

interface MergeModel {
  list: MediaFileRef[];
  ranges: (TimeRange[] | null)[];
  segs: StitchSegment[];
  find: (index: number, t?: Seconds) => number;
  at: Map<Page, number>;
  links: Map<number, number>;
  views: Map<number, MergedTimeline>;
}

export const unit = { minute: 60 };
const KEY = 'playMerge' as const,
  WARM = 5,
  LOOP = 0.25,
  EMIT_BUSY = 400;

export function install(ctx: Ctx, S: MediaState): void {
  let pref: PlayMerge = mergeOf(ctx.get(KEY));
  ctx.prefs.runtime(KEY);
  const Q = () => ctx.media.queue;
  const D = durations(ctx, { changed: () => dirty(true), playable: S.playable });

  let queued = false,
    busyTimer = 0;
  function emit(): void {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      ctx.emit('media', 'merge');
    });
  }
  let M: MergeModel | null = null;
  function dirty(fromRead = false): void {
    M = null;
    if (!pref.on) return;
    if (!fromRead) {
      emit();
      kickSoon();
      return;
    }
    if (!busyTimer)
      busyTimer = setTimeout(() => {
        busyTimer = 0;
        emit();
      }, EMIT_BUSY);
  }
  function model(): MergeModel | null {
    if (!pref.on) return null;
    if (M) return M;
    const list = S.routeItems();
    const ranges: (TimeRange[] | null)[] = list.map(({ page }) => {
      const d: Seconds | null = D.known(page),
        c = clipOf(page, d);
      if (c) return Number.isFinite(c.b) ? [c] : null;
      return d ? [{ a: 0, b: d }] : null;
    });
    const waiting = reading() ? (k: number) => D.wants(list[k]) : undefined;
    const segs = stitch(ranges, pref.minutes * unit.minute, { force: pref.force, waiting }),
      at = new Map(list.map((e, k) => [e.page, k]));
    M = { list, ranges, segs, find: finder(segs), at, links: linksOf(segs as Segment[]), views: new Map() };
    return M;
  }
  const indexIn = (m: MergeModel | null, book: Book, page: Page): number => {
    const k = m?.at.get(page);
    return m && k != null && m.list[k].book === book ? k : -1;
  };
  function timeOf(track: MediaPlayer | MediaFileRef): Seconds {
    const p = 'el' in track && track.el ? track : S.find(track.book, track.page);
    return p ? (S.api.time(p) ?? 0) : (S.times.get(track.page) ?? 0);
  }
  function view(m: MergeModel, n: number): MergedTimeline {
    let v = m.views.get(n);
    if (!v) {
      v = {
        spans: m.segs[n].spans.map((s) => ({
          book: m.list[s.index].book,
          page: m.list[s.index].page,
          a: s.a,
          b: s.b!,
        })),
        index: n,
        count: m.segs.length,
      };
      m.views.set(n, v);
    }
    return v;
  }
  function timelineOf(track: MediaPlayer | MediaFileRef | null | undefined, t?: Seconds): MergedTimeline | null {
    const m = model();
    if (!m || !track?.book || !track.page) return null;
    const k = indexIn(m, track.book, track.page);
    if (k < 0) return null;
    const n = m.find(k, t ?? timeOf(track)),
      seg = m.segs[n];
    return !seg || seg.alone ? null : view(m, n);
  }

  let watchers = 0,
    kickTimer = 0;
  const reading = () => pref.on && watchers > 0;
  function kickSoon(): void {
    if (!kickTimer) kickTimer = setTimeout(kick, 0);
  }
  function kick(): void {
    kickTimer = 0;
    if (!reading()) {
      D.stop();
      return;
    }
    const m = model();
    if (!m) return;
    const p = S.track,
      c = p ? indexIn(m, p.book, p.page) : -1,
      want = m.list.filter((_, k) => !m.ranges[k]),
      center = c < 0 ? 0 : m.list.slice(0, c).filter((_, k) => !m.ranges[k]).length;
    D.need(want, center);
    if (D.busy()) emit();
  }
  ctx.on('media', (k) => {
    if (k === 'deck') kickSoon();
    else if (k === 'track') {
      seen = null;
      if (warm && warm !== S.track) dropWarm();
      if (pref.on) emit();
    } else if (k === 'time') tick();
  });

  ctx.on('queue', (k) => {
    if (k !== 'list') return;
    seen = null;
    dirty();
    if (warm && (warmSource !== mediaSource(warm.book, warm.page) || indexIn(model(), warm.book, warm.page) < 0))
      dropWarm();
  });
  const touches = (book: Book) => !!M?.list.some((e) => e.book === book) || (pref.on && !M);
  ctx.on('synced', (book, keys) => keys?.some?.((x) => x === 'pages') && touches(book) && dirty());
  S.onDuration = () => {
    if (!pref.on) return;
    dirty(true);
    if (D.busy()) kickSoon();
  };

  function apply(v: PlayMerge): void {
    if (v.on === pref.on && v.minutes === pref.minutes && v.force === pref.force) return;
    pref = v;
    ctx.put(KEY, v);
    M = null;
    if (!v.on) D.stop();
    dropWarm();
    seen = null;
    emit();
    kickSoon();
  }

  let seen: { p: MediaPlayer; n: number; t: Seconds } | null = null;
  const loopFile = () => Q()?.scope === 'file' && !S.watching(S.track);
  function after(m: MergeModel, n: number, k: number, wrap: boolean): MergeNextTarget | null {
    const s = nextSpan(m.segs[n] as Segment | undefined, k, wrap);
    return s && { book: m.list[s.index].book, page: m.list[s.index].page, time: s.a, same: s.same };
  }
  S.mergeNext = (p) => {
    const m = model(),
      k = m ? indexIn(m, p.book, p.page) : -1;
    return !m || k < 0 ? null : after(m, m.find(k, Infinity), k, true);
  };
  function go(to: { book: Book; page: Page; time: Seconds }, p: MediaPlayer): void {
    if (to.book === p.book && to.page === p.page) S.selfSeek(p, to.time);
    else S.playItem(to.book, to.page, { time: to.time, play: S.on(p), hop: true });
  }
  function tick(): void {
    if (!pref.on) return;
    const p = S.track,
      m = p ? model() : null,
      k = p && m ? indexIn(m, p.book, p.page) : -1;
    if (!p || !m || k < 0) {
      seen = null;
      return;
    }
    const t = S.api.time(p) ?? 0,
      n = m.find(k, t),
      seg = m.segs[n];
    if (pref.force && loopFile() && seen?.p === p && S.on(p)) {
      const first = cutBack(
        m.segs[seen.n] as Segment | undefined,
        k,
        m.ranges[k]?.at(-1)?.b ?? Infinity,
        t,
        seen.t,
        LOOP,
      );
      if (first) {
        go({ book: m.list[first.index].book, page: m.list[first.index].page, time: first.a }, p);
        if (seen?.p === p && S.track === p) seen = { p, n: seen.n, t: first.a };
        return;
      }
    }
    if (!seen || seen.p !== p || seen.n !== n) emit();
    seen = { p, n, t };
    const own = m.ranges[k]?.at(-1)?.b;
    if (seg && !seg.alone && S.on(p) && own != null && own - t < WARM) {
      const to = after(m, loopFile() ? m.find(k, Infinity) : n, k, loopFile());
      if (to && !to.same) warmUp(to);
    }
  }
  let warm: MediaPlayer | null = null,
    warmSource = '';
  function warmUp({ book, page, time }: { book: Book; page: Page; time: Seconds }): void {
    if (S.find(book, page) || (warm?.book === book && warm.page === page)) return;
    dropWarm();
    if (!S.playable(page)) return;
    warmSource = mediaSource(book, page);
    warm = S.build(null, book, page, pageKind(page) as MediaKind);
    S.rest(page, time);
    S.load(warm);
  }
  function dropWarm(): void {
    const w = warm;
    warm = null;
    if (w && w !== S.track) S.dispose(w);
  }
  S.takeWarm = (book, page) => {
    if (!warm || warm.book !== book || warm.page !== page) return null;
    if (warm.state === 'failed' || !S.playable(page) || warmSource !== mediaSource(book, page)) {
      dropWarm();
      return null;
    }
    const w = warm;
    warm = null;
    w.el.volume = S.volume;
    w.el.muted = S.muted;
    w.el.defaultPlaybackRate = w.el.playbackRate = ctx.transport.speed(w.kind);
    return w;
  };

  ctx.media.merge = {
    get on() {
      return pref.on;
    },
    get minutes() {
      return pref.minutes;
    },
    get force() {
      return pref.force;
    },
    set: (v = {}) => apply(mergeOf({ ...pref, ...v })),
    timelineOf,
    seek(span, t) {
      if (!span?.book || !span.page || !Number.isFinite(t)) return;
      const p = S.track;
      if (p && p.book === span.book && p.page === span.page) return S.seek(p, t);
      S.playItem(span.book, span.page, { time: t, play: p ? S.on(p) : true });
    },
    get pending() {
      const m = model();
      if (!m || !D.busy()) return null;
      return { known: m.ranges.filter(Boolean).length, total: m.list.length };
    },
    watch() {
      watchers++;
      M = null;
      kickSoon();
      let done = false;
      return () => {
        if (done) return;
        done = true;
        watchers--;
        if (reading()) return;
        M = null;
        D.stop();
      };
    },
    prepared: () => (warm ? { book: warm.book, page: warm.page } : null),
    join(book, page) {
      const m = model(),
        k = indexIn(m, book, page),
        v = !m || k < 0 ? 0 : (m.links.get(k) ?? 0);
      return joinName(v);
    },
  };
}
