import type { BookId, PlaylistRun, SearchHandoff, Seconds } from '../types/model.ts';
import type { DocIntent } from '../types/doc.ts';
import type { LibScope } from '../types/prefs.ts';
import { storage } from './store.ts';
import { idsOf } from './shelfdata.ts';
import { cleanRuns } from './playlist.ts';

const COPY = 'mv-copy:',
  COPY_TTL = 60000;
export interface HandoffPage {
  name: string;
  t?: Seconds;
  f?: number;
  x?: number;
}
export interface HandoffDeck {
  book?: BookId;
  page?: string;
  t?: Seconds;
  play?: boolean;
}
export interface HandoffShelf {
  reveal?: BookId;
  view?: 'shelf' | 'library' | 'expired';
  scope?: LibScope;
}
export interface Handoff {
  clone?: true;
  ids?: BookId[];
  book: BookId | null;
  shelf?: string | null;
  tempId?: string;
  playlist?: string | null;
  tempListId?: string;
  listRuns?: PlaylistRun[];
  page?: HandoffPage;
  shelve?: boolean;
  deck?: HandoffDeck;
  doc?: DocIntent;
  openShelf?: HandoffShelf;
  openOverview?: 'thumbs' | 'marks';
  search?: SearchHandoff;
}
export function cleanHandoff(v: Partial<Handoff> | null): Handoff {
  const out: Handoff = { book: typeof v?.book === 'string' ? v.book : null };
  if (v?.clone === true) out.clone = true;
  if (Array.isArray(v?.ids)) out.ids = idsOf(v.ids);
  if (v?.shelf === null || typeof v?.shelf === 'string') out.shelf = v.shelf;
  if (typeof v?.tempId === 'string' && v.tempId) out.tempId = v.tempId;
  if (v?.playlist === null || typeof v?.playlist === 'string') out.playlist = v.playlist;
  if (typeof v?.tempListId === 'string' && v.tempListId) out.tempListId = v.tempListId;
  if (Array.isArray(v?.listRuns)) out.listRuns = cleanRuns(v.listRuns);
  if (v?.shelve === true) out.shelve = true;
  if (v?.page && typeof v.page === 'object' && typeof v.page.name === 'string') {
    const p: HandoffPage = { name: v.page.name };
    if (typeof v.page.t === 'number' && Number.isFinite(v.page.t)) p.t = v.page.t;
    if (typeof v.page.f === 'number' && Number.isFinite(v.page.f)) p.f = v.page.f;
    if (p.f != null && typeof v.page.x === 'number' && v.page.x >= 0 && v.page.x <= 1) p.x = v.page.x;
    out.page = p;
  }
  if (v?.deck && typeof v.deck === 'object') {
    const d: HandoffDeck = {};
    if (typeof v.deck.book === 'string') d.book = v.deck.book;
    if (typeof v.deck.page === 'string') d.page = v.deck.page;
    if (typeof v.deck.t === 'number' && Number.isFinite(v.deck.t)) d.t = v.deck.t;
    if (v.deck.play === true) d.play = true;
    out.deck = d;
  }
  if (typeof v?.doc?.page === 'string')
    out.doc = {
      page: v.doc.page,
      ...(Number.isFinite(v.doc.at) && { at: v.doc.at }),
      ...(typeof v.doc.reading === 'string' && { reading: v.doc.reading }),
    };
  if (v?.openShelf && typeof v.openShelf === 'object') {
    const s: HandoffShelf = {};
    if (typeof v.openShelf.reveal === 'string') s.reveal = v.openShelf.reveal;
    if (v.openShelf.view === 'shelf' || v.openShelf.view === 'library' || v.openShelf.view === 'expired')
      s.view = v.openShelf.view;
    if (v.openShelf.scope === 'library' || v.openShelf.scope === 'archive' || v.openShelf.scope === 'all')
      s.scope = v.openShelf.scope;
    out.openShelf = s;
  }
  if (v?.openOverview === 'thumbs' || v?.openOverview === 'marks') out.openOverview = v.openOverview;
  const s = v?.search;
  if (s?.f && typeof s.f === 'object' && s.temp && typeof s.temp === 'object')
    out.search = { f: s.f, temp: s.temp, preset: typeof s.preset === 'string' ? s.preset : null };
  return out;
}
export function handOff(data: Handoff): string {
  const token = crypto.randomUUID();
  try {
    storage().kv.set(COPY + token, JSON.stringify({ ...data, at: Date.now() }));
  } catch {
    return '';
  }
  return token;
}

export function takeHandoff(token: string | null): Handoff | null {
  const kv = storage().kv,
    target = token ? COPY + token : null,
    now = Date.now();
  function read(key: string): Handoff | null {
    let raw: string | null;
    try {
      raw = kv.get(key);
    } catch {
      return null;
    }
    if (raw === null) return null;
    let valid: Handoff | null = null;
    try {
      const v: Partial<Handoff & { at: number }> = JSON.parse(raw);
      if (
        typeof v?.at === 'number' &&
        now >= v.at &&
        now - v.at < COPY_TTL &&
        (v.ids === undefined || Array.isArray(v.ids)) &&
        (v.book === null || typeof v.book === 'string')
      ) {
        if (key !== target) return null;
        valid = cleanHandoff(v);
      }
    } catch {}
    try {
      kv.remove(key);
    } catch {}
    return valid;
  }
  const value = target ? read(target) : null;
  try {
    for (const k of kv.keys()) if (k !== target && k.startsWith(COPY)) read(k);
  } catch {}
  return value;
}
