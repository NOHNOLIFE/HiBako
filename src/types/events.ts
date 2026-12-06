import type { Book } from './model.ts';
import type { Lang } from './prefs.ts';

export type MediaEventKey =
  'volume' | 'controls' | 'full' | 'display' | 'track' | 'focus' | 'current' | 'state' | 'time' | 'merge' | 'deck';
export type QueueEventKey = 'list' | 'scope' | 'types' | 'marked' | 'favorites';
export type TransportField = 'mode' | 'scrollRate' | 'playRate' | 'single' | 'loop' | 'running';

export interface KeyPrefix {
  prefix: string;
}
export type StoreName = 'books' | 'thumbs';
export type StoreWriteMethod = 'put' | 'delete' | 'clear';

export interface AppEvents {
  select: [book: Book | null, auto: boolean];
  books: [];
  synced: [book: Book, keys: string[]];
  removing: [book: Book, gone: Set<Book>];
  removed: [book: Book, gone: Set<Book>];
  marks: [book: Book];
  thumbs: [keys: string[]];
  cover: [book: Book];
  lang: [lang: Lang];
  layout: [];
  fold: [];
  controlbar: [on: boolean] | [on: boolean, reason: 'pin'];
  shelfview: [];
  range: [];
  media: [key: MediaEventKey];
  queue: [key: QueueEventKey];
  transport: [field: TransportField];
  pref: [key: string, value: unknown];
  storage: [key: string, value: unknown];
  kv: [key: string];
  remoteBooks: [ids: string[]];
  remoteWrite: [keys: string[]];
  checkAll: [more: () => boolean];
  dbUpgraded: [];
  'store:write': [store: StoreName, method: StoreWriteMethod, key: string | KeyPrefix | null | undefined];
  'store:blocked': [];
  'store:versionchange': [];
}
export type EventName = keyof AppEvents;
export type EventHandler<K extends EventName> = (...args: AppEvents[K]) => void;

export interface EventBus {
  on<K extends EventName>(type: K, fn: EventHandler<K>): void;
  emit<K extends EventName>(type: K, ...args: AppEvents[K]): void;
}
