import type { Book, Page } from './model.ts';

export interface DocItem {
  readonly book: Book;
  readonly page: Page;
  readonly i: number;
  readonly key: string;
  readonly full: string;
  readonly name: string;
}
export interface DecodeOptions {
  encoding?: string;
  lang?: string;
  locales?: readonly string[];
}

export type DocFormat = 'pdf' | 'text';
export type DocExt = 'pdf' | 'txt' | 'md';

export interface DocIntent {
  page: string;
  at?: number;
  reading?: string;
}

export interface DocInput {
  name: string;
  blob: Blob;
}
export interface DocMount {
  scroller: HTMLElement;
  content: HTMLElement;
  invert?: boolean;
  leading?: number;
  decode?: DecodeOptions;
  password?(wrong: boolean): Promise<string | null>;
  onGeometry?(): void;
  onError?(error: unknown): void;
}
export interface DocPages {
  readonly count: number;
  ratio(i: number): number;
  thumb(i: number, width: number, signal?: AbortSignal): Promise<HTMLCanvasElement>;
  drawn?(i: number): HTMLCanvasElement | undefined;
}
export interface DocHandle {
  readonly format: DocFormat;
  readonly size?: number;
  readonly short: boolean;
  locate(top: number): number;
  rowAt(top: number): number;
  readonly line?: number;
  readonly geometryVersion: number;
  projection(): (at: number) => number;
  prepareJump(at: number): number;
  prepareView?(from: number, to: number): boolean;
  jumpTop?(at: number): number | null;
  label(at: number): string;
  excerpt?(at: number): string;
  passage?(at: number): string;
  preview?(at: number): string;
  spot(at: number): DOMRect | null;
  layout(): void;
  update(): void;
  readonly zoom: number;
  setZoom(v: number): void;
  readonly invert?: { readonly on: boolean; set(on: boolean): void };
  readonly leading?: { readonly value: number; set(v: number): void };
  readonly pages?: DocPages;
  readonly encoding?: { readonly value: string; set(v: string): void };
  destroy(): void;
}
export type OpenDoc = (input: DocInput, mount: DocMount) => Promise<DocHandle>;
