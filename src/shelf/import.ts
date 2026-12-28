import type { ShelfTarget } from '../core/types.ts';
import type { Ctx } from '../types/ctx.ts';
import type { Book, BookId, DirRef, FileRef, FolderBook, Source } from '../types/model.ts';
import type { PackIssue, ScanGroup, SkippedCounter } from '../types/provider.ts';
import type { AddItem } from './addlist.ts';
import { natural, compareDirs, clipEnd, clipMid, pageList } from '../core/model.ts';
import { isLoose, isWhole, down } from '../core/sources.ts';
import { guardTask } from '../core/tasklock.ts';
import { addLoose, addLooseSubs } from '../core/loose.ts';
import {
  skipped,
  handleEvents,
  fileGroups,
  inputPacks,
  looseImages,
  looseFiles,
  isPackFile,
  shellRoot,
  isScanHib,
  useHibOpen,
  scanUnits,
  complete,
  failedPack,
} from '../core/scan.ts';
import type { ScanUnit } from '../core/scan.ts';
import { hibDir, packHome, shallow, under } from '../core/hibpath.ts';
import { fileSources, hibShape, rootDir } from '../core/bookhib.ts';
import { isHib } from '../core/hib.ts';
import { expired } from '../core/status.ts';
import { t, fmt, title } from '../core/locale.ts';
import { emit } from '../core/events.ts';
import { schedule } from '../core/bookqueue.ts';
import { books, requireSaved, pull } from '../core/books.ts';
import { newBook } from '../core/normalize.ts';
import { bookDraft, clonePage, mergedShape, planBookShape, withSources } from '../core/shape.ts';
import type { ShapeRoot } from '../core/shape.ts';
import { canReturn, planImport } from '../core/importplan.ts';
import { makeup } from '../core/stats.ts';
import { LibraryError } from '../core/library.ts';
import { syncTimes } from '../core/pagetimes.ts';
import { shelf, say, icon, make } from '../ui/dom.ts';
import { isStopped } from '../core/importqueue.ts';
import type { ImportJob } from '../core/importqueue.ts';
import { enqueueImport, reportImportProblems } from './importbar.ts';
import { current, select } from '../reader/session.ts';
import { folder, isPackGroup, linkBatch, saveDraft, sourceMatches } from './relink.ts';
import { pathWithin } from '../core/handles.ts';
import { setBookHib } from './bookhib.ts';
import { openZip } from '../pack/zip.ts';
import { packTitle } from '../pack/volumes.ts';
import { recoverCover } from './cover.ts';
import { split } from './addlist.ts';
import { topRank, lift } from './order.ts';
import { extend } from '../core/lang.ts';
import { importIndex, pairVolumes } from './importindex.ts';
import type { Hit } from './importindex.ts';
import { copyVolumeImages, exportedVolumes, keepsakes } from './importimages.ts';

extend({
  importTo: ['Import to', '导入到', '追加先', '가져올 위치'],
  importArchive: [
    'Existing books will also be archived.',
    '重复导入会归档已有的书。',
    '既存の本もアーカイブします。',
    '기존 책도 보관합니다.',
  ],
  importUnarchive: [
    'Existing books will also be unarchived.',
    '重复导入会取消已有书的归档。',
    '既存の本もアーカイブを解除します。',
    '기존 책도 보관을 해제합니다.',
  ],
  mergedDone: [
    'Imported as one book: {name} ({n} sources)',
    '已合成一本：{name}（{n} 个来源）',
    '1 冊にまとめました：{name}（ソース {n} 個）',
    '한 권으로 가져왔습니다: {name} (소스 {n}개)',
  ],
  oneDone: [
    'Imported as one book: {name}',
    '已导入为一本：{name}',
    '1 冊として読み込みました：{name}',
    '한 권으로 가져왔습니다: {name}',
  ],
  oneSource: [
    'Imported as one book: {name} · Source: {path}',
    '已导入为一本：{name} · 来源：{path}',
    '1 冊として読み込みました：{name} · ソース：{path}',
    '한 권으로 가져왔습니다: {name} · 소스: {path}',
  ],
  srcAdded: ['{n} sources added', '已添加 {n} 个来源', 'ソースを {n} 個追加しました', '소스 {n}개를 추가했습니다'],
  srcDup: [
    '{n} already in this book',
    '{n} 个已在这本书里',
    '{n} 個はすでにこの本にあります',
    '{n}개는 이미 이 책에 있습니다',
  ],
  srcOnly: [
    'Only folders or archives can be added',
    '只能添加文件夹或压缩包',
    '追加できるのはフォルダーか圧縮ファイルだけです',
    '폴더나 압축 파일만 추가할 수 있습니다',
  ],
  unsupportedN: [
    '{n} files in unsupported formats were not imported ({exts})',
    '有 {n} 个文件的格式不受支持，未导入（{exts}）',
    '{n} 個のファイルは対応していない形式のため読み込みませんでした（{exts}）',
    '지원하지 않는 형식의 파일 {n}개는 가져오지 않았습니다 ({exts})',
  ],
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
  packImportAmbiguous: [
    'Conflicting volumes: select each set separately',
    '分卷冲突，请按目录或分组重新选择',
    '分割ファイルが重複しています。組ごとに選択してください',
    '분할 파일이 겹칩니다. 묶음별로 선택하세요',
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
  hibNewer: [
    '{n} .hib files were saved by a newer version of the app, so their bookmarks and tags were not read. Update the app, then import again.',
    '有 {n} 个 .hib 随书存档来自更新的版本，其中的书签、标签等没有读取。请更新应用后重新导入',
    '.hib ファイル {n} 個は新しいバージョンで保存されているため、しおりやタグを読み込みませんでした。アプリを更新してから、もう一度読み込んでください',
    '.hib 파일 {n}개는 더 새로운 버전에서 저장되어 책갈피와 태그를 읽지 않았습니다. 앱을 업데이트한 뒤 다시 가져오세요',
  ],
  packImportUnsupported: [
    "{names}: {n} videos or audio files use a compression method that is not supported and can't be played. Unpack them before adding.",
    '{names} 里有 {n} 个音视频用了不支持的压缩方式，无法播放，请先解压再添加',
    '{names} には対応していない圧縮方式の動画・音声が {n} 個あり、再生できません。展開してから追加してください',
    '{names}에 지원하지 않는 압축 방식의 동영상·오디오가 {n}개 있어 재생할 수 없습니다. 압축을 푼 뒤 추가하세요',
  ],
});
export type ImportHow = 'many' | 'one' | 'loose';
const shelfOpen = (): boolean => !!(shelf as HTMLDialogElement | null)?.open;
const LIST = 5;
const listOf = (items: readonly string[], max = LIST): string =>
  items.slice(0, max).join(t('packImportSep')) +
  (items.length > max ? fmt('packImportMore', { n: items.length - max }) : '');
const whyOf = (x: PackIssue): string =>
  x.missing?.length
    ? fmt('packImportMissing', { names: listOf(x.missing) })
    : t(
        x.error === 'AmbiguousVolumes'
          ? 'packImportAmbiguous'
          : x.error === 'TimeoutError'
            ? 'packImportTimeout'
            : x.error === 'NotAllowedError' || x.error === 'SecurityError'
              ? 'packImportDenied'
              : 'packImportBroken',
      );
const packLines = (issues: readonly PackIssue[] | null | undefined): string[] => {
  const bad = issues?.filter((x) => x.missing?.length || x.error) ?? [],
    big = issues?.filter((x) => x.big) ?? [],
    odd = issues?.filter((x) => x.unsupported) ?? [],
    newer = issues?.filter((x) => x.newer).length;
  return [
    bad.length
      ? fmt('packImportFailed', {
          n: bad.length,
          list: listOf(
            bad.map((x) => fmt('packImportItem', { name: x.name, why: whyOf(x) })),
            bad.length,
          ),
        })
      : '',
    big.length
      ? fmt('packImportBig', {
          names: listOf(
            big.map((x) => x.name),
            big.length,
          ),
          n: big.reduce((n, x) => n + (x.big ?? 0), 0),
        })
      : '',
    odd.length
      ? fmt('packImportUnsupported', {
          names: listOf(
            odd.map((x) => x.name),
            odd.length,
          ),
          n: odd.reduce((n, x) => n + (x.unsupported ?? 0), 0),
        })
      : '',
    newer ? fmt('hibNewer', { n: newer }) : '',
  ].filter(Boolean);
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
const byPlace = (a: Book, b: Book): number =>
  Number(isLoose(a)) - Number(isLoose(b)) ||
  compareDirs(a.path ?? title(a), b.path ?? title(b)) ||
  natural(title(a), title(b));

let ctx: Ctx;
let active: ReturnType<typeof importIndex> | undefined;
type ImportTarget = ShelfTarget | 'library' | 'archive';

export function importTarget(): ImportTarget {
  if (ctx.route.current() === 'library' && ctx.shelfView() === 'library')
    return ctx.get('libScope') === 'archive' ? 'archive' : 'library';
  return ctx.shelves.captureTarget();
}

export function showImportTarget(el: HTMLElement, target: ImportTarget) {
  const name =
    typeof target === 'string'
      ? t(target === 'archive' ? 'scopeArchive' : 'scopeLibrary')
      : target.expected
        ? fmt('setNow', { s: target.expected.name })
        : t('setTempNow');
  const line = make('div', 'import-to'),
    label = make('strong', '', name);
  label.dataset.tip =
    name + (typeof target === 'string' ? '\n' + t(target === 'archive' ? 'importArchive' : 'importUnarchive') : '');
  line.append(
    icon(target === 'archive' ? 'archive' : target === 'library' ? 'store' : 'library'),
    make('span', '', t('importTo')),
    label,
  );
  el.replaceChildren(line);
}

export function importAs(
  how: ImportHow,
  items: readonly AddItem[] | Promise<readonly AddItem[]>,
  target = importTarget(),
  odd: SkippedCounter = skipped(),
): Promise<void> {
  const key = typeof target === 'string' ? target : target.id ? 'named:' + target.id : 'temp:' + target.tempId;
  return guardTask(
    ctx.host.windows.locks,
    enqueueImport(how + ':' + key, items, (list, job) => importNow(job, how, list, odd, target)),
  );
}

export function addSources(id: BookId, items: readonly AddItem[] | Promise<readonly AddItem[]>, odd = skipped()) {
  return guardTask(
    ctx.host.windows.locks,
    enqueueImport('into:' + id, items, (list, job) => addNow(job, id, list, odd)),
  );
}
async function addNow(job: ImportJob, id: BookId, items: readonly AddItem[], odd: SkippedCounter): Promise<number> {
  const book = folder(books.get(id));
  if (!book) return 0;
  const { handles, files, dirs } = split(items),
    zips = handles.filter((h): h is FileRef => h.kind === 'file' && isPackFile(h.name)),
    nested = files.filter((f) => f.webkitRelativePath && !isPackFile(f.name)),
    loose = items.some((x) => x.kind === 'file' && !isPackFile(x.name)),
    packs = { issues: [] as PackIssue[], signal: job.signal },
    root = rootDir(book),
    found: ScanGroup[] = [];
  let inside = !!root;
  async function take(list: Array<DirRef | FileRef>, dir?: DirRef) {
    for await (const unit of scanUnits(handleEvents(list, odd, job.io, packs), job))
      for (const g of unit.groups) {
        const parts = root && (await job.wait(pathWithin(root.dir, dir ?? g.file![0])));
        if (!root || !parts) inside = false;
        const rest = (g.path ?? '').split('/');
        found.push(
          root && parts
            ? {
                ...g,
                path: [root.path, ...(dir ? [...parts, ...rest.slice(1)] : [...parts.slice(0, -1), ...rest])].join('/'),
              }
            : g,
        );
      }
  }
  for (const dir of dirs) await take([dir], dir);
  if (zips.length) await take(zips);
  if (files.length) {
    const plain = fileGroups(nested, odd);
    for await (const g of inputPacks(files, odd, packs)) if (!('end' in g)) plain.push(g);
    if (plain.length) inside = false;
    found.push(...plain);
  }
  job.commit();
  const pairs = new Map<ScanGroup, Source>(),
    fresh: ScanGroup[] = [];
  let dup = 0;
  for (const g of found) {
    let hit: Source | undefined;
    for (const s of book.sources)
      if ((!s.dir && !s.file && !isPackGroup(g) && s.path === g.path) || (await sourceMatches(s, g))) {
        hit = s;
        break;
      }
    if (hit && (!down(book, hit) || [...pairs.values()].includes(hit))) {
      dup++;
      continue;
    }
    if (hit) pairs.set(g, hit);
    fresh.push(g);
  }
  if (fresh.length) {
    await saveDraft(
      book,
      () => ({ book: withSources(book, fresh, pairs, inside ? root : undefined, dirs), thumbs: [] }),
      job,
    );
    for (const b of books.values()) if (b.virtual) syncTimes(b);
    ctx.pbf.check([book]);
    ctx.redrawShelf();
    emit('books');
  }
  reportImportProblems([oddText(odd), ...packLines(packs.issues)].filter(Boolean));
  emit('tally', 'skip', odd.all);
  const text = [
    fresh.length && fmt('srcAdded', { n: fresh.length }),
    dup && fmt('srcDup', { n: dup }),
    loose && t('srcOnly'),
  ].filter(Boolean);
  if (text.length) say(text.join(' · '));
  if (fresh.length && book.hibSync && !hibShape(book)) await setBookHib([book], false);
  return Number(found.length > 0 || loose);
}

function rootOf(unit: ScanUnit): ShapeRoot {
  const u = unit.root,
    g = unit.groups[0];
  return u
    ? { ...u, title: u.at === 'pack' ? packTitle(u.name) : u.name }
    : { at: 'folder', title: g.title!, root: g.path ?? '', dir: g.dir };
}
function combined(groups: ScanGroup[], dirs: DirRef[], top: { dir: DirRef; path: string } | null): ShapeRoot {
  if (top && groups.every((g) => shallow(under(isPackGroup(g) ? packHome(g) : (g.path ?? ''), top.path))))
    return { at: 'folder', dir: top.dir, root: top.path, title: top.dir.name };
  const names = dirs.length ? dirs.map((r) => r.name) : [...new Set(groups.map((g) => (g.path ?? '').split('/')[0]))];
  return { at: 'multiple', roots: dirs, title: names.sort(natural)[0], root: names.length === 1 ? names[0] : '' };
}
function volumePairs(book: FolderBook, groups: ScanGroup[], hits: Hit[], root: ShapeRoot, returning: boolean) {
  const pairs = pairVolumes(book, hits),
    left = new Set(book.sources);
  for (const s of pairs.values()) left.delete(s);
  if (returning && left.size) {
    const vols = exportedVolumes(book);
    for (const g of groups) {
      if (pairs.has(g)) continue;
      const path = root.at === 'multiple' ? g.path : hibDir(g, { at: root.at, root: root.root });
      const options = [...left].filter(
        (s) =>
          down(book, s) &&
          isPackGroup(s) === isPackGroup(g) &&
          (isPackGroup(g)
            ? s.locator?.uri === g.locator?.uri &&
              (!s.locator?.group ||
                (s.locator.group === g.locator?.group && (s.locator.generation ?? 0) <= (g.locator?.generation ?? 0)))
            : isWhole(book, s) || s.key === path || (!!path && vols.get(s.key)?.has(path))),
      );
      if (options.length === 1) {
        pairs.set(g, options[0]);
        left.delete(options[0]);
      }
    }
  }
  return pairs;
}
async function importNow(
  job: ImportJob,
  how: ImportHow,
  items: readonly AddItem[],
  odd: SkippedCounter,
  destination: ImportTarget,
) {
  const { handles, files, dirs } = split([...items].sort((a, b) => natural(a.name, b.name))),
    packs = { issues: [] as PackIssue[], signal: job.signal },
    notes: string[] = [],
    covers: Book[] = [],
    done = new Map<string, Book>(),
    first = !books.size,
    quiet = shelfOpen() && !!current,
    links = linkBatch(),
    index = (active = importIndex(job));
  let rank = topRank(books.values()),
    head = '';
  function applyScope(book: Book) {
    if (destination === 'archive') book.archived = true;
    else if (destination === 'library') delete book.archived;
  }
  function took(book: Book) {
    index.index(book.id);
    if (done.has(book.id)) return;
    done.set(book.id, book);
    job.added();
  }
  async function addAlbum(g: ScanGroup) {
    const prior = index.loose();
    if (!g.pages.length && !prior) return;
    const had = new Set(prior?.pages.map((p) => p.name));
    const { book } = await saveDraft(
      prior,
      async () => {
        const book = prior ? bookDraft(prior) : newBook({ title: null });
        if (g.pages.length) {
          await addLoose(book, g.pages.map(clonePage), g.subs, job.io);
          book.rank = rank;
        } else if (!addLooseSubs(book, g.subs)) throw new NoMatch();
        applyScope(book);
        return { book, thumbs: [] };
      },
      job,
    );
    took(book);
    emit('tally', 'add', makeup(pageList(book).filter((p) => !had.has(p.name))));
  }
  async function saveUnit(unit: ScanUnit, combinedRoot?: ShapeRoot, rename?: string) {
    const { groups } = unit;
    if (groups[0].title === null) return addAlbum(groups[0]);
    const root = combinedRoot ?? rootOf(unit),
      merged = mergedShape(groups, root),
      found = !combinedRoot && isScanHib(unit.root) ? unit.root : undefined,
      hits: Hit[] = [],
      singles = new Map<ScanGroup, Book | undefined>();
    for (const g of groups) {
      const match = await index.match(g, !unit.root || !!combinedRoot);
      hits.push(...match);
      singles.set(
        g,
        match.findLast((x) => x.physical && isWhole(x.book, x.source))?.book ??
          match.find((x) => isWhole(x.book, x.source))?.book,
      );
    }
    const twin = found?.hib.id ? books.get(found.hib.id) : undefined;
    let target = merged
      ? await index.findMerged(root.roots ?? (root.dir ? [root.dir] : []), groups, hits)
      : folder(singles.get(groups[0]));
    if (!target && twin && expired(twin) && canReturn(twin, merged, root.at === 'pack')) {
      const candidate = folder(twin);
      if (
        candidate &&
        (root.at !== 'pack' ||
          !candidate.sources.some((s) => s.locator?.group) ||
          hits.some((h) => h.physical && h.book === candidate))
      )
        target = candidate;
    }
    if (hits.some((h) => !h.valid() || books.get(h.book.id) !== h.book || !h.book.sources.includes(h.source)))
      throw new LibraryError('conflict');
    const returning = !!target && twin === target && expired(target);
    let recover = false;
    const { book, plan } = await saveDraft(
      target,
      async () => {
        const pairs = target ? volumePairs(target, groups, hits, root, returning) : undefined,
          shape = planBookShape(groups, root, target, 'observe', pairs),
          plan = planImport(shape, rank, found, twin, rename);
        applyScope(plan.book);
        if (plan.adopted) {
          const kept = await keepsakes(plan, plan.adopted, {
            fresh: !target,
            twin,
            custom: plan.custom,
            platform: ctx.host.system.platform(),
          }).catch(() => false);
          recover = !!plan.custom && !kept;
        }
        if (combinedRoot)
          await copyVolumeImages(
            plan,
            shape.volumes.filter((v) => !v.previous),
            singles,
          ).catch(() => {});
        return plan;
      },
      job,
    );
    for (const h of hits)
      if (h.book !== book && (merged || !isWhole(h.book, h.source))) links.add(h.book, h.group, h.source, h.valid);
    took(book);
    if (plan.thumbs.length) ctx.coverChanged(book.id);
    if (recover) covers.push(book);
    if (plan.announce) notes.push(fmt('hibUpdated', { name: clipEnd(title(book)) }));
    else if (twin && !target) notes.push(fmt('hibSameBook', { name: clipEnd(title(twin)) }));
    if (how === 'one' && !head) {
      const name = clipEnd(title(book)),
        sources = fileSources(book),
        path = sources.join(t('packImportSep'));
      head =
        root.at === 'multiple'
          ? fmt('mergedDone', { name, n: sources.length })
          : path && path !== title(book)
            ? fmt('oneSource', { name, path: clipMid(path) })
            : fmt('oneDone', { name });
    }
  }
  async function add(unit: ScanUnit, combinedRoot?: ShapeRoot, rename?: string) {
    if (unit.status !== 'complete') return;
    rank++;
    try {
      await saveUnit(unit, combinedRoot, rename);
    } catch (e) {
      if (e instanceof NoMatch) return;
      if (!(e instanceof LibraryError) || e.code !== 'conflict') throw e;
      const id = isScanHib(unit.root) ? unit.root.hib.id : undefined;
      if (id && !books.has(id)) {
        await job.wait(pull([id]));
        index.index(id);
      } else if (unit.groups[0].title === null) {
        const winner = [...books.values()].find(isLoose);
        if (winner) index.index(winner.id);
      } else throw e;
      await saveUnit(unit, combinedRoot, rename);
    }
  }
  async function* scan() {
    job.count(files.length + handles.filter((h) => h.kind === 'file').length);
    const plain = files.filter((f) => !isPackFile(f.name) && !isHib(f.name));
    if (how === 'loose') {
      const rest = handles.filter((h) => h.kind === 'directory' || (!isPackFile(h.name) && !isHib(h.name)));
      for (const g of await job.wait(looseImages(rest, odd, job.io))) yield complete([g]);
      for (const g of looseFiles(plain, odd)) yield complete([g]);
      const packsOnly = handles.filter((h) => h.kind === 'file' && (isPackFile(h.name) || isHib(h.name)));
      yield* scanUnits(handleEvents(packsOnly, odd, job.io, packs), job);
    } else {
      yield* scanUnits(handleEvents(handles, odd, job.io, packs), job);
      for (const g of fileGroups(plain, odd)) yield complete([g]);
    }
    if (files.length) yield* scanUnits(inputPacks(files, odd, packs), job);
  }
  async function run() {
    if (how !== 'one') {
      for await (const unit of scan()) await add(unit);
      return;
    }
    const top =
      dirs.length === 1 && !files.length
        ? await shellRoot(dirs[0], job.preview).catch((e) => {
            if (isStopped(e)) throw e;
            return null;
          })
        : null;
    const folders: ScanUnit[] = [],
      loose: ScanUnit[] = [];
    for await (const unit of scan()) {
      job.check();
      if (unit.status === 'failed') return;
      if (unit.status === 'complete') (unit.groups[0].path ? folders : loose).push(unit);
    }
    if (packs.issues.some(failedPack)) return;
    job.commit();
    const dropped = dirs.length === 1 ? dirs[0].name : folders[0]?.groups[0].path?.split('/')[0];
    if (folders.length === 1) await add(folders[0], undefined, folders[0].root?.at === 'pack' ? undefined : dropped);
    else if (folders.length) {
      const groups = folders.flatMap((u) => u.groups),
        root = combined(groups, dirs, top);
      await add(complete(groups), root, root.at === 'folder' ? dropped : undefined);
    }
    for (const u of loose) await add(u);
  }
  try {
    await run();
  } catch (e) {
    if (!isStopped(e)) throw e;
  } finally {
    active = undefined;
    try {
      await links.flush();
    } finally {
      const sorted = [...done.values()].filter((b) => books.get(b.id) === b).sort(byPlace);
      reportImportProblems([oddText(odd), ...packLines(packs.issues)].filter(Boolean));
      emit('tally', 'skip', odd.all);
      const text = [head, ...notes].filter(Boolean).join(' · ');
      if (text) say(text, notes.length ? 8000 : undefined);
      if (sorted.length) {
        const moved = lift(sorted, books.values()).map(([b, r]) => ((b.rank = r), b));
        try {
          if (moved.length) requireSaved(await ctx.persistFields(moved, ['rank']));
        } finally {
          for (const b of books.values()) if (b.virtual) syncTimes(b);
          if (typeof destination !== 'string') {
            const result = await ctx.shelves.commit(destination, {
              kind: 'front',
              ids: sorted.filter((b) => books.get(b.id) === b).map((b) => b.id),
            });
            if (result !== 'saved') reportImportProblems([t('failed')]);
          }
          ctx.pbf.check(sorted);
          ctx.redrawShelf();
          emit('books');
          if (covers.length) void regrab(covers);
          if (!quiet && sorted.length > 1) {
            if (ctx.route.current() === 'reader') ctx.actions.shelf();
          } else if (!quiet && current !== sorted[0]) {
            select(sorted[0], { quiet: true, keep: true });
            if (first && current === sorted[0] && shelfOpen()) (shelf as HTMLDialogElement).close();
          }
        }
      }
    }
  }
  return done.size;
}
class NoMatch extends Error {}
async function regrab(list: readonly Book[]) {
  for (const b of list) if (books.get(b.id) === b) await recoverCover(b).catch(() => false);
}
export function install(c: Ctx) {
  ctx = c;
  useHibOpen(openZip);
  ctx.on('synced', (b, keys) => {
    if (keys.includes('sources')) active?.index(b.id);
  });
  ctx.on('remoteBooks', (ids) => {
    const batch = active;
    if (batch)
      void schedule(ids, async () => {
        if (active === batch) for (const id of ids) batch.index(id);
      }).catch((e) => console.warn(e));
  });
}
