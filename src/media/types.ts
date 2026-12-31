import type { Book, BookId, FavoritePlaylist, MediaKind, Page, PageKind, PageName, Seconds } from '../types/model.ts';
import type { PlayMerge, PlayScope, Stage, WindowRect, WindowSize } from '../types/prefs.ts';
import type { MediaResource } from '../types/provider.ts';
import type {
  BookArrange,
  FavoriteCurrent,
  FavoriteSummary,
  FileArrange,
  ListEdge,
  ListSwitchApi,
  TempPlaylistInfo,
} from '../types/lists.ts';

export interface MediaFileRef {
  book: Book;
  page: Page;
}
export interface MediaTimeRange {
  a: Seconds;
  b: Seconds;
}
export interface MediaTimelineSpan {
  book?: Book | null;
  page: Page;
  a: Seconds;
  b: Seconds;
}
export interface MediaTimeline {
  readonly spans: readonly MediaTimelineSpan[];
}
export interface MergeSpan {
  book: Book;
  page: Page;
  a: Seconds;
  b: Seconds;
}
export interface MergedTimeline extends MediaTimeline {
  readonly spans: readonly MergeSpan[];
  index: number;
  count: number;
}
export interface MergePending {
  known: number;
  total: number;
}
export interface MediaCue {
  start: number;
  end: number;
  text: string;
}

export type PlayerState = 'idle' | 'loading' | 'ready' | 'failed';
export type PlayOrigin = 'user' | 'scroll' | 'auto' | 'walk';
export type PressFrom = 'page' | 'bar';
export type StageWhere = 'page' | 'out';
export type VolumeIcon = 'volume-x' | 'volume-low' | 'volume';
export type RunMediaState = 'wait' | 'playing' | 'done' | 'failed' | 'away' | 'paused';
export type MediaNotifyType = 'play' | 'pause' | 'ended' | 'emptied' | 'time' | 'durationchange' | 'meta';

export interface PageNode extends HTMLElement {
  _dispose?: () => void;
}
export interface MediaHud {
  el: HTMLDivElement;
  show(name: string, text: string, ratio?: number | null, ms?: number): void;
  hide(ms?: number): void;
}
export type HudHost = Element | (() => Element);

export interface SeekBarTarget {
  bar: HTMLDivElement;
  fill: HTMLElement;
  knob: HTMLElement;
  line?: ((p: MediaPlayer) => MediaTimeline | null) | null;
  jump?: ((span: MediaTimelineSpan, s: Seconds) => void) | null;
  hold?: Seconds | null;
  axis?: MediaTimeline | null;
  left?: Seconds | null;
}
export interface SeekBarParts extends SeekBarTarget {
  line: ((p: MediaPlayer) => MediaTimeline | null) | null;
  jump: ((span: MediaTimelineSpan, s: Seconds) => void) | null;
  hold: Seconds | null;
}
export interface TimeBox {
  box: HTMLSpanElement;
  paint(left: Seconds | null | undefined): void;
  sync(p: MediaPlayer | null): void;
  labels(): void;
}

export interface PlayerControlState {
  disabled?: boolean;
  pressed?: boolean;
  icon?: string;
  label?: string;
}
export interface PlayerControl {
  id: string;
  icon: string;
  label: string;
  click?(p: MediaPlayer | undefined, api: PlayerApiCore, btn: HTMLButtonElement): void;
  state?(p: MediaPlayer, api: PlayerApiCore, btn: HTMLButtonElement): PlayerControlState | void;
}
export type PlayerDecorator = (p: MediaPlayer) => void;

export interface PlayerApiCore {
  play(p: MediaPlayer): void;
  pause(p: MediaPlayer): void;
  seek(p: MediaPlayer, s: Seconds): void;
  duration(p: MediaPlayer): Seconds | null;
  time(p: MediaPlayer): Seconds;
}
export interface WaveController {
  kick(): void;
  seen(v: boolean): void;
}
export interface MediaPlayer extends SeekBarParts {
  node: PageNode;
  book: Book;
  page: Page;
  kind: MediaKind;
  el: HTMLVideoElement | HTMLAudioElement;
  state: PlayerState;
  url: string | null;
  res: MediaResource | null;
  stamp: string | null;
  loadId: number;
  mountId: number;
  wantPlay: boolean;
  userPaused: boolean;
  done: boolean;
  by: PlayOrigin | null;
  visible: boolean;
  _line: { d: Seconds | null; a: Seconds | undefined; b: Seconds | undefined; tl: MediaTimeline } | null;
  screen: HTMLDivElement | null;
  subs: HTMLDivElement | null;
  big: HTMLSpanElement | null;
  fail: HTMLDivElement | null;
  note: HTMLDivElement | null;
  spin: HTMLElement | null;
  card: HTMLDivElement | null;
  wave: WaveController | null;
  clockEl: TimeBox;
}

export interface ReadFocus {
  book: Book;
  page: Page;
  i: number;
  kind: PageKind;
  player: MediaPlayer | null;
}
export interface PlayPosition {
  t: Seconds;
  d: Seconds | null;
  playing: boolean;
}

export interface MediaStage {
  where(): StageWhere;
  readonly container: HTMLElement | null;
  take(container: HTMLElement | null): void;
  drop(): void;
  screen(): HTMLDivElement | null;
}
export interface MediaSurfaceOptions {
  player(el: Element): MediaPlayer | null;
  gestures?: boolean;
  seek?(e: PointerEvent): boolean;
  play?(el: Element, p: MediaPlayer, at: PointerEvent | null): boolean;
  width?(p: MediaPlayer): Element;
  hud?(p: MediaPlayer): MediaHud;
  press?(p: MediaPlayer): void;
  tap?: boolean;
}
export interface MediaFollowApi {
  locate(item?: MediaFileRef | null): void;
  bind(btn: HTMLElement): void;
}
export interface MediaSubsApi {
  state(p: MediaPlayer): { disabled: boolean; pressed: boolean; label: string; menu: boolean };
  anchor(p: MediaPlayer | null, el: HTMLElement): void;
  press(p: MediaPlayer, el: HTMLElement): void;
  release(el: HTMLElement): void;
  cues(p: MediaPlayer): readonly MediaCue[] | null;
  open(p: MediaPlayer): boolean;
}
export interface MediaRunApi {
  playable(page: Page | null | undefined): boolean;
  first(): Page | null;
  play(page: Page, by?: PlayOrigin): void;
  autoplays(page: Page): boolean;
  busy(): boolean;
  state(page: Page): RunMediaState;
  pause(): void;
  handover(): void;
}

export type QueueEdge = ListEdge;
export type QueueJoin = 'up' | 'down' | 'both' | null;
export type QueueMarkKind = 'none' | 'mark';
export type QueueBookArrange = BookArrange;
export type QueueFileArrange = FileArrange;
export interface QueueEntry {
  book: Book;
  name: PageName;
}
export interface QueueItemView {
  book: Book;
  page: Page;
  kind: MediaKind;
  current: boolean;
  filtered: boolean;
  join: QueueJoin;
  marks: QueueMarkKind;
}
export interface QueueTrackInfo {
  book: Book;
  page: Page;
  kind: MediaKind;
  playing: boolean;
  by: PlayOrigin;
}
export type { TempPlaylistInfo, FavoriteSummary, FavoriteCurrent };
export interface QueueFavoritesApi extends ListSwitchApi {
  source(): string;
  tempId(): string;
  named(): readonly FavoritePlaylist[];
  flush(): void;
}
export interface MediaQueueApi {
  items(): QueueItemView[];
  track(): QueueTrackInfo | null;
  playing(): boolean;
  resume(item: MediaFileRef, time?: Seconds): void;
  play(item: MediaFileRef | null | undefined, opts?: { time?: Seconds | null }): void;
  opening(item: MediaFileRef): void;
  toggle(): void;
  step(d: number): void;
  prev(): void;
  next(): void;
  canStep(d: number): boolean;
  peek(d: number): QueueEntry | null;
  start(): void;
  remove(item: MediaFileRef | null | undefined): void;
  removeAll(list: readonly MediaFileRef[]): void;
  addBook(book: Book | null | undefined): number;
  locate(item?: MediaFileRef | null): void;
  move(list: readonly MediaFileRef[], to: QueueEdge | number): boolean;
  arrangeBooks(kind: QueueBookArrange, picked?: readonly MediaFileRef[]): Promise<boolean>;
  arrangeFiles(kind: QueueFileArrange, picked?: readonly MediaFileRef[]): Promise<boolean>;
  clear(): boolean;
  remap(book: BookId, map: ReadonlyMap<PageName, PageName | null>): void;
  readonly scope: PlayScope;
  readonly types: MediaKind[];
  readonly marked: boolean;
  readonly grouped: boolean;
  filtering(): boolean;
  setScope(v: PlayScope): void;
  setTypes(v: readonly MediaKind[]): void;
  setMarked(b: boolean): void;
  setGrouped(b: boolean): void;
  favorites: QueueFavoritesApi;
}

export interface MediaMergeApi {
  readonly on: boolean;
  readonly minutes: PlayMerge['minutes'];
  readonly force: boolean;
  set(v?: Partial<PlayMerge>): void;
  timelineOf(track: MediaFileRef | MediaPlayer | null | undefined, t?: Seconds): MergedTimeline | null;
  seek(span: { book?: Book | null; page?: Page | null } | null | undefined, t: Seconds): void;
  readonly pending: MergePending | null;
  watch(): () => void;
  prepared(): MediaFileRef | null;
  join(book: Book, page: Page): QueueJoin;
}

export interface MediaSelectEvent {
  type: string;
  player?: MediaPlayer | null;
  auto?: boolean;
  inView?: boolean;
}
export interface MediaState {
  players: Map<Element, MediaPlayer>;
  times: WeakMap<Page, Seconds>;
  controls: PlayerControl[];
  decorators: PlayerDecorator[];
  track: MediaPlayer | null;
  api: PlayerApiCore;
  playable(page: Page | null | undefined): page is Page;
  all(): MediaPlayer[];
  find(book: Book, page: Page): MediaPlayer | null;
  volume: number;
  muted: boolean;
  setVolume(v: unknown, hud?: MediaHud | null): void;
  stepVolume(d: number, hud?: MediaHud | null): void;
  setMuted(on: boolean): void;
  gain: number;
  setGain(v: number): void;
  sound(el: HTMLMediaElement): void;
  volIcon(): VolumeIcon;
  clipOf(p: MediaPlayer | null | undefined): MediaTimeRange | null;
  clipStart(p: MediaPlayer, t: Seconds): Seconds;
  clipAim(p: MediaPlayer, from: Seconds, to: Seconds): Seconds | null;
  savedPos(book: Book | null | undefined, page: Page): Seconds;
  resume(book: Book | null | undefined, page: Page): Seconds;
  entry(book: Book, page: Page): Seconds;
  reopen(book: Book, fresh: boolean): void;
  rest(page: Page, t: Seconds): void;
  forget(page: Page): void;
  remember(p: MediaPlayer, phase: 'begin' | 'play' | 'pause' | 'ended' | 'position'): void;
  goto(book: Book, page: Page, t: Seconds): void;
  hud: MediaHud;
  makeHud(host: HudHost): MediaHud;
  makeBar(get: () => MediaPlayer | null): SeekBarParts;
  makeTime(get: () => MediaPlayer | null, hud?: MediaHud): TimeBox;
  paintBar(parts: SeekBarTarget | MediaPlayer, p: MediaPlayer | null, at?: Seconds): string;
  paintLine(
    parts: SeekBarTarget | MediaPlayer,
    tl: MediaTimeline,
    book: Book | null | undefined,
    page: Page | null | undefined,
    t: Seconds,
  ): string;
  button(name: string, label: string, action: (e: MouseEvent) => unknown, cls?: string): HTMLButtonElement;
  playKeys(get: () => MediaPlayer | null): { open: HTMLButtonElement; play: HTMLButtonElement; sync(): void };
  build(node: PageNode | null, book: Book, page: Page, kind: MediaKind): MediaPlayer;
  progress(p: MediaPlayer, at?: Seconds): void;
  render(p: MediaPlayer): void;
  decorate(p: MediaPlayer): void;
  refreshAll(): void;
  moveTo(p: MediaPlayer, t: Seconds, opts?: { snap?: boolean }): Seconds;
  seek(p: MediaPlayer, t: Seconds): void;
  selfSeek(p: MediaPlayer, t: Seconds): void;
  posterEvent(p: MediaPlayer, event: 'reset' | 'meta' | 'seeking' | 'play'): void;
  load(p: MediaPlayer): Promise<void>;
  unload(p: MediaPlayer): void;
  dispose(p: MediaPlayer): void;
  start(p: MediaPlayer, opts?: { replay?: boolean; hop?: boolean }): void;
  lack(p: MediaPlayer, what: 'picture' | 'sound' | null): void;
  fix: { meta(p: MediaPlayer): void; release(p: MediaPlayer): void; volume(): void };
  stage: MediaStage;
  hosted(p: MediaPlayer | null | undefined): boolean;
  host(p: MediaPlayer, node: PageNode): void;
  playerOf(node: Element | null | undefined): MediaPlayer | null;
  letGo(p: MediaPlayer): void;
  unpark(p: MediaPlayer): void;
  seat(p: MediaPlayer): void;
  chooseStage(): void;
  stageChanged(): void;
  select(p: MediaPlayer | null, type?: string, opts?: { stay?: boolean }): void;
  release(p: MediaPlayer): void;
  after(e: MediaSelectEvent): void;
  stop(): void;
  inView(p: MediaPlayer): boolean;
  here(): MediaPlayer | null;
  pick(): MediaPlayer | null;
  focusFile(): ReadFocus | null;
  land(i: number, to?: number | null): void;
  cue(i: number): void;
  settleFocus(from?: number): void;
  focusSoon(): void;
  autoplayOn(): boolean;
  cancelAuto(): void;
  manual(): void;
  axisOf(p: MediaPlayer): MediaTimeline;
  axisGo(tl: MediaTimeline, u: Seconds, p: MediaPlayer): void;
  hold: {
    start(p: MediaPlayer | null | undefined, d: number, hud?: MediaHud): boolean;
    stop(): void;
  };
  press(p: MediaPlayer, from?: PressFrom): void;
  wake(p: MediaPlayer): void;
  mark(): void;
  markNow(): void;
  on(p: MediaPlayer): boolean;
  pause(p: MediaPlayer): void;
  changed(): void;
  notify(p: MediaPlayer, type: MediaNotifyType): void;
  finished(p: MediaPlayer, failed: boolean): void;
  claim(p: MediaPlayer): void;
  trail(old: MediaPlayer | null): void;
  watching(p: MediaPlayer | null): boolean;
  hudAt(el: Element): MediaHud;
  proceed(p: MediaPlayer, failed?: boolean): void;
  ensure(p: MediaPlayer): boolean | void;
  routeItems(): MediaFileRef[];
  playItem(book: Book, page: Page, opts?: { time?: Seconds | null; play?: boolean; hop?: boolean }): MediaPlayer | null;
  onDuration(p?: MediaPlayer): void;
  mergeNext(p: MediaPlayer): MergeNextTarget | null;
  takeWarm(book: Book, page: Page): MediaPlayer | null;
}

export interface MediaApi {
  here(): MediaPlayer | null;
  track(): MediaPlayer | null;
  stage: MediaStage;
  focus(): ReadFocus | null;
  land(i: number, to?: number | null): void;
  cue(i: number): void;
  settleFocus(from?: number): void;
  noteDuration(book: Book, page: Page, d: Seconds): void;
  reopen(book: Book, fresh: boolean): void;
  hud(host: HudHost): MediaHud;
  goto(book: Book, page: Page, s: Seconds): void;
  press(x: MediaPlayer | Element | null | undefined, from?: PressFrom): void;
  readonly volume: number;
  readonly muted: boolean;
  setVolume(v: unknown, hud?: MediaHud | null): void;
  stepVolume(d: number, hud?: MediaHud | null): void;
  setMuted(b: boolean): void;
  readonly gain: number;
  setGain(v: number): void;
  volIcon(): VolumeIcon;
  step(d: number): void;
  canStep(d: number): boolean;
  run: MediaRunApi;
  queue: MediaQueueApi;
  merge: MediaMergeApi;
  subs: MediaSubsApi;
  surface(root: Element, opts: MediaSurfaceOptions): () => void;
  tap(target: EventTarget | null): boolean;
  follow: MediaFollowApi;
  videoRow: HTMLElement;
}
export type BarMarkSeek = (t: Seconds, file?: { book?: Book | null; page: Page } | null) => void;

export interface PlayerApi {
  add(c: PlayerControl): void;
  controls(): PlayerControl[];
  seekBar(get: () => MediaPlayer | null): SeekBarParts;
  timeBox(get: () => MediaPlayer | null, hud?: MediaHud): TimeBox;
  paintBar(parts: SeekBarTarget | MediaPlayer, p: MediaPlayer | null, at?: Seconds): string;
  paintLine(
    parts: SeekBarTarget | MediaPlayer,
    tl: MediaTimeline,
    book: Book | null | undefined,
    page: Page | null | undefined,
    t: Seconds,
  ): string;
  decorate(fn: PlayerDecorator): void;
  refresh(): void;
  list(): MediaPlayer[];
  position(book: Book, page: Page): PlayPosition;
  api: PlayerApiCore;
  drawMarks?: (bar: HTMLElement, p: MediaPlayer | null, tl?: MediaTimeline | null, seek?: BarMarkSeek | null) => void;
}

export interface DeckFile {
  book: Book;
  page: Page;
  kind?: PageKind | null;
}
export interface DeckViewHandle {
  root: HTMLDivElement;
  screen: HTMLDivElement;
  ready: Promise<void>;
  destroy(): void;
}
export interface DeckFrame {
  can(): boolean;
  rect(): WindowRect;
  apply(r: WindowRect): void;
  chrome(): WindowSize;
}
export interface DeckEnterOptions {
  newWindow?: boolean;
  cold?: boolean;
  paused?: boolean;
  time?: Seconds;
}
export interface DeckOpenOptions {
  pause?: boolean;
}
export interface DeckApi {
  readonly on: boolean;
  enter(file?: DeckFile | null, opts?: DeckEnterOptions): void;
  exit(): void;
  open(file?: DeckFile | null, opts?: DeckOpenOptions): void;
  play(file?: MediaFileRef | null): void;
  stage(file?: MediaFileRef | null): Stage;
  spot(file: MediaFileRef): DOMRect | null;
  frame: DeckFrame;
}

export interface FileCardInfo {
  book: Book;
  page: Page;
  mark?: { id: string } | null;
}
export interface FileCardResolved extends FileCardInfo {
  el: HTMLElement;
}
export interface FileCardInstance {
  attach(box: HTMLElement, resolve: (target: Element) => FileCardResolved | null): void;
  show(el: HTMLElement | null | undefined, info: FileCardInfo | null | undefined): void;
  hide(): void;
  current(): HTMLElement | null;
}
export interface FileCardApi extends FileCardInstance {}

export interface MergeNextTarget {
  book: Book;
  page: Page;
  time: Seconds;
  same: boolean;
}
export interface MediaCtx {
  media: MediaApi;
  player: PlayerApi;
  artwork: {
    look(book: Book, page: Page): Promise<boolean>;
    skip(book: Book, page: Page): boolean;
    watch(el: Element, book: Book, page: Page): void;
  };
  pageHold: {
    start(d: number, p?: MediaPlayer | null, hud?: MediaHud): boolean;
    stop(): void;
  };
  deck: DeckApi;
  fileCard: FileCardApi;
}
