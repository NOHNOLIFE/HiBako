import type { PageId } from './route.ts';

export type Reveal = 'tap' | 'hover' | 'drag' | 'esc' | 'out' | 'auto';

export interface TopBarBehavior {
  hover?(): boolean;
  signal?: AbortSignal;
}
export interface TopBar {
  root: HTMLElement;
  bar: HTMLElement;
  heading: HTMLElement;
  head(page: PageId, parts: readonly HTMLElement[]): void;
  name: HTMLElement;
  meta: HTMLElement;
  route: HTMLElement;
  globals: HTMLElement;
  paintRoute(): void;
  layout(): void;
  tips(): void;
  show(open: boolean): void;
  pin(on: boolean, keep?: boolean): void;
  pinned(): boolean;
  hover(): void;
  bind(b: TopBarBehavior): void;
}

export interface BarPage {
  page: PageId;
  el: HTMLElement;
  area?: HTMLElement;
  can?(): boolean;
  canDock?(): boolean;
  pin?(on: boolean): void;
  sync?(): void;
  hide?(): void;
  changed?(open: boolean): void;
  pinChanged?(): void;
  focus?(): void;
  label?(): string;
}
export interface BarHandle {
  show(on: boolean): void;
  showing(): boolean;
  dock(): void;
  docked(): boolean;
  pin(on: boolean): void;
  pinned(): boolean;
}
export interface BottomBar {
  el: HTMLElement;
  show(on: boolean, how?: Reveal): void;
  add(page: BarPage, signal?: AbortSignal): BarHandle;
  turn(page: PageId, keep: boolean): void;
}
