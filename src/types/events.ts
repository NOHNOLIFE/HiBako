import type { Book, PageName } from './model.ts';
import type { Lang, LookKey } from './prefs.ts';

export type MediaEventKey =
  'volume' | 'controls' | 'display' | 'track' | 'focus' | 'current' | 'state' | 'time' | 'merge' | 'deck';
export type QueueEventKey = 'list' | 'scope' | 'types' | 'marked' | 'group' | 'favorites';
export type TransportField = 'mode' | 'scrollRate' | 'playRate' | 'single' | 'loop' | 'running' | 'boost';

export interface KeyPrefix {
  prefix: string;
}
export type StoreName = 'books' | 'thumbs';
export type StoreWriteMethod = 'put' | 'delete' | 'clear';

export type RecoverDraft = (confirm: (matched: number, omitted: number) => Promise<boolean>) => Promise<boolean>;

export interface AppEvents {
  tempConflict: [kind: 'tempShelves' | 'tempPlaylists', recover: RecoverDraft];
  select: [book: Book | null, auto: boolean];
  books: [];
  beforePages: [book: Book];
  synced: [book: Book, keys: string[]];
  removing: [book: Book, gone: Set<Book>];
  removed: [book: Book, gone: Set<Book>];
  marks: [book: Book];
  renamed: [book: Book, names: ReadonlyMap<PageName, PageName | null>];
  tally: [kind: 'add' | 'collect' | 'skip' | 'fail', counts: Record<string, number>];
  thumbs: [keys: string[]];
  cover: [book: Book];
  lang: [lang: Lang];
  layout: [];
  fold: [];
  controlbar: [on: boolean] | [on: boolean, reason: 'pin'];
  shelfview: [];
  shelves: [];
  shelfGone: [name: string];
  playlistGone: [name: string];
  docList: [gone?: string];
  presetGone: [name: string];
  reading: [];
  range: [];
  media: [key: MediaEventKey];
  queue: [key: QueueEventKey];
  transport: [field: TransportField];
  look: [key: LookKey];
  pref: [key: string, value: unknown];
  storage: [key: string, value: unknown];
  kv: [key: string];
  quickHide: [seed: number];
  remoteBooks: [ids: string[]];
  remoteWrite: [keys: string[]];
  checkAll: [more: () => boolean];
  swReady: [waiting: boolean];
  swApply: [];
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
