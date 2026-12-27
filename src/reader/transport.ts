import type { Ctx } from '../types/ctx.ts';
import type { LoopMode, PlayMode } from '../types/prefs.ts';
import type { TransportDriver } from './types.ts';
import { BOOST, boosted, modeOf, rateOf, loopOf } from '../core/control.ts';
import { install as folding } from './fold.ts';

interface TransportState {
  mode: PlayMode;
  scrollRate: number;
  playRate: number;
  single: boolean;
  loop: LoopMode;
  running: boolean;
}
type SettingField = Exclude<keyof TransportState, 'running'>;
type TransportPrefKey = 'playMode' | 'scrollRate' | 'playRate' | 'singleFile' | 'loopMode';
type FieldMap = { [K in SettingField]: readonly [TransportPrefKey, (v: unknown) => TransportState[K]] };

const FIELDS: FieldMap = {
  mode: ['playMode', modeOf],
  scrollRate: ['scrollRate', (v) => rateOf(v, 'scroll')],
  playRate: ['playRate', (v) => rateOf(v, 'play')],
  single: ['singleFile', (v) => v !== false],
  loop: ['loopMode', loopOf],
};

export function install(ctx: Ctx): void {
  const { get, put } = ctx;
  const putPref = put;
  const state: TransportState = {
    mode: 'mixed',
    scrollRate: 1,
    playRate: 1,
    single: true,
    loop: 'book',
    running: false,
  };
  for (const field of Object.keys(FIELDS) as SettingField[]) {
    const [key, norm] = FIELDS[field];
    ctx.prefs.runtime(key);
    (state as Record<SettingField, TransportState[SettingField]>)[field] = norm(get(key));
  }
  const drivers = new Map<PlayMode, TransportDriver>();
  let active: PlayMode | null = null,
    boost = 1;
  const effective = (): PlayMode => (drivers.has(state.mode) ? state.mode : 'media');
  function running(on: boolean): void {
    if (!on) active = null;
    if (state.running === on) return;
    state.running = on;
    ctx.host.system.keepAwake(on);
    ctx.emit('transport', 'running');
  }
  function set<K extends SettingField>(field: K, value: unknown): void {
    const [key, norm] = FIELDS[field],
      v = norm(value);
    if (state[field] === v) return;
    state[field] = v;
    putPref(key, v);
    ctx.emit('transport', field);
  }
  function start(): boolean {
    const name = effective(),
      d = drivers.get(name),
      book = ctx.current;
    if (!d) return false;
    if (book && ctx.fold.on && !ctx.fold.fits(book)) {
      const to = ctx.fold.next(1, book);
      if (!to) {
        ctx.fold.none();
        return false;
      }
      ctx.select(to, { auto: true });
    }
    active = name;
    const ok = d.start() !== false;
    running(ok);
    return ok;
  }
  function stop(): void {
    const d = drivers.get(active ?? effective());
    running(false);
    d?.stop();
  }
  ctx.transport = {
    get mode() {
      return state.mode;
    },
    get scrollRate() {
      return state.scrollRate;
    },
    get playRate() {
      return state.playRate;
    },
    get single() {
      return state.single;
    },
    get loop() {
      return state.loop;
    },
    get running() {
      return state.running;
    },
    get boost() {
      return boost;
    },
    setBoost(on) {
      boost = on ? BOOST : 1;
      ctx.emit('transport', 'boost');
    },
    speed(kind) {
      const rate = kind === 'scroll' ? state.scrollRate : state.playRate;
      return boost > 1 ? boosted(kind, rate) : rate;
    },
    setMode: (m) => set('mode', m),
    setScrollRate: (x) => set('scrollRate', x),
    setPlayRate: (x) => set('playRate', x),
    setSingle: (b) => set('single', !!b),
    setLoop: (v) => set('loop', v),
    start,
    stop,
    toggle() {
      if (state.running) stop();
      else start();
    },
    drive(mode, driver) {
      drivers.set(mode, driver);
    },
    report(name, on) {
      const eff = effective();
      if (name !== eff) return;
      if (on) active = eff;
      running(!!on);
    },
  };
  folding(ctx);
}
