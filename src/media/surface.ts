import type { Ctx } from '../types/ctx.ts';
import type { MediaHud, MediaPlayer, MediaState, MediaSurfaceOptions } from './types.ts';
import { extend } from '../core/lang.ts';
import { clock } from '../core/model.ts';
import { offset } from '../core/scrub.ts';
import { length, has, toAxis, stepBy, atEdge } from '../core/timeline.ts';
import { cueDir, cueStep } from '../core/subtitles.ts';
import { sideways, tap } from '../ui/dragscroll.ts';
import { hoverGate } from '../ui/hoverintent.ts';

extend({
  mvCuePrev: ['Previous subtitle', '上一条字幕', '前の字幕', '이전 자막'],
  mvCueNext: ['Next subtitle', '下一条字幕', '次の字幕', '다음 자막'],
  mvCueNoPrev: ['No previous subtitle', '没有上一条字幕', '前の字幕はありません', '이전 자막 없음'],
  mvCueNoNext: ['No next subtitle', '没有下一条字幕', '次の字幕はありません', '다음 자막 없음'],
  mvCueMissPrev: [
    "No subtitles: can't go to the previous subtitle",
    '缺少字幕，无法跳到上一条字幕',
    '字幕がないため前の字幕へ移動できません',
    '자막이 없어 이전 자막으로 이동할 수 없음',
  ],
  mvCueMissNext: [
    "No subtitles: can't go to the next subtitle",
    '缺少字幕，无法跳到下一条字幕',
    '字幕がないため次の字幕へ移動できません',
    '자막이 없어 다음 자막으로 이동할 수 없음',
  ],
});

const AWAKE = 2000,
  LEAVE = 220,
  NEAR = 8;

interface ResolvedSurfaceOptions {
  player(el: Element): MediaPlayer | null;
  gestures: boolean;
  seek(e: PointerEvent): boolean;
  play(el: Element, p: MediaPlayer, at: PointerEvent | null): boolean;
  width(p: MediaPlayer): Element;
  hud(p: MediaPlayer): MediaHud;
  press(p: MediaPlayer): void;
  tap?: boolean;
}
interface SidewaysSession {
  el: Element;
  fixed: true;
  move(dx: number, dy?: number): void;
  end(): void;
  cancel(): void;
}

export function install(ctx: Ctx, S: MediaState): void {
  const { api } = S,
    { t } = ctx;
  const areas = new Map<Element, ResolvedSurfaceOptions>();
  const elOf = (t: EventTarget | null | undefined): Element | null =>
    t instanceof Element ? t : t instanceof Node ? t.parentElement : null;
  const areaOf = (t: Element | null): Element | null => {
    for (let el: Element | null = t; el; el = el.parentElement) if (areas.has(el)) return el;
    return null;
  };
  function surface(root: Element, o: MediaSurfaceOptions): () => void {
    const opts: ResolvedSurfaceOptions = {
      gestures: true,
      seek: () => true,
      play: () => true,
      width: () => root,
      hud: () => S.hud,
      press: (p) => S.press(p, 'page'),
      ...o,
    };
    areas.set(root, opts);
    const untap = o.tap
      ? tap(root as HTMLElement, (_e: MouseEvent, down: PointerEvent) => click(down.target, down))
      : null;
    return () => {
      if (areas.get(root) === opts) areas.delete(root);
      untap?.();
    };
  }
  const cueAt = (el: Element, p: MediaPlayer): Element | null =>
    p === S.track && ctx.media.subs.cues(p) ? el.closest('.mv-cue') : null;
  function click(target: EventTarget | null, at: PointerEvent | null = null): boolean {
    const el = elOf(target),
      root = areaOf(el);
    if (!el || !root) return false;
    const o = areas.get(root)!,
      p = o.player(el);
    if (!p) return false;
    if (p.state === 'failed') return false;
    const cue = o.gestures && cueAt(el, p);
    if (cue && ctx.media.subs.open(p)) return true;
    if (!o.play(el, p, at)) return false;
    o.press(p);
    return true;
  }
  function session(p: MediaPlayer, el: Element, hud: MediaHud): SidewaysSession {
    const tl = S.axisOf(p),
      L = length(tl),
      u0 = toAxis(tl, p.book, p.page, api.time(p)) ?? 0,
      width = el.getBoundingClientRect().width;
    let off: number | null = null,
      to = u0,
      shown = '';
    return {
      el,
      fixed: true,
      move(dx) {
        off = offset(dx, width, L, off);
        to = off ? stepBy(u0, off, L) : u0;
        const icon = off < 0 ? 'rewind' : 'fast-forward',
          text = clock(off > 0 && atEdge(to, 1, L) ? L : to);
        if (icon + text === shown) return;
        shown = icon + text;
        hud.show(icon, text, null, 0);
      },
      end() {
        hud.hide(700);
        if (!off || to === u0) return;
        const now = S.track,
          cur = now && has(tl, now.book, now.page) ? now : S.all().includes(p) ? p : null;
        if (cur) S.axisGo(tl, to, cur);
      },
      cancel() {
        if (shown) hud.hide(0);
      },
    };
  }
  function cueSession(p: MediaPlayer, el: Element, hud: MediaHud): SidewaysSession {
    let dir = 0;
    const cuesOf = () => ctx.media.subs.cues(p) ?? null;
    const goal = (): number | null => {
      const cues = cuesOf(),
        i = cues ? cueStep(cues, api.time(p), dir) : -1;
      return cues && i >= 0 ? cues[i].start : null;
    };
    return {
      el,
      fixed: true,
      move(dx) {
        const d = cueDir(dx, dir);
        if (d === dir) return;
        dir = d;
        const to = goal(),
          text = !cuesOf()
            ? t(d < 0 ? 'mvCueMissPrev' : 'mvCueMissNext')
            : to == null
              ? t(d < 0 ? 'mvCueNoPrev' : 'mvCueNoNext')
              : t(d < 0 ? 'mvCuePrev' : 'mvCueNext') + ' → ' + clock(to);
        hud.show(d < 0 ? 'rewind' : 'fast-forward', text, null, 0);
      },
      end() {
        hud.hide(700);
        const to = dir ? goal() : null;
        if (to != null && S.all().includes(p)) S.seek(p, to);
      },
      cancel() {
        if (dir) hud.hide(0);
      },
    };
  }
  sideways({
    grab(e: PointerEvent): SidewaysSession | null {
      const t = elOf(e.target),
        root = areaOf(t);
      if (!t || !root) return null;
      const o = areas.get(root)!,
        p = o.player(t);
      if (!p || p.state === 'failed' || !o.gestures || !o.seek(e)) return null;
      const el = o.width(p),
        idle: SidewaysSession = { el, fixed: true, move() {}, end() {}, cancel() {} };
      if (e.button === 2) return p === S.track ? cueSession(p, el, o.hud(p)) : idle;
      if (p !== S.track || !api.duration(p)) return idle;
      return session(p, el, o.hud(p));
    },
  });

  surface(ctx.main, {
    player: (t) => S.playerOf(t.closest('.page.media')),
    play: (t, p) => p.kind === 'video' || !!t.closest('.mv-cover,.deck-art,.mv-go'),
    width: (p) => p.node,
    gestures: false,
  });
  let awake: MediaPlayer | null = null,
    aim: MediaPlayer | null = null,
    asleep = 0;
  const panelOf = (p: MediaPlayer): HTMLElement | null => p.node.querySelector('.mv-panel');
  function stay(): void {
    clearTimeout(asleep);
    asleep = 0;
  }
  function wake(p: MediaPlayer): void {
    stay();
    if (awake !== p) awake?.node.classList.remove('mv-awake');
    awake = p;
    p.node.classList.add('mv-awake');
  }
  function doze(ms: number): void {
    clearTimeout(asleep);
    asleep = setTimeout(() => {
      asleep = 0;
      if (awake && panelOf(awake)?.matches(':active')) return doze(ms);
      awake?.node.classList.remove('mv-awake');
      awake = null;
    }, ms);
  }
  S.wake = (p) => {
    wake(p);
    doze(AWAKE);
  };
  const gate = hoverGate(() => aim && wake(aim));
  function away(): void {
    gate.stop();
    if (awake && !asleep) doze(LEAVE);
  }
  ctx.main.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType === 'touch') return;
      const p = S.playerOf(elOf(e.target)?.closest('.page.video')),
        panel = p && panelOf(p),
        r = panel?.getBoundingClientRect(),
        { clientX: x, clientY: y } = e;
      if (!r?.width || x < r.left - NEAR || x > r.right + NEAR || y < r.top - NEAR || y > r.bottom + NEAR)
        return away();
      if (p === awake) return stay();
      aim = p;
      gate.arm(panel!, { moved: true });
    },
    { passive: true },
  );
  ctx.main.addEventListener('pointerleave', (e) => e.pointerType !== 'touch' && away());
  ctx.main.addEventListener('pointerout', (e) => {
    const panel = e.pointerType !== 'touch' && elOf(e.target)?.closest('.mv-panel');
    if (panel && !panel.contains(elOf(e.relatedTarget))) away();
  });
  ctx.main.addEventListener(
    'pointerdown',
    (e) => {
      const p = e.pointerType !== 'mouse' && S.playerOf(elOf(e.target)?.closest('.page.video'));
      if (p) S.wake(p);
    },
    { passive: true },
  );
  S.hudAt = (el) => areas.get(areaOf(el)!)?.hud(S.track!) ?? S.hud;
  ctx.media.surface = surface;
  ctx.media.tap = click;
}
