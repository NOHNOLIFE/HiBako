import type { Ctx } from '../types/ctx.ts';
import type { Book, DirRef, FileRef, Source } from '../types/model.ts';
import type { DirListing } from '../types/provider.ts';
import { errName, retryMissing, unavailable, watchAccess } from '../core/handles.ts';
import { listDir, packScanner } from '../core/scan.ts';
import { planRefresh, observeSource } from '../core/refresh.ts';
import type { Observation } from '../core/refresh.ts';
import { reuseRefresh } from '../core/refresh.ts';
import { commitImport, importSnapshot, bindingGuard } from '../core/importcommit.ts';
import { pagesChanged } from '../reader/bookevents.ts';
import { bindingKey } from '../pack/binding.ts';
import { syncTimes } from '../core/pagetimes.ts';
import { allPages, isLoose, keyOf } from '../core/sources.ts';
import { fmt, t } from '../core/locale.ts';
import { emit } from '../core/events.ts';
import { books, pull, background } from '../core/books.ts';
import { fullOf } from '../core/virtual.ts';
import { accessTarget, expired, lostSources, probeAll } from '../core/status.ts';
import { safe, say, sayKey } from '../ui/dom.ts';
import { current, here } from '../reader/session.ts';
import { sortDraft, sortRequests } from '../reader/sort.ts';
import { sameDir } from './relink.ts';
import { toggle } from '../panels/toggle.ts';
import { extend } from '../core/lang.ts';

const curBook = () => current as Book | null;

interface SyncUnit {
  dir: DirRef | null;
  pack?: Source;
  binding?: string;
  refs: Array<{ book: Book; access: ReturnType<typeof watchAccess> } & ReturnType<typeof observeSource>>;
  result?: DirListing | 'broken';
}
const isPackSource = (s: Source): boolean => s.locator?.provider === 'pack' && !!s.file?.length;

interface SyncResult {
  incomplete: boolean;
  updated: number;
  changed: boolean;
  added: number;
  removed: number;
}

extend({
  refreshing: ['Checking folders…', '正在检查文件夹…', 'フォルダーを確認中…', '폴더 확인 중…'],
  refreshIncomplete: [
    'Some sources were not checked. Refresh again to continue.',
    '部分来源未检查，请再次刷新',
    '未確認のソースがあります。もう一度更新してください',
    '확인하지 못한 소스가 있습니다. 다시 새로고침하세요',
  ],
  refreshDone: ['Everything is up to date', '内容已是最新', 'すべて最新です', '모두 최신 상태입니다'],
  updatedN: ['{n} updated', '{n} 本已更新', '{n} 冊を更新', '{n}권 업데이트'],
  pagesChanged: [
    'Updated: +{a} / −{r} files',
    '内容已更新：新增 {a} 个文件，移除 {r} 个',
    '更新：{a} 件追加・{r} 件削除',
    '업데이트: {a}개 추가, {r}개 제거',
  ],
  partialN: [
    "{n} books have sources that can't be found for now",
    '{n} 本书有来源暂时找不到',
    '{n} 冊に一時的に見つからないソースがあります',
    '{n}권에 지금 찾을 수 없는 소스가 있습니다',
  ],
});
let ctx: Ctx;
async function sync(list: Book[], manual: boolean, ask = manual): Promise<SyncResult | null> {
  if (!manual && !ctx.disk.owner) return null;
  const pending = await probeAll(list, undefined, ask);
  const blocked = (h: DirRef | FileRef) => pending.has(h) || unavailable(h);
  const album = manual && list.find(isLoose);
  if (album && (await retryMissing(album.pages))) emit('books');
  const byTitle = new Map<string | null, SyncUnit[]>(),
    byPack = new Map<string, SyncUnit>(),
    units: SyncUnit[] = [];
  for (const b of list)
    for (const s of b.sources) {
      const handle = s.dir ?? s.file?.[0];
      if (!handle || (s.dir && blocked(s.dir)) || s.file?.some(blocked)) continue;
      const ref = { book: b, ...observeSource(s), access: watchAccess(handle) };
      if (isPackSource(s)) {
        const binding = bindingKey(s.locator);
        if (!binding) continue;
        const key = JSON.stringify([binding, s.locator!.uri]);
        let u = byPack.get(key);
        if (!u) {
          byPack.set(key, (u = { dir: null, pack: s, binding, refs: [] }));
          units.push(u);
        }
        u.refs.push(ref);
        continue;
      }
      if (!s.dir) continue;
      const group = byTitle.get(s.title) ?? [];
      byTitle.set(s.title, group);
      let u = group.find((u) => u.dir === s.dir);
      for (let i = 0; !u && i < group.length; i += 8) {
        const part = group.slice(i, i + 8);
        u = part[(await Promise.all(part.map((x) => sameDir(x.dir, s.dir)))).indexOf(true)];
      }
      if (!u) {
        u = { dir: s.dir, refs: [] };
        group.push(u);
        units.push(u);
      }
      u.refs.push(ref);
    }
  const packs = packScanner(),
    checked = new Set<string>(),
    broken = new Set<string>();
  for (const u of units) {
    if (!manual) {
      if (!ctx.disk.owner) return null;
      await ctx.disk.turn();
    }
    if (u.dir) {
      try {
        u.result = await listDir(u.dir, false);
      } catch (e) {
        if (errName(e) !== 'NotReadableError' && errName(e) !== 'AbortError') throw e;
        continue;
      }
    } else if (u.pack && u.binding === bindingKey(u.pack.locator)) {
      const force = manual && !checked.has(u.binding!);
      checked.add(u.binding!);
      const result = broken.has(u.binding!) ? 'broken' : packs ? await packs.listSource(u.pack, force) : 'gone';
      if (result === 'retry' || u.binding !== bindingKey(u.pack.locator)) continue;
      if (result === 'broken') {
        broken.add(u.binding!);
        u.result = 'broken';
      } else u.result = result;
    }
  }
  const per = new Map<Book, Observation[]>();
  for (const u of units)
    for (const ref of u.refs) {
      if (!u.result || !ref.valid() || !ref.access()) continue;
      if (u.result === 'denied') ref.access('denied');
      let arr = per.get(ref.book);
      if (!arr) per.set(ref.book, (arr = []));
      arr.push({ ...ref, result: u.binding && broken.has(u.binding) ? 'broken' : u.result });
    }
  const out: SyncResult = { incomplete: pending.size > 0, updated: 0, changed: false, added: 0, removed: 0 };
  for (const [book, results] of per) {
    if (books.get(book.id) !== book) continue;
    const d = await refreshBook(book, results);
    if (!d) continue;
    out.changed ||= d.denied || d.availability;
    if (!expired(book) && (d.visible || d.availability || d.times || d.subs || d.pbf || d.added || d.removed))
      out.updated++;
    out.added += d.added;
    out.removed += d.removed;
  }
  for (const key of broken) {
    const src = units.find((u) => u.binding === key)?.pack;
    if (src && bindingKey(src.locator) === key) packBroken(src);
  }
  for (const b of books.values()) if (b.virtual) syncTimes(b);
  ctx.pbf.check(list);
  return out;
}
async function refreshBook(book: Book, results: Observation[]) {
  const bound = bindingGuard(book);
  for (let retry = 0; retry < 3 && bound(); retry++) {
    const plan = planRefresh(book, results),
      d = plan.delta;
    const write = d.added || d.removed || d.times || d.subs || d.pbf || d.odd;
    if (!write && !d.visible && !d.availability) return d;
    const snapshot = importSnapshot(book),
      draft = plan.draft();
    if (d.sort && !(await sortDraft(draft, bound))) continue;
    if (!snapshot.valid()) continue;
    const before = book === curBook() ? here() : null;
    if (write) {
      if ((await commitImport(snapshot, { book: draft, thumbs: [] }, undefined, true)) !== 'saved') {
        await pull([book.id]);
        continue;
      }
    } else {
      reuseRefresh(book, draft);
      book.pages = draft.pages;
      if (draft.parked) book.parked = draft.parked;
      else delete book.parked;
      book.ordered = draft.ordered;
      delete book.folderTime;
    }
    if (d.sort || d.availability) {
      sortRequests.delete(book);
      if (!expired(book)) pagesChanged(book, ['pages', ...(d.availability ? ['sources'] : [])], before);
      emit('marks', book);
    } else if (d.subs || d.pbf || d.times) emit('synced', book, ['pages']);
    return d;
  }
}
export function packChanged(src: Source, fingerprint: string, version: string, encrypted: boolean): void {
  const key = bindingKey(src.locator);
  if (!key) return;
  const update = (s: Source) => {
    s.locator = { ...s.locator!, fingerprint, version };
    if (encrypted) s.enc = true;
    else delete s.enc;
  };
  for (const b of books.values()) {
    const keys = new Set<string>();
    for (const s of b.sources)
      if (bindingKey(s.locator) === key) {
        update(s);
        keys.add(s.key);
      }
    if (!keys.size) continue;
    delete b.folderTime;
    for (const p of allPages(b))
      if (keys.has(keyOf(p))) {
        delete p.lastModified;
        delete p.size;
        delete p.ac;
        delete p.art;
        delete p.bad;
        delete p.vfail;
      }
    void background([b]);
  }
  if (src.locator?.version !== version) update(src);
  for (const b of books.values()) if (b.virtual) syncTimes(b);
}
export function packBroken(src: Source): void {
  const key = bindingKey(src.locator);
  const pending: Promise<unknown>[] = [];
  for (const b of books.values()) {
    const observations = b.sources
      .filter((s) => (s === src || (key && bindingKey(s.locator) === key)) && !s.missing)
      .map((s) => ({ ...observeSource(s), result: 'broken' as const }));
    if (observations.length) pending.push(refreshBook(b, observations));
  }
  if (pending.length)
    void Promise.allSettled(pending).then(() => {
      for (const b of books.values()) if (b.virtual) syncTimes(b);
      if (ctx) {
        ctx.redrawShelf();
        emit('books');
      }
    });
}
let refreshing: Promise<void> | null = null;
function busy(on: boolean): void {
  for (const el of document.querySelectorAll<HTMLButtonElement>('[data-act^="refresh"]')) {
    el.classList.toggle('busy', on);
    el.disabled = on;
  }
}
export const refreshGranted = () => recheck([...books.values()].filter((b) => !b.virtual && accessTarget(b)));
export async function recheck(list: Book[]): Promise<void> {
  const r = await sync(list, true, false);
  ctx.redrawShelf();
  if (r?.changed || r?.updated) emit('books');
}
export async function refreshAll(manual: boolean, only?: Book): Promise<void> {
  if (!manual && !(await ctx.disk.check())) return;
  if (refreshing) return refreshing;
  refreshing = (async () => {
    busy(true);
    if (manual) sayKey('refreshing');
    const cur = curBook(),
      first = cur && books.get(cur.id) === cur ? cur : null;
    if (!manual) {
      if (first) {
        const deadline = performance.now() + 300;
        while (ctx.view.book === first && ctx.disk.owner && performance.now() < deadline && ctx.view.loading()) {
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        const r = await sync([first], false);
        if (!r) return;
        if (r.changed || r.updated) {
          ctx.redrawShelf();
          emit('books');
        }
      }
      const ric = (window as { requestIdleCallback?: typeof requestIdleCallback }).requestIdleCallback;
      await new Promise<void>((ok) => (ric ? ric(() => ok(), { timeout: 2000 }) : setTimeout(ok, 300)));
      if (!(await ctx.disk.check())) return;
    }
    const list = only?.virtual
      ? [...new Set(fullOf(only).map((p) => books.get(p.ref.book)))].filter((b) => !!b)
      : only
        ? [only]
        : [...books.values()].filter((b) => b !== first);
    if (manual && first && !only) list.unshift(first);
    const r = await sync(list, manual);
    if (!r) return;
    if (!only) ctx.disk.done();
    ctx.redrawShelf();
    emit('books');
    if (!manual) return;
    const parts: string[] = [],
      partial = list.filter(lostSources).length;
    if (only && !only.virtual && (r.added || r.removed)) parts.push(fmt('pagesChanged', { a: r.added, r: r.removed }));
    else if (r.updated) parts.push(fmt('updatedN', { n: r.updated }));
    if (partial) parts.push(fmt('partialN', { n: partial }));
    if (r.incomplete) parts.push(t('refreshIncomplete'));
    if (parts.length) say(parts.join(' · '));
    else sayKey('refreshDone');
  })().finally(() => {
    refreshing = null;
    busy(false);
  });
  return refreshing;
}
export function install(c: Ctx): void {
  ctx = c;
  ctx.actions.refresh = () => refreshAll(true);
  ctx.actions.refreshBook = async () => {
    const book = curBook();
    if (book) await refreshAll(true, book);
  };
  toggle(ctx, { id: 'autoCheck', group: 'general', label: 'autoCheck', more: 'autoCheckHint' });
  ctx.on('checkAll', (more) =>
    refreshAll(false)
      .then(() => {
        if (more()) return refreshAll(false);
      })
      .catch((e) => console.warn(e)),
  );
  let focusCheck = 0;
  window.addEventListener(
    'focus',
    safe(async () => {
      if (refreshing || Date.now() - focusCheck < 1500) return;
      focusCheck = Infinity;
      try {
        const book = curBook(),
          own = book?.sources.some((s) => s.dir || isPackSource(s)) ? [book] : [],
          lost = [...books.values()].filter((b) => b !== book && b.sources.some((s) => s.missing));
        for (const list of [own, lost]) {
          const r = list.length ? await sync(list, false) : null;
          if (!r) continue;
          if (book && list === own && !expired(book) && (r.added || r.removed) && book === curBook())
            say(fmt('pagesChanged', { a: r.added, r: r.removed }));
          if (r.changed || r.updated) {
            ctx.redrawShelf();
            emit('books');
          }
        }
      } finally {
        focusCheck = Date.now();
      }
    }),
  );
}
