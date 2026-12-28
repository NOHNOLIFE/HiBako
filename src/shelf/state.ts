import type { Book, BookId, SearchPreset, ShelfFilter, TempSearch } from '../types/model.ts';
import type { LibScope, ListView, RowView } from '../types/prefs.ts';
import type { ActionAt, BulkGroups, BulkItem } from '../types/panes.ts';
import type { Tier } from '../core/tilespec.ts';
import type { TempInfo, TempStore } from '../core/tempstore.ts';
import type { PresetStore } from './presetstore.ts';
import type { ShelfViewTab } from './types.ts';

export type TempSearchInfo = TempInfo<TempSearch>;

export interface ShelfCounts {
  shelf: number;
  library: number;
  expired: number;
}

export type FilterPart =
  | { type: 'tag'; tag: string }
  | { type: 'pages' }
  | { type: 'rate' }
  | { type: 'marked' }
  | { type: 'kinds' }
  | { type: 'states' };

export interface SetFilterOptions {
  preset?: string | null;
  inputs?: boolean;
  soon?: boolean;
}

export interface SetActiveOptions {
  focus?: boolean;
  scroll?: 'center' | 'nearest' | null;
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
  _fill?: string;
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
  reveal?: BookId;
  scope: LibScope;
  lift(list: Book[]): Book[];
  arrangeAs(list: Book[]): Book[];
  saveAll(list: Book[], keys?: string[]): Promise<void>;
  toTop(list: Book[]): Promise<void>;
  toBottom(list: Book[]): Promise<void>;
  reorder(list: Book[]): Promise<void> | void;
  shelve(list: Book[]): Promise<void>;
  unshelve(list: Book[]): Promise<void>;
  archive(list: Book[], on: boolean): Promise<void>;
  inOrder(list: Book[]): Book[];
  drawSortBtn(): void;
  queue<T>(fn: () => T | PromiseLike<T>): Promise<T | void>;
  needs(book: Book, visible?: boolean): boolean;
  ensureCover(book: Book, visible?: boolean | 'back'): Promise<'busy' | void>;
  picFresh(book: Book): boolean;
  F: ShelfFilter;
  presets: PresetStore<SearchPreset>;
  tempSearch: TempStore<ShelfFilter, TempSearch>;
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
  viewMode: ListView;
  grid: HTMLDivElement;
  empty: HTMLDivElement;
  nodes: Map<BookId, CardEl>;
  setLook(): void;
  place(): void;
  relayoutSoon(): void;
  mark(el: CardEl, on: boolean): void;
  setActive(id: BookId | null, opts?: SetActiveOptions): void;
  unpin(): void;
  tier(): Tier;
  picking(): boolean;
  pickedBooks(): Book[];
  clearPicks(): void;
  batch(): Book[] | null;
  freshProgress(): void;
  tools?: (el: CardEl) => void;
  openBook(book: Book): void;
  ratioOf(book: Book): number;
  sig(book: Book): string;
  card(book: Book, row: RowView | null): CardEl;
  fill(el: CardEl, book: Book): void;
  kindSig(book: Book): string;
  kindChip(book: Book): HTMLElement | null;
  showDetail(book: Book): void;
  editSources(book: Book): void;
  cardActions(book: Book, expired: boolean, lost: number): HTMLSpanElement;
  solo(book: Book): readonly BulkItem[];
  queueable(book: Book, expired: boolean): boolean;
  addToQueue(list: Book[]): void;
  docable(book: Book, expired: boolean): boolean;
  addToDocs(list: Book[]): void;
  closeMenu(): void;
  actionKey(book: Book, expired: boolean, lost: number): string;
  rateButton(book: Book): HTMLButtonElement;
  closeRate(): void;
  openRate(list: readonly Book[], anchor: HTMLElement | null): void;
  rating?: () => BookId | null;
  bulkMenu(chosen: Book[]): BulkGroups;
  removeBooks(list: Book[]): Promise<void>;
  addToShelf(list: readonly Book[], at: ActionAt): void;
  panelOpen(): boolean;
  drawFilterUI(): void;
  clearFilters(): void;
  syncDrawer(): void;
  showBar(): void;
  syncPresets(): void;
  drawSets(): void;
  toggleSets(): void;
  toggleScope(): void;
  editName(book: Book): void;
  allTags(filter?: (book: Book) => boolean): Array<[string, TagCount]>;
  chip(tag: string, opts?: ChipOptions): HTMLButtonElement | HTMLSpanElement;
  editTags(list: readonly Book[]): void;
  restoreOne(book: Book): Promise<unknown>;
}
