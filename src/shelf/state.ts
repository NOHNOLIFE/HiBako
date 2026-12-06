import type { Book, BookId, Place, SearchPreset, ShelfFilter } from '../types/model.ts';
import type { TileMode } from '../types/prefs.ts';
import type { HotTrackerHandle } from '../ui/tilekit.ts';
import type { PresetStore } from './presetstore.ts';
import type { ShelfViewTab } from './types.ts';

export interface ShelfCounts {
  shelf: number;
  library: number;
  all: number;
  expired: number;
}

export type FilterPart =
  { type: 'tag'; tag: string } | { type: 'pages' } | { type: 'rate' } | { type: 'marked' } | { type: 'kinds' };

export interface SetFilterOptions {
  preset?: string | null;
  inputs?: boolean;
  soon?: boolean;
}

export interface SetActiveOptions {
  focus?: boolean;
  scroll?: 'center' | 'nearest' | null;
  pointer?: boolean;
}

export interface TagCount {
  tag: string;
  n: number;
}

export interface ChipOptions {
  onclick?: ((e: MouseEvent) => void) | null;
  pressed?: boolean;
  count?: number;
  remove?: ((e: MouseEvent) => void) | null;
  plain?: boolean;
}

export interface CardEl extends HTMLElement {
  _pick: HTMLButtonElement;
  _sig?: string;
  _cover?: HTMLSpanElement;
  _hash?: string | null;
  _text?: boolean;
  _act?: string | null;
}

export interface ShelfState {
  draw(reason?: string): void;
  onEscape(fn: (e: KeyboardEvent) => boolean): void;
  changed(reason?: string): void;
  cardChanged(book: Book): void;
  drawSoon(reason: string): void;
  view: ShelfViewTab;
  lift(list: Book[]): Book[];
  arrangeAs(list: Book[]): Book[];
  saveAll(list: Book[], keys?: string[]): Promise<void>;
  toTop(list: Book[]): Promise<void>;
  move(list: Book[], place: Place): Promise<void>;
  inOrder(list: Book[]): Book[];
  drawSortBtn(): void;
  queue<T>(fn: () => T | PromiseLike<T>): Promise<T | void>;
  needs(book: Book, visible?: boolean): boolean;
  ensureCover(book: Book, visible?: boolean | 'back'): Promise<'busy' | void>;
  picFresh(book: Book): boolean;
  F: ShelfFilter;
  presets: PresetStore<SearchPreset>;
  inView(book: Book, view?: ShelfViewTab, expired?: (book: Book) => boolean): boolean;
  storeFilter(): void;
  flushFilter(): void;
  filtering(): boolean;
  extraFilters(): number;
  setFilter(next: Partial<ShelfFilter> | null | undefined, opts?: SetFilterOptions): void;
  filtered(expired?: (book: Book) => boolean): Book[];
  partText(part: FilterPart, filter?: ShelfFilter): string;
  describe(filter: ShelfFilter): string;
  shown: Book[];
  activeId: BookId | null;
  viewMode: TileMode;
  grid: HTMLDivElement;
  empty: HTMLDivElement;
  nodes: Map<BookId, CardEl>;
  setViewMode(mode: unknown): void;
  place(animate?: boolean): void;
  relayoutSoon(): void;
  mark(el: CardEl, on: boolean): void;
  setActive(id: BookId | null, opts?: SetActiveOptions): void;
  unpin?: () => void;
  hot: HotTrackerHandle;
  freshProgress(): void;
  tools?: (el: CardEl) => void;
  attachPeek(): void;
  ratioOf(book: Book): number;
  sig(book: Book): string;
  card(book: Book): CardEl;
  fill(el: CardEl, book: Book): void;
  cardActions(book: Book, expired: boolean, lost: number): HTMLSpanElement;
  queueable(book: Book, expired: boolean): boolean;
  addToQueue(list: Book[]): void;
  menuFor(): BookId | null;
  closeMenu(): void;
  actionKey(book: Book, expired: boolean, lost: number): string;
  rateButton(book: Book): HTMLButtonElement;
  closeRate(): void;
  openRate(book: Book, btn: HTMLElement): void;
  rating?: () => BookId | null;
  picked: Set<BookId>;
  picking(): boolean;
  paintPick(el: CardEl): void;
  clearPicks(): void;
  prunePicks(): void;
  pickedBooks(): Book[];
  drawBulk(counts?: ShelfCounts): void;
  panelOpen(): boolean;
  drawFilterUI(): void;
  clearFilters(): void;
  syncPresets(): void;
  drawSets(): void;
  editName(book: Book): void;
  allTags(filter?: (book: Book) => boolean): Array<[string, TagCount]>;
  chip(tag: string, opts?: ChipOptions): HTMLButtonElement | HTMLSpanElement;
  editTags(book: Book): void;
  restoreOne(book: Book): Promise<void>;
  restoreBatch(): Promise<void>;
}
