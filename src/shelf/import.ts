import type { Ctx } from '../types/ctx.ts';
import type { Book, Bookmark, DirRef, FolderBook, FolderPage, Place, ReadingAnchor, Source } from '../types/model.ts';
import type { HibImage } from '../core/hib.ts';
import type { KeepKind } from '../core/thumbkeys.ts';
import type { PackIssue, ScanGroup, SkippedCounter } from '../types/provider.ts';
import type { ReadingPosKey } from '../types/prefs.ts';
import type { AddItem } from './addlist.ts';
import { natural, clipEnd, clipMid, fileOf } from '../core/model.ts';
import { mergeKeys, isLoose, isMerged, allPages, keyOf } from '../core/sources.ts';
import { addLooseSubs } from '../core/loose.ts';
import {
  skipped,
  handleGroups,
  fileGroups,
  looseImages,
  looseFiles,
  isPackFile,
  shellRoot,
  hibOf,
  unitOf,
  isScanHib,
  useHibOpen,
} from '../core/scan.ts';
import { hibDir, packHome, shallow, under } from '../core/hibpath.ts';
import { fileSources } from '../core/bookhib.ts';
import type { ScanHib, ScanRoot } from '../core/scan.ts';
import { hibWins, isHib, readHib } from '../core/hib.ts';
import { applyHib, copyKeys, copyMarks, hibPages, thumbsFor } from '../core/hibapply.ts';
import type { BookPlan, PlanOptions } from '../core/exportplan.ts';
import { planBook } from '../core/exportplan.ts';
import { rulesFor } from '../core/filename.ts';
import { storage } from '../core/store.ts';
import type { NameRules } from '../core/filename.ts';
import { expired } from '../core/status.ts';
import { isVirtual } from '../core/virtual.ts';
import { t, fmt, title } from '../core/locale.ts';
import { emit } from '../core/events.ts';
import { books, persist } from '../core/books.ts';
import { newBook, folderSource } from '../core/normalize.ts';
import { $, shelf, say, sayKey } from '../ui/dom.ts';
import { current, select } from '../reader/session.ts';
import { toolsState } from '../reader/shell.ts';
import { sourceMatches, relink, linkBatch, findMerged, rebuild, isPackGroup } from './relink.ts';
import { samePack } from '../pack/fingerprint.ts';
import { openZip } from '../pack/zip.ts';
import { packTitle } from '../pack/volumes.ts';
import { recoverCover } from './cover.ts';
import { customKey, defaultKey } from './bookcover.ts';
import { autoMatch } from './pairing.ts';
import { split } from './addlist.ts';
import { topRank } from './order.ts';
import { extend } from '../core/lang.ts';

extend({
  mergedDone: [
    'Imported as one book: {name} ({n} file sources)',
    '已合成一本：{name}（{n} 个文件源）',
    '1 冊にまとめました：{name}（ファイルソース {n} 個）',
    '한 권으로 가져왔습니다: {name} (파일 소스 {n}개)',
  ],
  oneDone: [
    'Imported as one book: {name}',
    '已导入为一本：{name}',
    '1 冊として読み込みました：{name}',
    '한 권으로 가져왔습니다: {name}',
  ],
  oneSource: [
    'Imported as one book: {name} · File source: {path}',
    '已导入为一本：{name} · 文件源：{path}',
    '1 冊として読み込みました：{name} · ファイルソース：{path}',
    '한 권으로 가져왔습니다: {name} · 파일 소스: {path}',
  ],
  addedShelfN: ['{n} added to the shelf', '已添加 {n} 本到书架', '{n} 冊を本棚に追加', '{n}권을 책장에 추가'],
  addedLibraryN: ['{n} added to the library', '已添加 {n} 本到书库', '{n} 冊をライブラリに追加', '{n}권을 서고에 추가'],
  unsupportedN: [
    '{n} media files in unsupported formats were not imported ({exts})',
    '有 {n} 个媒体文件的格式不受支持，未导入（{exts}）',
    '{n} 個のメディアファイルは対応していない形式のため読み込みませんでした（{exts}）',
    '지원하지 않는 형식의 미디어 파일 {n}개는 가져오지 않았습니다 ({exts})',
  ],
  scanning: ['Indexing local files…', '正在索引本地文件…', 'ファイルを確認中…', '로컬 파일 목록을 읽는 중…'],
  packImportFailed: [
    "{n} archives couldn't be imported: {list}",
    '有 {n} 个压缩包未能导入：{list}',
    '{n} 個の圧縮ファイルを読み込めませんでした：{list}',
    '압축 파일 {n}개를 가져오지 못했습니다: {list}',
  ],
  packImportItem: ['{name} ({why})', '{name}（{why}）', '{name}（{why}）', '{name} ({why})'],
  packImportSep: [', ', '、', '、', ', '],
  packImportMore: [' and {n} more', ' 等 {n} 个', ' ほか {n} 個', ' 외 {n}개'],
  packImportMissing: [
    'Missing volumes: {names}',
    '缺少分卷：{names}',
    '見つからない分割ファイル：{names}',
    '빠진 분할 파일: {names}',
  ],
  packImportBroken: [
    'volumes may be missing, or the file is damaged',
    '可能缺卷或已损坏',
    '分割ファイルが足りないか、壊れている可能性があります',
    '분할 파일이 빠졌거나 손상되었을 수 있습니다',
  ],
  packImportTimeout: ['reading timed out', '读取超时', '読み込みがタイムアウトしました', '읽기 시간이 초과되었습니다'],
  packImportDenied: ['no permission to read it', '没有读取权限', '読み取りの権限がありません', '읽기 권한이 없습니다'],
  packImportBig: [
    '{names}: {n} large videos are stored compressed and will play very slowly. Unpack them before adding.',
    '{names} 里有 {n} 个大视频是压缩存储的，播放会很卡，建议先解压再添加',
    '{names} には圧縮して格納された大きな動画が {n} 個あり、再生がかなり重くなります。展開してから追加してください',
    '{names}에 압축 저장된 큰 동영상이 {n}개 있어 재생이 매우 느립니다. 압축을 푼 뒤 추가하세요',
  ],
  hibSameBook: [
    'Added as a new book: it comes from the same book as {name}',
    '已作为新书添加：与《{name}》来自同一本书',
    '新しい本として追加しました：「{name}」と同じ本から書き出されたものです',
    '새 책으로 추가했습니다: 「{name}」와 같은 책에서 내보낸 것입니다',
  ],
  hibUpdated: [
    'Updated {name} from the archive saved with the book',
    '已按随书存档更新《{name}》',
    '本と一緒に保存されたデータで「{name}」を更新しました',
    '책과 함께 저장된 데이터로 「{name}」을(를) 업데이트했습니다',
  ],
  packImportUnsupported: [
    "{names}: {n} videos or audio files use a compression method that is not supported and can't be played. Unpack them before adding.",
    '{names} 里有 {n} 个音视频用了不支持的压缩方式，无法播放，请先解压再添加',
    '{names} には対応していない圧縮方式の動画・音声が {n} 個あり、再生できません。展開してから追加してください',
    '{names}에 지원하지 않는 압축 방식의 동영상·오디오가 {n}개 있어 재생할 수 없습니다. 압축을 푼 뒤 추가하세요',
  ],
});
export type ImportHow = 'many' | 'one' | 'loose';
interface SourceHit {
  book: Book;
  source: Source;
  merged: boolean;
}
interface LinkBatch {
  add(book: Book, cand: ScanGroup, source: Source): void;
  flush(): Promise<number>;
}
const byId = <T extends HTMLElement = HTMLElement>(id: string) => $(id) as T;
let ctx: Ctx;
const front = (): number => topRank(books.values());
async function refsTo(group: ScanGroup): Promise<Array<{ book: Book; source: Source }>> {
  const out: Array<{ book: Book; source: Source }> = [];
  for (const b of books.values())
    for (const s of b.sources) {
      const same = sourceMatches(s, group);
      if (same && (await same)) out.push({ book: b, source: s });
    }
  const fp = group.locator?.fingerprint,
    exact = (r: { source: Source }): boolean => !!fp && r.source.locator?.fingerprint === fp;
  if (isPackGroup(group) && out.some(exact))
    return out.filter((r) => exact(r) || !samePack(r.source.locator?.fingerprint, fp));
  return out;
}
async function matchGroup(group: ScanGroup, auto = true): Promise<{ hits: SourceHit[]; single: Book | undefined }> {
  const refs = await refsTo(group),
    autos = (isPackGroup(group) || !auto ? [] : await autoMatch(group)) as Array<{
      book: Book;
      source: Source;
      merged: boolean;
    }>,
    hits: SourceHit[] = [
      ...refs.map((r) => ({ book: r.book, source: r.source, merged: !!r.source.key })),
      ...autos.map((p) => ({ book: p.book, source: p.source, merged: p.merged })),
    ],
    single = hits.findLast((h, i) => !h.merged && i < refs.length) ?? hits.find((h) => !h.merged);
  return { hits, single: single?.book };
}
async function addGroup(
  group: ScanGroup,
  place: Place = 'shelf',
  later: LinkBatch | null = null,
): Promise<Book | null> {
  let book: Book | undefined;
  if (!group.title && !group.pages.length) {
    book = [...books.values()].find(isLoose);
    if (!book || !addLooseSubs(book, group.subs)) return null;
    await persist(book);
    return book;
  }
  if (group.dir || isPackGroup(group)) {
    const { hits, single } = await matchGroup(group);
    book = single;
    for (const h of hits)
      if (h.merged) {
        if (later) later.add(h.book, group, h.source);
        else await relink(h.book, group, h.source);
      }
  }
  if (!group.title && !(book = [...books.values()].find(isLoose))) {
    book = newBook({ title: null, place });
    books.set(book.id, book);
  }
  if (book) {
    book.place = place;
    book.rank = front();
    await relink(book, group);
  } else {
    book = newBook({
      title: group.title!,
      ...(group.path && { path: group.path }),
      sources: [folderSource(group)],
      pages: group.pages as FolderPage[],
      place,
      rank: front(),
    });
    books.set(book.id, book);
    await persist(book);
  }
  return book;
}
const shelfOpen = (): boolean => !!(shelf as HTMLDialogElement | null)?.open;
export const importPlace = (): Place => (shelfOpen() && ctx.shelfView() === 'library' ? 'library' : 'shelf');
const LIST = 5;
const listOf = (items: readonly string[]): string =>
  items.slice(0, LIST).join(t('packImportSep')) +
  (items.length > LIST ? fmt('packImportMore', { n: items.length - LIST }) : '');
const whyOf = (x: PackIssue): string =>
  x.missing?.length
    ? fmt('packImportMissing', { names: listOf(x.missing) })
    : t(
        x.error === 'TimeoutError'
          ? 'packImportTimeout'
          : x.error === 'NotAllowedError' || x.error === 'SecurityError'
            ? 'packImportDenied'
            : 'packImportBroken',
      );
const packText = (issues: readonly PackIssue[] | null | undefined): string => {
  const bad = issues?.filter((x) => x.missing?.length || x.error) ?? [],
    big = issues?.filter((x) => x.big) ?? [],
    odd = issues?.filter((x) => x.unsupported) ?? [];
  return [
    bad.length
      ? fmt('packImportFailed', {
          n: bad.length,
          list: listOf(bad.map((x) => fmt('packImportItem', { name: x.name, why: whyOf(x) }))),
        })
      : '',
    big.length
      ? fmt('packImportBig', { names: listOf(big.map((x) => x.name)), n: big.reduce((n, x) => n + (x.big ?? 0), 0) })
      : '',
    odd.length
      ? fmt('packImportUnsupported', {
          names: listOf(odd.map((x) => x.name)),
          n: odd.reduce((n, x) => n + (x.unsupported ?? 0), 0),
        })
      : '',
  ]
    .filter(Boolean)
    .join(' · ');
};
const oddText = (odd: SkippedCounter | null | undefined): string =>
  odd?.n
    ? fmt('unsupportedN', {
        n: odd.n,
        exts: [...odd.exts]
          .sort()
          .map((x) => '.' + x)
          .join(' '),
      })
    : '';
function imported(
  list: Book[],
  place: Place,
  odd?: SkippedCounter | null,
  issues?: readonly PackIssue[] | null,
  notes: readonly string[] = [],
  head = '',
): void {
  const bad = [...notes, oddText(odd), packText(issues)].filter(Boolean).join(' · ');
  if (!list.length) {
    say([t('noImages'), bad].filter(Boolean).join(' · '), bad ? 8000 : undefined);
    return;
  }
  if (byId('notice').textContent === t('scanning')) byId('notice').textContent = '';
  if (head) say([head, bad].filter(Boolean).join(' · '), bad ? 8000 : undefined);
  else if (shelfOpen() && current)
    say(
      [fmt(place === 'library' ? 'addedLibraryN' : 'addedShelfN', { n: list.length }), bad].filter(Boolean).join(' · '),
      bad ? 8000 : undefined,
    );
  else if (bad) say(bad, 8000);
  ctx.pbf.check(list);
  ctx.redrawShelf();
  emit('books');
}
export async function add(
  groups: Iterable<ScanGroup> | AsyncIterable<ScanGroup>,
  place: Place = importPlace(),
  odd: SkippedCounter | null = null,
  issues: readonly PackIssue[] | null = null,
  head?: (book: Book) => string,
): Promise<Book[]> {
  const list: Book[] = [],
    notes: string[] = [],
    quiet = shelfOpen() && !!current,
    later = linkBatch() as LinkBatch,
    covers: Book[] = [];
  const took = (book: Book | null): void => {
    if (!book) return;
    if (!list.includes(book)) list.push(book);
    if (list.length === 1 && !quiet && current !== book) select(book, { quiet: true });
  };
  let pend = null as { unit: ScanRoot; groups: ScanGroup[] } | null;
  const flush = async (): Promise<void> => {
    if (!pend) return;
    const { unit, groups: gs } = pend;
    pend = null;
    took(await addBundle(gs, unit, place, later, notes, covers));
  };
  sayKey('scanning', undefined);
  for await (const group of groups) {
    const unit = unitOf(group);
    if (unit && pend?.unit === unit) {
      pend.groups.push(group);
      continue;
    }
    await flush();
    if (unit) pend = { unit, groups: [group] };
    else took(await addGroup(group, place, later));
  }
  await flush();
  await later.flush();
  imported(list, place, odd, issues, notes, head && list[0] ? head(list[0]) : '');
  if (covers.length) void regrab(covers);
  return list;
}
async function regrab(list: readonly Book[]): Promise<void> {
  for (const b of list) await recoverCover(b).catch(() => false);
}
function adopt(book: Book, found: ScanHib, keepCover: boolean): boolean {
  const had = book.customCover,
    pos = applyHib(book, found.hib, { pageOf: hibPages(book, found, found.hib), keepCover });
  if (pos) (ctx.put as (key: ReadingPosKey, value: ReadingAnchor) => void)(`pos:${book.id}`, pos);
  return !!book.customCover && book.customCover !== had;
}
interface ThumbRec {
  blob: Blob;
  w: number;
  h: number;
}
async function keepsakes(
  book: Book,
  found: ScanHib,
  opts: { fresh: boolean; custom?: boolean; twin?: Book },
): Promise<boolean> {
  const store = storage().thumbs,
    pageOf = hibPages(book, found, found.hib),
    items: Array<{ key: string; value: ThumbRec }> = [],
    done = new Set<string>();
  let pic: { name: string; src?: string; r: number } | null = null;
  const free = async (key: string, kind: KeepKind): Promise<boolean> =>
    opts.fresh || (kind === 'custom' && !!opts.custom) || !(await store.get(key));
  for (const t of thumbsFor(book, found.hib, pageOf)) {
    if (!(await free(t.key, t.kind))) {
      done.add(t.key);
      continue;
    }
    const blob = await found.image(t.img.img);
    if (!blob) continue;
    items.push({ key: t.key, value: { blob, w: t.img.w, h: t.img.h } });
    done.add(t.key);
    const c = found.hib.thumbs?.cover,
      name = t.kind === 'cover' && c?.pic != null ? pageOf(c.pic) : null;
    if (name != null) pic = { name, ...(c?.src && { src: c.src }), r: t.img.h / t.img.w };
  }
  const tw = opts.fresh ? opts.twin : undefined;
  if (tw) {
    const plan = exportedPlan(tw, pageOf);
    for (const c of copyKeys(tw, book, { pathOf: plan.pathOf, pageOf })) {
      if (done.has(c.to)) continue;
      const rec = await store.get(c.from);
      if (!rec?.blob) continue;
      items.push({ key: c.to, value: { blob: rec.blob, w: rec.w, h: rec.h } });
      done.add(c.to);
      const f = c.kind === 'cover' && tw.fp?.thumb && tw.fp.pic != null ? plan.pathOf(tw.fp.pic) : null,
        name = f != null ? pageOf(f) : null;
      if (name != null) pic = { name, ...(tw.fp?.src && { src: tw.fp.src }), r: rec.h / rec.w };
    }
  }
  if (items.length) await store.putMany(items);
  if (opts.fresh && pic && done.has(defaultKey(book.id))) {
    book.fp = { cover: book.fp?.cover, thumb: true, pic: pic.name, ...(pic.src && { src: pic.src }) };
    book.coverRatio = pic.r;
  }
  if (items.some((x) => x.key === defaultKey(book.id) || x.key === customKey(book.id))) ctx.coverChanged(book.id);
  return done.has(customKey(book.id));
}
const keepOr = (p: Promise<boolean>): Promise<boolean> => p.catch(() => false);
const RULES: NameRules[] = ['windows', 'mac', 'linux'];
const EXPORT_OPTS: ReadonlyArray<Omit<PlanOptions, 'rules'>> = [
  {},
  { naming: 'seq' },
  { volumes: false },
  { volumes: false, naming: 'seq' },
];
function exportedPlan(book: Book, pageOf: (file: string) => string | null): BookPlan {
  const rules = rulesFor(ctx.host.system.platform()),
    names = allPages(book).map((p) => p.name);
  let best: BookPlan | null = null,
    most = -1;
  for (const o of EXPORT_OPTS) {
    const plan = planBook(book, { rules, ...o }),
      n = names.filter((x) => {
        const f = plan.pathOf(x);
        return f != null && pageOf(f) != null;
      }).length;
    if (n > most) ((best = plan), (most = n));
  }
  return best!;
}
function exportedVolumes(book: Book): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const rules of RULES)
    for (const naming of ['keep', 'seq'] as const) {
      const plan = planBook(book, { rules, naming });
      for (const p of allPages(book)) {
        const at = plan.pathOf(p.name),
          i = at?.lastIndexOf('/') ?? -1;
        if (!at || i < 0) continue;
        const k = keyOf(p);
        let set = out.get(k);
        if (!set) out.set(k, (set = new Set()));
        set.add(at.slice(0, i));
      }
    }
  return out;
}
function keysFor(
  book: Book,
  order: ReadonlyArray<{ group: ScanGroup; key: string }>,
): Array<{ group: ScanGroup; key: string }> {
  const left = [...book.sources],
    used = new Set<string>(),
    vols = exportedVolumes(book),
    named = (s: Source, t: string | null) => t != null && !!vols.get(s.key)?.has(t);
  const out = order.map(({ group, key }) => {
    const i = left.findIndex((s) => named(s, group.title));
    if (i < 0) return { group, key, hit: false };
    const k = left.splice(i, 1)[0].key;
    used.add(k);
    return { group, key: k, hit: true };
  });
  return out.map(({ group, key, hit }) => {
    let k = key;
    for (let n = 2; !hit && used.has(k); n++) k = key + ' (' + n + ')';
    used.add(k);
    return { group, key: k };
  });
}
function bundleKeys(groups: readonly ScanGroup[], found: ScanRoot): Array<{ group: ScanGroup; key: string }> {
  const seen = new Set<string>();
  return mergeKeys(groups).map(({ group, key }) => {
    const base = hibDir(group, found) || key;
    let k = base;
    for (let n = 2; seen.has(k); n++) k = base + ' (' + n + ')';
    seen.add(k);
    return { group, key: k };
  });
}
async function addBundle(
  groups: ScanGroup[],
  unit: ScanRoot,
  place: Place,
  later: LinkBatch,
  notes: string[],
  covers: Book[],
): Promise<Book | null> {
  const found = isScanHib(unit) ? unit : null,
    hib = found?.hib,
    twin = hib?.id ? books.get(hib.id) : undefined,
    name = (b: Book) => clipEnd(title(b)),
    order = groups.length > 1 ? bundleKeys(groups, unit) : null;
  let book: Book | undefined;
  const hits: Array<[ScanGroup, SourceHit]> = [];
  for (const g of groups) {
    const m = await matchGroup(g, false);
    for (const h of m.hits) hits.push([g, h]);
    if (!order) book = m.single;
  }
  if (order) book = (await findMerged(unit.dir ? [unit.dir] : null, groups)) ?? undefined;
  for (const [g, h] of hits) if (h.book !== book && (h.merged || order)) later.add(h.book, g, h.source);
  if (book) {
    book.place = place;
    book.rank = front();
    if (order) {
      if (unit.dir) (book as FolderBook).roots = [unit.dir];
      await rebuild(book, order);
    } else await relink(book, groups[0]);
    if (found && hib && book.id === hib.id && hibWins(book.updatedAt, hib.updatedAt)) {
      const same = book.updatedAt === hib.updatedAt,
        changed = adopt(book, found, true);
      if (!(await keepOr(keepsakes(book, found, { fresh: false, custom: changed }))) && changed) covers.push(book);
      await persist(book);
      if (!same) notes.push(fmt('hibUpdated', { name: name(book) }));
    }
    return book;
  }
  if (found && hib && twin && !isVirtual(twin) && !isLoose(twin) && expired(twin) && isMerged(twin) === !!order) {
    twin.place = place;
    twin.rank = front();
    if (order) {
      if (found.dir) (twin as FolderBook).roots = [found.dir];
      await rebuild(twin, keysFor(twin, order));
    } else await relink(twin, groups[0]);
    if (hibWins(twin.updatedAt, hib.updatedAt)) {
      const changed = adopt(twin, found, true);
      if (!(await keepOr(keepsakes(twin, found, { fresh: false, custom: changed }))) && changed) covers.push(twin);
      notes.push(fmt('hibUpdated', { name: name(twin) }));
    }
    await persist(twin);
    return twin;
  }
  if (order) {
    const t = unit.at === 'pack' ? packTitle(unit.name) : unit.name;
    book = newMerged(order, t, unit.root, unit.dir ? [unit.dir] : null, place, !twin ? hib?.id : undefined);
  } else {
    const g = groups[0];
    book = newBook({
      title: g.title!,
      ...(g.path && { path: g.path }),
      sources: [folderSource(g)],
      pages: g.pages as FolderPage[],
      place,
      rank: front(),
    });
    if (!twin && hib?.id) book.id = hib.id;
  }
  if (found && hib) {
    const changed = adopt(book, found, false);
    if (!(await keepOr(keepsakes(book, found, { fresh: true, twin }))) && changed) covers.push(book);
    if (hib.updatedAt != null) book.updatedAt = hib.updatedAt;
  }
  books.set(book.id, book);
  await persist(book);
  if (twin) notes.push(fmt('hibSameBook', { name: name(twin) }));
  return book;
}
function newMerged(
  order: ReadonlyArray<{ group: ScanGroup; key: string }>,
  name: string,
  path: string | null,
  roots: DirRef[] | null,
  place: Place,
  id?: string,
): FolderBook {
  const pages = order.flatMap(({ group, key }) =>
    group.pages.map((p) => {
      const fp = p as FolderPage;
      fp.src = key;
      fp.name = key + '/' + fp.name;
      return fp;
    }),
  );
  const book = newBook({
    title: name,
    ...(path && { path }),
    ...(roots?.length && { roots }),
    place,
    rank: front(),
    sources: order.map(({ group, key }) => folderSource(group, key)) as [Source, ...Source[]],
    pages,
  }) as FolderBook;
  if (id) book.id = id;
  return book;
}
type ThumbCopy = { to: string; from: string } | { to: string; img: HibImage; box: ScanHib };
function copyVolumeMarks(
  book: Book,
  vols: ReadonlyArray<{ group: ScanGroup; key: string }>,
  singles: ReadonlyMap<ScanGroup, Book | undefined>,
  thumbs: ThumbCopy[],
): number {
  const has = new Set(allPages(book).map((p) => p.name)),
    out: Bookmark[] = [];
  for (const { group, key } of vols) {
    const at = (file: string): string | null => {
      const p = key ? key + '/' + file : file;
      return has.has(p) ? p : null;
    };
    const lib = singles.get(group);
    if (lib && !isMerged(lib)) {
      const files = new Map(allPages(lib).map((p) => [p.name, fileOf(p)]));
      out.push(
        ...copyMarks(
          lib.bookmarks,
          (page) => (files.has(page) ? at(files.get(page)!) : null),
          undefined,
          (m, c) => thumbs.push({ from: lib.id + ':bm:' + m.id, to: book.id + ':bm:' + c.id }),
        ),
      );
      continue;
    }
    const found = hibOf(group);
    if (!found) continue;
    const dir = hibDir(group, found),
      marks =
        readHib(found.hib, {
          pageOf: (f) => {
            const i = f.lastIndexOf('/');
            return (i < 0 ? '' : f.slice(0, i)) === dir ? at(f.slice(i + 1)) : null;
          },
        }).patch.bookmarks ?? [];
    out.push(
      ...copyMarks(
        marks,
        (p) => p,
        undefined,
        (m, c) => {
          const img = found.hib.thumbs?.bm?.[m.id];
          if (img) thumbs.push({ to: book.id + ':bm:' + c.id, img, box: found });
        },
      ),
    );
  }
  book.bookmarks.push(...out);
  return out.length;
}
async function copyThumbs(list: readonly ThumbCopy[]): Promise<void> {
  const store = storage().thumbs,
    items: Array<{ key: string; value: ThumbRec }> = [];
  for (const c of list) {
    if ('from' in c) {
      const rec = await store.get(c.from);
      if (rec?.blob) items.push({ key: c.to, value: { blob: rec.blob, w: rec.w, h: rec.h } });
    } else {
      const blob = await c.box.image(c.img.img);
      if (blob) items.push({ key: c.to, value: { blob, w: c.img.w, h: c.img.h } });
    }
  }
  if (items.length) await store.putMany(items);
}
async function* joined(
  ...parts: Array<Iterable<ScanGroup> | AsyncIterable<ScanGroup> | 0 | false | null | undefined>
): AsyncGenerator<ScanGroup> {
  for (const p of parts) if (p) yield* p;
}
export async function importAs(
  how: ImportHow,
  items: readonly AddItem[],
  place: Place = importPlace(),
  odd: SkippedCounter = skipped(),
): Promise<Book[] | void> {
  const { handles, files, dirs } = split(items),
    packs = { issues: [] as PackIssue[] };
  if (how === 'loose') {
    const zips = handles.filter((h) => h.kind === 'file' && (isPackFile(h.name) || isHib(h.name))),
      rest = handles.filter((h) => !zips.includes(h));
    sayKey('scanning', undefined);
    const groups = [
      ...(rest.length ? await looseImages(rest, odd) : []),
      ...(files.length ? looseFiles(files, odd) : []),
    ];
    return add(joined(groups, zips.length && handleGroups(zips, odd, undefined, packs)), place, odd, packs.issues);
  }
  const groups = joined(
    handles.length && handleGroups(handles, odd, undefined, packs),
    files.length && fileGroups(files, odd),
  );
  if (how !== 'one') return add(groups, place, odd, packs.issues);
  const top = dirs.length === 1 && !files.length ? await shellRoot(dirs[0]).catch(() => null) : null;
  return addMerged(dirs.length ? dirs : null, groups, place, odd, packs.issues, top);
}
function oneText(book: Book): string {
  const name = title(book),
    path = fileSources(book).join(t('packImportSep'));
  return path && path !== name
    ? fmt('oneSource', { name: clipEnd(name), path: clipMid(path) })
    : fmt('oneDone', { name: clipEnd(name) });
}
export async function addMerged(
  roots: DirRef[] | null,
  groups: Iterable<ScanGroup> | AsyncIterable<ScanGroup>,
  place: Place = importPlace(),
  odd: SkippedCounter | null = null,
  issues: readonly PackIssue[] | null = null,
  top: { dir: DirRef; path: string } | null = null,
): Promise<void> {
  const folders: ScanGroup[] = [],
    loose: ScanGroup[] = [];
  sayKey('scanning', undefined);
  for await (const g of groups) {
    (g.path ? folders : loose).push(g);
    if (folders.length % 50 === 0 && folders.length) say(fmt('scanningN', { n: folders.length }), 120000);
  }
  const dropped = roots?.length === 1 ? roots[0].name : folders[0]?.path?.split('/')[0],
    rename = (book: Book): boolean => !!dropped && dropped !== book.title && !book.name && !!(book.name = dropped),
    renamed = async (book: Book): Promise<void> => {
      await persist(book);
      ctx.redrawShelf();
      toolsState();
      emit('books');
    };
  const one = unitOf(folders[0] ?? loose[0]);
  if (folders.length < 2 || (one && folders.every((g) => unitOf(g) === one))) {
    let changed: Book | null = null;
    const head = (b: Book): string => {
      if (!folders.length) return '';
      if (one?.at !== 'pack' && rename(b)) changed = b;
      return oneText(b);
    };
    await add(folders.concat(loose), place, odd, issues, head);
    if (changed) await renamed(changed);
    return;
  }
  const fit = !!top && folders.every((g) => shallow(under(isPackGroup(g) ? packHome(g) : (g.path ?? ''), top.path)));
  const order = fit ? bundleKeys(folders, { at: 'folder', root: top!.path, name: top!.dir.name }) : mergeKeys(folders);
  if (fit) roots = [top!.dir];
  const links = linkBatch() as LinkBatch,
    singles = new Map<ScanGroup, Book | undefined>();
  for (const { group } of order)
    if (group.dir || isPackGroup(group)) {
      const { hits, single } = await matchGroup(group);
      singles.set(group, single);
      for (const h of hits) links.add(h.book, group, h.source);
    }
  await links.flush();
  let book = (await findMerged(roots, folders)) as FolderBook | null;
  if (book) {
    const had = new Set(book.sources);
    book.place = place;
    book.rank = front();
    if (roots?.length) book.roots = roots;
    if (fit) book.path = top!.path;
    await rebuild(book, order);
    const vols = book.sources
      .filter((s) => !had.has(s))
      .flatMap((s) => {
        const g = folders.find((x) => x.path === s.path && x.title === s.title);
        return g ? [{ group: g, key: s.key }] : [];
      });
    const thumbs: ThumbCopy[] = [];
    if (vols.length && copyVolumeMarks(book, vols, singles, thumbs)) await persist(book);
    await copyThumbs(thumbs).catch(() => {});
  } else {
    const names = roots?.length
      ? roots.map((r) => r.name)
      : [...new Set(folders.map((g) => (g.path ?? '').split('/')[0]))];
    const first = names.sort(natural)[0];
    book = newMerged(order, first, fit ? top!.path : names.length === 1 ? names[0] : null, roots, place);
    const thumbs: ThumbCopy[] = [];
    copyVolumeMarks(book, order, singles, thumbs);
    books.set(book.id, book);
    await persist(book);
    await copyThumbs(thumbs).catch(() => {});
  }
  if (fit && rename(book)) await renamed(book);
  const list: Book[] = [book];
  for (const g of loose) {
    const b = await addGroup(g, place);
    if (b) list.push(b);
  }
  if (!(shelfOpen() && current) && current !== book) select(book, { quiet: true });
  imported(list, place);
  const src = fileSources(book),
    done = fit ? oneText(book) : fmt('mergedDone', { name: clipEnd(title(book)), n: src.length });
  say([done, oddText(odd), packText(issues)].filter(Boolean).join(' · '), odd?.n || issues?.length ? 8000 : undefined);
}
export function install(c: Ctx): void {
  ctx = c;
  useHibOpen(openZip);
}
