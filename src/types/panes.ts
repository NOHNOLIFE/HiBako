import type { Book, Page, PageKind } from './model.ts';
import type { Density, ListView, LookKey, RowView, TileMode } from './prefs.ts';
import type { MainPage, SheetPage } from './route.ts';

export interface ListGroup<T> {
  readonly key: string;
  readonly n: number;
  items(): readonly T[];
  name?(): string | Page;
  virt?: boolean;
  now?: boolean;
}
export interface ListRef {
  group: string;
  key: string;
}
export interface ActionAt {
  host: HTMLElement;
  anchor(): HTMLElement;
  close(refocus?: boolean): void;
}
export interface BulkItem {
  id: string;
  icon: string;
  label: string;
  run(at: ActionAt): unknown;
  stay?: boolean;
  why?: string;
  cls?: string;
  pressed?: boolean;
  n?: number;
}
export interface ActionRow {
  name: string;
  items: readonly BulkItem[];
}
export type BulkGroups = readonly (ActionRow | readonly BulkItem[])[];
export interface ListEdit<T> {
  picked: string;
  scope?(): unknown;
  skip?(item: T): boolean;
  menu(chosen: T[], exit: () => void): BulkGroups;
  filtering?(): boolean;
  popped?(open: boolean): void;
  sorts?(): boolean;
  why?(chosen: T[]): string;
  aim?(chosen: T[], at: number): number | null;
  drop?(chosen: T[], at: number): void;
}
export interface GroupLead<G> {
  menu(g: G): BulkGroups;
  why?(): string;
  fits?(g: G, before: G | null): boolean;
  drop?(g: G, before: G | null): void;
}
export interface ItemSource<T, G extends ListGroup<T> = ListGroup<T>> {
  groups(): readonly G[];
  key(item: T, g: G): string;
  sig?(item: T, g: G): string;
  build(item: T, g: G, row: RowView | null, resized: () => void): HTMLElement;
  sync?(el: HTMLElement, item: T, g: G): void;
  drop?(el: HTMLElement): void;
  load?(el: HTMLElement, item: T, g: G, away: number, resized: () => void): void;
  edit?: ListEdit<T>;
  lead?: GroupLead<G>;
  card?: { min: number; h: Readonly<Record<'normal' | 'roomy', number>> };
  shape?(): number;
  rows?: Readonly<Record<RowView, Readonly<Partial<Record<Density, number>>> & { min: number; normal: number }>>;
  ratio?(item: T, g: G): number | undefined;
  measure?(list: readonly { item: T; g: G }[]): Promise<boolean>;
  pending?(item: T, g: G): boolean;
  text?(item: T, g: G): string;
  kind?(item: T, g: G): PageKind;
}

export interface FileRef {
  book: Book;
  page: Page;
  mark?: { id: string } | null;
}
export type ListSide = 'left' | 'right';
export interface ListSource<T = unknown, G extends ListGroup<T> = ListGroup<T>> extends ItemSource<T, G> {
  id: 'one' | 'all';
  icon: string;
  label(): string;
  short?(): string;
  count(): number;
  look: LookKey;
  views?: readonly ListView[];
  here?(): ListRef | null;
  start?(): ListRef | null;
  open(item: T, g: G): void;
  openNew?(item: T, g: G, target: Element): { kind: 'window' | 'deck'; run(): void } | null;
  detail?(item: T, g: G): FileRef | null;
  empty(): { text: string; action?: { label: string; run(): void } };
  title(): string | Page;
  virt?(): boolean;
  note?(): string;
  pos(n: number, m: number): string;
  find?: string;
  tools?(picked: () => unknown[], split?: boolean): PaneTools;
  sort?(): SortKey;
  caption?(item: T, g: G): string;
}
export interface SortKey {
  btn: HTMLButtonElement;
  pop: HTMLElement;
  sync(): void;
}
export interface PaneTools {
  el: HTMLElement;
  keys: HTMLElement;
  sort: { btn: HTMLButtonElement; pop: HTMLElement };
  filter: { el: HTMLElement; on(): boolean };
  sync(n?: number): void;
}
export interface ListPane {
  look: LookKey;
  sources(): readonly ListSource[];
  label(): string;
  home(): HTMLElement;
  can?(): boolean;
}
export type ListChange = 'data' | 'here' | 'show' | 'jump' | { keys: ReadonlySet<string> };
export interface ListsApi {
  add(page: MainPage, side: ListSide, pane: ListPane): void;
  shell(side: ListSide, dock: (page: MainPage) => void): void;
  dock(page: MainPage): void;
  pane(page: MainPage, side: ListSide): ListPane | undefined;
  changed(side: ListSide, why?: ListChange): void;
  on(fn: (side: ListSide, why: ListChange) => void): () => void;
}

export interface BulkHandle {
  btn: HTMLButtonElement;
  badge: HTMLSpanElement;
  pop: HTMLDivElement;
  acts: HTMLDivElement;
  h: {
    show(): void;
    hide(refocus?: boolean): void;
    open(): boolean;
  };
}
export interface OverviewSheet extends SheetPage {
  dialog: HTMLDialogElement;
  name: HTMLElement;
  pos: HTMLElement;
  note: HTMLSpanElement;
  bulk: BulkHandle;
  scroller: HTMLDivElement;
  body: HTMLDivElement;
  lay: HTMLButtonElement;
  wear(src: { tools?: PaneTools; sort?: PaneTools['sort']; typed: boolean; edit: boolean }): void;
  count(n: number): void;
  mode(): TileMode;
  query(): string;
  kinds(): Set<PageKind>;
  filtered(): boolean;
  none(on: boolean): void;
  reload(): void;
}
