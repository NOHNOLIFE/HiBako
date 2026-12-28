import type { Book, BookId, MediaKind, Page, PlaylistRun, ReadingAnchor, Seconds } from '../types/model.ts';
import type { KeyHandler } from '../types/runtime.ts';
import type { DocIntent } from '../types/doc.ts';
import type { LibScope, LoopMode, PlayMode } from '../types/prefs.ts';
import type { ImageOpenOptions, ImageResource } from '../types/provider.ts';
import type { OverviewPage, Route } from '../types/route.ts';
import type { OverviewSheet } from '../types/panes.ts';
import type { BarHandle, BottomBar, TopBar } from '../types/bars.ts';
import type { CropRect } from '../types/imagejob.ts';

export interface ThumbView {
  url: string;
  w: number;
  h: number;
}
export interface MadeThumb {
  blob: Blob;
  w: number;
  h: number;
  iw: number;
  ih: number;
}
export type FrameTier = 'point' | 'show' | 'back';
export interface FrameBlob {
  blob: Blob;
  w: number;
  h: number;
  src: string;
}
export interface FramesApi {
  capture(
    book: Book,
    page: Page,
    tier: 'point' | 'show',
    width: number,
    points: () => Promise<readonly number[]>,
  ): Promise<Array<MadeThumb | null>>;
  show(slot: Element, book: Book, page: Page, visible: boolean): void;
  want(book: Book, page: Page, signal?: AbortSignal | null, tier?: FrameTier): Promise<ThumbView | null>;
  get(book: Book, page: Page, opts?: { tier?: FrameTier }): Promise<FrameBlob | null | symbol>;
  cached(book: Book, page: Page): Promise<ThumbView | null>;
  quiet(): Promise<void>;
  touches(book: Book, page: Page, keys: readonly string[]): boolean;
  readonly BUSY: symbol;
}
export interface SelectOptions {
  auto?: boolean;
  keep?: boolean;
  quiet?: boolean;
  resume?: boolean;
}

export interface PagePos {
  i: number;
  f: number;
}
export interface PageTarget {
  i: number;
  x?: number;
  f?: number;
}
export interface ViewTarget {
  goal: PageTarget;
  end: boolean;
  top: number;
  anchor?: ReadingAnchor;
  focus: number | null;
}
export type FoldRun = [start: number, end: number];
export interface FoldResult {
  hide: Uint8Array;
  gone?: Uint8Array | null;
  runs: FoldRun[];
  sig: string;
}
export type ZoneSide = 'top' | 'end';
export type PageNodeElement = HTMLDivElement;
export interface EdgeZoneElement extends HTMLDivElement {
  mvWhich: ZoneSide;
}
export interface ReaderPane {
  el: HTMLElement;
  strip: HTMLElement;
  slots: Map<number, PageNodeElement>;
  starts: number[];
}
export interface ViewPosition {
  i: number;
  n: number;
  ratio: number;
}

export interface ViewHooks {
  focus?: () => number;
  image: (book: Book, page: Page, opts?: ImageOpenOptions) => Promise<ImageResource>;
  failed: (e: unknown, again: () => void) => (Node | string)[];
  spin?: () => HTMLElement;
  progress: () => void;
  measured: () => void;
  laid?: () => void;
  media?: (node: HTMLElement, book: Book, page: Page, kind: 'video' | 'audio', visible: boolean) => void;
  doc?: (node: HTMLElement, book: Book, page: Page, visible: boolean) => void;
  follow?: () => void;
  fold?: (book: Book) => FoldResult | null;
}
export interface ReaderView {
  main: HTMLElement;
  hooks: ViewHooks;
  fit: boolean | 'auto';
  multiImage: boolean;
  readonly rtl: boolean;
  setRtl(on: boolean): void;
  selected: number;
  groupEnd(i: number): number;
  groupSize(i: number): number;
  navigate(d: number, axis?: 'x' | 'y'): number;
  local(
    i: number,
    preview?: boolean,
  ): { axis: 'x' | 'y'; offset: number; max: number; span: number; dir: 1 | -1; left: number } | null;
  pan(i: number, delta: number): boolean;
  readonly weights: number[];
  freezeScale(freeze: boolean): void;
  progressAt(i: number, f: number, x?: number): number;
  seekAt(r: number): PageTarget | null;
  book: Book | null;
  single: boolean;
  panes: [ReaderPane];
  zones: EdgeZoneElement[];
  folded: FoldResult | null;
  base: number;
  goal: number | null;
  go: ((pos: PageTarget, focus: number | null) => number | null) | null;
  previousTop: number | undefined;
  correctedTop: number;
  top: number;
  readonly activity: number | null;
  readonly height: number;
  readonly max: number;
  readonly atStart: boolean;
  readonly atEnd: boolean;
  ending(at?: boolean): boolean;
  scrollTo(y: number, smooth?: boolean): void;
  total(): number;
  sized(page: Page, w: number, h: number): void;
  stripH(page: Page): number;
  pause(): void;
  resume(): void;
  refold(anchor?: ReadingAnchor | null, fix?: (() => void) | null): boolean;
  busy(): boolean;
  loading(): Page | null;
  prepare(from: number, to: number): boolean;
  discardPrepared(): void;
  display(i: number): 'wait' | 'failed' | 'shown';
  show(book: Book | null, anchor?: ReadingAnchor | null): void;
  anchor(h?: number): ReadingAnchor | null;
  setSingle(on: boolean): void;
  layout(anchor?: ReadingAnchor | null, stick?: boolean): void;
  relayout(): void;
  position(): ViewPosition | null;
  resolve(pos: number | PageTarget, focus?: number | null): ViewTarget;
  commit(target: ViewTarget): void;
  jump(pos: PageTarget): void;
  place(pos: PageTarget): void;
  fromPreview(i: number): void;
  focused(): number;
  follow(): void;
  schedule(): void;
  onScroll(fn: () => void): () => void;
  paint(): void;
}

export type ActionFn = () => unknown;
export interface ActionTable {
  shelf: () => void;
  help: () => void;
  prev: () => void;
  next: () => void;
  fit: (value?: boolean | 'auto') => void;
  full: () => Promise<void>;
  [name: string]: ActionFn;
}
export type Actions = ActionTable & {
  setCover?: (player?: unknown) => unknown;
  copyFile: () => Promise<void>;
  setVideoArt?: (player?: unknown) => unknown;
};

export interface TransportDriver {
  start(): boolean | void;
  stop(): void;
}
export interface TransportApi {
  readonly mode: PlayMode;
  readonly scrollRate: number;
  readonly playRate: number;
  readonly single: boolean;
  readonly loop: LoopMode;
  readonly running: boolean;
  readonly boost: number;
  setBoost(on: boolean): void;
  speed(kind: 'scroll' | MediaKind): number;
  setMode(m: PlayMode): void;
  setScrollRate(x: number): void;
  setPlayRate(x: number): void;
  setSingle(b: boolean): void;
  setLoop(v: LoopMode): void;
  start(): boolean;
  stop(): void;
  toggle(): void;
  drive(mode: PlayMode, driver: TransportDriver): void;
  report(name: string, on: boolean): void;
}

export interface SingleApi {
  readonly active: boolean;
  index(): number;
  go(i: number): boolean;
  next(): boolean;
  prev(): boolean;
}

export interface FoldApi {
  readonly on: boolean;
  hides(book: Book | null | undefined): ((i: number) => boolean) | null;
  hidden(i: number, book?: Book | null): boolean;
  gone(i: number, book?: Book | null): boolean;
  fits(book: Book | null | undefined): boolean;
  next(d: number, book?: Book | null): Book | null;
  count(): number;
  tell(): void;
  guard(book: Book, i: number, run: () => void): void;
  none(): void;
}

export type MotionCancelReason = 'user' | 'taken' | 'book' | 'stop';
export interface MotionToOptions {
  focus?: number | null;
  cue?: boolean;
  keepInView?: boolean;
  far?: boolean;
  instant?: boolean;
  owner?: string;
  done?: (() => void) | null;
  cancel?: ((why: MotionCancelReason) => void) | null;
  now?: number;
}
export interface MotionApi {
  readonly goal: number | null;
  readonly owner: string | null;
  readonly sliding: boolean;
  here(): { y: number; moves: number };
  calm(owner: string, now?: number): number;
  cruise(y: number, now?: number, owner?: string): void;
  to(target: number | PageTarget, opts?: MotionToOptions): number | null;
  stop(owner?: string): void;
}

export interface NavApi {
  back(): boolean;
  forward(): boolean;
  note(auto?: boolean): void;
}

export interface WindowPageIntent {
  name: string;
  t?: Seconds;
  f?: number;
  x?: number;
}
export interface WindowDeckIntent {
  book?: BookId;
  page?: string;
  t?: Seconds;
  play?: boolean;
}
export interface WindowShelfIntent {
  view?: 'shelf' | 'library' | 'expired';
  scope?: LibScope;
}
export interface WindowIntent {
  clone?: true;
  ids?: readonly BookId[];
  shelf?: string | null;
  tempId?: string;
  playlist?: string | null;
  tempListId?: string;
  listRuns?: readonly PlaylistRun[];
  book?: BookId | null;
  page?: WindowPageIntent;
  shelve?: boolean;
  deck?: WindowDeckIntent;
  doc?: DocIntent;
  openShelf?: WindowShelfIntent;
  openOverview?: OverviewPage;
}

export interface ReaderCtx {
  readonly current: Book | null;
  select(book: Book | null, opts?: SelectOptions): void;
  readingList(book?: Book | null): Book[];
  flush(): void;
  openWindow(intent?: WindowIntent): void;
  view: ReaderView;
  actions: Actions;
  canCopyFile(): string | null;
  keys: KeyHandler[];
  getThumb(key: string): Promise<ThumbView | null>;
  saveThumb(key: string, rec: { blob: Blob; w: number; h: number }): Promise<void>;
  makeThumb(src: Blob | ImageResource, opts?: { size?: number; crop?: CropRect | null }): Promise<MadeThumb>;
  transport: TransportApi;
  engine: { ended(page: Page): void; goto(i: number): void };
  single: SingleApi;
  route: Route;
  topBar: Pick<TopBar, 'bar' | 'head' | 'name' | 'meta' | 'show' | 'pinned'>;
  bottomBar: BottomBar;
  controlBar: BarHandle;
  fold: FoldApi;
  frames: FramesApi;
  motion: MotionApi;
  nav: NavApi;
  overview: Record<OverviewPage, OverviewSheet>;
}
