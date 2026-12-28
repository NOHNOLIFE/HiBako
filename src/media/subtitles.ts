import type { Book } from '../types/model.ts';
import type { Ctx } from '../types/ctx.ts';
import type { MediaPlayer, PlayerControl } from './types.ts';
import { withTimeout } from '../core/async.ts';
import { extend } from '../core/lang.ts';
import { fileOf, defaultSub } from '../core/model.ts';
import { subsOf } from '../core/sidecars.ts';
import { decodeSubs, parseSubs, cuesAt, cueLine } from '../core/subtitles.ts';
import type { Cue } from '../core/subtitles.ts';
import { background } from '../core/books.ts';
import { upsertByPage, positionNames } from './position.ts';
import { sublist } from './sublist.ts';
import { placePop } from '../ui/placepop.ts';
import { t } from '../core/locale.ts';
import { make, icon, say } from '../ui/dom.ts';
import { setName } from '../ui/names.ts';
import type { Named } from '../ui/names.ts';

interface VideoFrameElement extends HTMLMediaElement {
  requestVideoFrameCallback?(cb: () => void): number;
  cancelVideoFrameCallback?(id: number): void;
}
type PopoverWithSource = HTMLElement & {
  showPopover(options?: { source?: HTMLElement }): void;
};
interface SubCacheEntry {
  stamp: string;
  cues: Cue[];
}
interface SubState {
  box: HTMLDivElement;
  cue: HTMLDivElement;
  file: string | null;
  cues: Cue[] | null;
  loading: boolean;
  token: number;
  frame: number;
  sig: string;
  run: Animation | null;
  from: number;
}

extend({
  mvSubs: ['Subtitles', '字幕', '字幕', '자막'],
  mvSubsNone: ['No subtitles', '没有字幕', '字幕なし', '자막 없음'],
  mvSubsOff: ['Off', '关闭', 'オフ', '끄기'],
  mvSubsUnreadable: [
    "Can't read the subtitle file",
    '无法读取字幕文件',
    '字幕ファイルを読み込めません',
    '자막 파일을 읽을 수 없습니다',
  ],
});
const CACHE = 32,
  READ = 20000,
  PACE = 60;

export function install(ctx: Ctx): void {
  const { get, put } = ctx;
  let on = get('subs') !== false;
  const cache = new Map<string, SubCacheEntry>(),
    state = new WeakMap<MediaPlayer, SubState>(),
    failed = new Set<string>(),
    list = sublist(ctx);
  function chosen(p: MediaPlayer): string | null {
    const list = subsOf(p.page);
    if (!list.length) return null;
    const e = p.book.subPick.find((x) => x?.page === p.page.name);
    return e && list.includes(e.f) ? e.f : defaultSub(fileOf(p.page), list);
  }
  function choose(p: MediaPlayer, file: string): void {
    const book = p.book,
      next = upsertByPage(book.subPick, positionNames(book), p.page.name, { f: file });
    if (next) {
      book.subPick = next;
      void background([book], ['subPick']);
    }
    for (const q of ctx.player.list()) if (q.book === book && q.page === p.page) show(q);
  }
  function setup(p: MediaPlayer): SubState | null {
    let s = state.get(p);
    if (s) return s;
    const box = p.subs;
    if (!box) return null;
    const cue = make('div', 'mv-cue');
    cue.hidden = true;
    box.append(cue);
    s = {
      box,
      cue,
      file: null,
      cues: null,
      loading: false,
      token: 0,
      frame: 0,
      sig: subsOf(p.page).join('\n'),
      run: null,
      from: 0,
    };
    state.set(p, s);
    const el = p.el,
      tick = () => draw(p);
    for (const type of ['timeupdate', 'seeking', 'seeked', 'ratechange', 'pause', 'ended'])
      el.addEventListener(type, tick);
    el.addEventListener('play', () => {
      tick();
      frames(p);
    });
    el.addEventListener('emptied', () => {
      list.drop(p);
      stopFrames(p);
      s.token++;
      s.loading = false;
      s.cues = null;
      s.file = null;
      draw(p);
    });
    return s;
  }
  function frames(p: MediaPlayer): void {
    const s = state.get(p),
      el = p.el as VideoFrameElement;
    if (!on || !s?.cues?.length || !el.requestVideoFrameCallback || s.frame) return;
    const req = el.requestVideoFrameCallback.bind(el);
    const step = () => {
      s.frame = 0;
      draw(p);
      if (on && !el.paused && !el.ended && s.cues?.length) s.frame = req(step);
    };
    s.frame = req(step);
  }
  function stopFrames(p: MediaPlayer): void {
    const s = state.get(p);
    if (s?.frame) (p.el as VideoFrameElement).cancelVideoFrameCallback?.(s.frame);
    if (s) s.frame = 0;
  }
  function draw(p: MediaPlayer): void {
    const s = state.get(p);
    if (!s) return;
    if (p.kind === 'audio') return drawLine(p, s);
    const text =
      on && s.cues && p.state === 'ready'
        ? cuesAt(s.cues, p.el.currentTime)
            .map((c) => c.text)
            .join('\n')
        : '';
    if (s.cue.textContent !== text) s.cue.textContent = text;
    s.cue.hidden = !text;
  }
  function drawLine(p: MediaPlayer, s: SubState): void {
    const { cue, box } = s,
      { currentTime: t, playbackRate } = p.el,
      cues = using(p),
      line = cues && cueLine(cues, t),
      text = line?.text ?? '';
    p.node.classList.toggle('mv-cued', !!line);
    box.classList.toggle('mv-hold', !!line?.hold);
    if (cue.textContent !== text || (line && s.from !== line.start)) {
      cue.textContent = text;
      cue.hidden = !text;
      s.run?.cancel();
      s.run = null;
      box.classList.remove('mv-long');
      s.from = line?.start ?? 0;
      if (line && box.clientWidth && cue.scrollWidth > box.clientWidth) {
        box.classList.add('mv-long');
        const over = cue.scrollWidth - box.clientWidth,
          len = Math.min(60, line.end - line.start);
        s.run = cue.animate(
          { transform: ['none', `translateX(${-over}px)`] },
          { delay: Math.min(1, len * 0.15) * 1000, duration: Math.min(over / PACE, len * 0.7) * 1000, fill: 'both' },
        );
      }
    }
    if (!s.run) return;
    const at = (t - s.from) * 1000;
    if (Math.abs(Number(s.run.currentTime) - at) > 300) s.run.currentTime = at;
    if (s.run.playbackRate !== playbackRate) s.run.playbackRate = playbackRate;
  }
  async function show(p: MediaPlayer): Promise<void> {
    const s = setup(p);
    if (!s) return;
    const file = p.state === 'ready' ? chosen(p) : null;
    if (!file) {
      list.drop(p);
      s.cues = null;
      s.file = null;
      draw(p);
      return;
    }
    if (s.file === file && (s.cues || s.loading)) {
      draw(p);
      if (!p.el.paused) frames(p);
      return;
    }
    list.drop(p);
    s.file = file;
    s.cues = null;
    draw(p);
    const token = ++s.token,
      key = p.book.id + '\n' + p.page.name + '\n' + file;
    s.loading = true;
    try {
      const f = await ctx.resolver.openText(p.book, p.page, { kind: 'sub', file });
      if (!f) throw new DOMException('', 'NotFoundError');
      const stamp = f.stamp;
      let hit = cache.get(key);
      if (hit?.stamp !== stamp) {
        const text = decodeSubs(await withTimeout(f.bytes(), READ), ctx.lang, ctx.host.system.languages());
        hit = { stamp, cues: parseSubs(text, file) };
      }
      cache.delete(key);
      cache.set(key, hit);
      while (cache.size > CACHE) {
        const first = cache.keys().next().value;
        if (first === undefined) break;
        cache.delete(first);
      }
      if (token !== s.token) return;
      s.cues = hit.cues;
    } catch (e: unknown) {
      if (token !== s.token) return;
      const old = cache.get(key);
      s.cues = old?.cues ?? [];
      if (on && !old && !failed.has(key)) {
        failed.add(key);
        say(t('mvSubsUnreadable'));
      }
      const errName = (e as { name?: string } | null)?.name ?? '';
      if (!['NotFoundError', 'NotAllowedError', 'NotReadableError', 'TimeoutError', 'SecurityError'].includes(errName))
        console.warn(e);
    } finally {
      if (token === s.token) s.loading = false;
    }
    draw(p);
    if (!p.el.paused) frames(p);
    ctx.emit('media', 'controls');
  }
  ctx.player.decorate((p) => {
    setup(p);
    show(p);
  });
  const using = (p: MediaPlayer): Cue[] | null => {
    const s = state.get(p);
    return on && p.state === 'ready' && s?.cues?.length ? s.cues : null;
  };
  ctx.media.subs = {
    state: status,
    anchor,
    press,
    release,
    cues: using,
    open: (p) => p.state === 'ready' && list.open(p, state.get(p)?.cues),
  };

  const menu = make('div', 'menu-pop mv-subs-pop');
  menu.popover = 'auto';
  menu.setAttribute('role', 'menu');
  menu.dataset.nodrag = '';
  document.body.append(menu);
  let owner: { p: MediaPlayer; b: HTMLElement } | null = null,
    downOpen: HTMLElement | null = null;
  menu.addEventListener('beforetoggle', (e) => {
    if (e.newState === 'closed') {
      owner?.b.setAttribute('aria-expanded', 'false');
      owner = null;
    }
  });
  document.addEventListener(
    'pointerdown',
    (e) => {
      const target = e.target instanceof Element ? e.target : null;
      downOpen =
        menu.matches(':popover-open') && owner && target?.closest('[data-control="subs"]') === owner.b ? owner.b : null;
    },
    true,
  );
  function item(label: Named, checked: boolean, act: () => void): HTMLButtonElement {
    const b = make('button', 'sp-item');
    b.setAttribute('role', 'menuitemradio');
    b.setAttribute('aria-checked', String(checked));
    const name = make('span');
    setName(name, label);
    b.append(icon('check'), name);
    b.onclick = () => {
      menu.hidePopover();
      act();
    };
    return b;
  }
  function openMenu(p: MediaPlayer, btn: HTMLElement): void {
    const cur = chosen(p);
    if (menu.matches(':popover-open')) menu.hidePopover();
    owner = { p, b: btn };
    btn.setAttribute('aria-expanded', 'true');
    menu.replaceChildren(
      item(t('mvSubsOff'), !on, () => setOn(false)),
      ...subsOf(p.page).map((f) =>
        item({ name: f }, on && f === cur, () => {
          if (f !== cur) choose(p, f);
          setOn(true);
        }),
      ),
    );
    try {
      (menu as PopoverWithSource).showPopover({ source: btn });
    } catch {
      menu.showPopover();
    }
    placePop(btn, menu);
  }
  function setOn(v: boolean): void {
    v = !!v;
    if (v === on) return;
    on = v;
    put('subs', on);
    apply();
  }
  function apply(): void {
    for (const p of ctx.player.list()) show(p);
    ctx.player.refresh();
  }
  ctx.prefs.runtime('subs', true);
  function status(p: MediaPlayer) {
    const n = subsOf(p.page).length;
    return { disabled: !n, pressed: !!n && on, label: n ? 'mvSubs' : 'mvSubsNone', menu: n > 1 };
  }
  function release(el: HTMLElement) {
    if (owner?.b === el) {
      if (menu.matches(':popover-open')) menu.hidePopover();
      owner = null;
    }
    if (downOpen === el) downOpen = null;
  }
  function anchor(p: MediaPlayer | null, el: HTMLElement) {
    el.dataset.control = 'subs';
    const multi = p && status(p).menu;
    if (owner?.b === el && (owner.p !== p || !multi)) release(el);
    if (multi) {
      el.setAttribute('aria-haspopup', 'menu');
      el.setAttribute('aria-expanded', String(owner?.b === el));
    } else {
      el.removeAttribute('aria-haspopup');
      el.removeAttribute('aria-expanded');
    }
  }
  function press(p: MediaPlayer, b: HTMLElement) {
    const wasOpen = downOpen === b;
    downOpen = null;
    const s = status(p);
    if (s.disabled || p.state === 'failed') return;
    if (!s.menu) return setOn(!on);
    if (owner?.b === b && menu.matches(':popover-open')) return menu.hidePopover();
    if (!wasOpen) openMenu(p, b);
  }
  const control: PlayerControl = {
    id: 'subs',
    icon: 'subtitles',
    label: 'mvSubs',
    click(p, _api, b) {
      if (p) press(p, b);
    },
    state(p, _api, b) {
      if (b) anchor(p, b);
      return status(p);
    },
  };
  ctx.player.add(control);
  const again = (book?: Book, picked = false): void => {
    let any = false;
    for (const p of ctx.player.list()) {
      const s = state.get(p),
        sig = subsOf(p.page).join('\n');
      if (!s || (book && p.book !== book) || (s.sig === sig && !picked)) continue;
      s.sig = sig;
      show(p);
      any = true;
    }
    if (any) ctx.player.refresh();
  };
  ctx.on('books', () => again());
  ctx.on('synced', (book, keys) => {
    if (keys.includes('subPick') || keys.includes('pages')) again(book, keys.includes('subPick'));
  });
}
