import type { Ctx } from '../types/ctx.ts';
import type { Book, BookId, DirRef } from '../types/model.ts';
import type { RefPermission } from '../types/provider.ts';
import { parseReadingPosKey, readingPositions } from '../core/readingPositions.ts';
import type { HibRoot, HibSigs, HibSync, HibWrite } from '../core/bookhib.ts';
import type { HibDeps } from '../core/exportrun.ts';
import { canHib, createHibSync, hibPlan, hibRoot, hibSigs, hibTarget, levelOf } from '../core/bookhib.ts';
import { writeHib } from '../core/exportrun.ts';
import { buildHib, openHib } from '../core/hib.ts';
import { keepBook, keepKind } from '../core/thumbkeys.ts';
import { normalize } from '../core/normalize.ts';
import { storage } from '../core/store.ts';
import { errName, fsOf, timed } from '../core/handles.ts';
import { extend } from '../core/lang.ts';
import { say } from '../ui/dom.ts';
import { openZip } from '../pack/zip.ts';
import { zipWriter } from '../pack/zipwrite.ts';
import { identify } from '../pack/binding.ts';

declare const __MV_VERSION__: string;

extend({
  bookHib: ['Save data with the book', '随书存档', '本と一緒にデータを保存', '책과 함께 데이터 저장'],
  bookHibN: ['Save data with the books', '随书存档', '本と一緒にデータを保存', '책과 함께 데이터 저장'],
  bookHibRetry: ['Save now', '补写存档', '今すぐ保存', '지금 저장'],
  bookHibOn: [
    'Saving data with “{name}”: hibako.hib next to its files is kept up to date',
    '已开启随书存档：《{name}》的数据会同步写到它旁边的 .hib 文件',
    '「{name}」のデータを本の隣の .hib ファイルにも保存します',
    '「{name}」의 데이터를 책 옆의 .hib 파일에도 저장합니다',
  ],
  bookHibOnN: [
    'Saving data with {n} books',
    '已对 {n} 本书开启随书存档',
    '{n} 冊の本でデータを一緒に保存します',
    '책 {n}권의 데이터를 함께 저장합니다',
  ],
  bookHibOff: [
    'Stopped saving data with {n} book(s); existing .hib files are left as they are',
    '已对 {n} 本书关闭随书存档，已有的 .hib 文件留着',
    '{n} 冊の保存をやめました。既存の .hib ファイルはそのまま残ります',
    '책 {n}권의 함께 저장을 껐습니다. 기존 .hib 파일은 그대로 둡니다',
  ],
  bookHibDenied: [
    'No permission to write, not turned on for {n} book(s)',
    '没有得到写入权限，{n} 本书未开启随书存档',
    '書き込みの許可がないため、{n} 冊はオンにしませんでした',
    '쓰기 권한이 없어 책 {n}권은 켜지 않았습니다',
  ],
  bookHibAsk: [
    'To save data with “{name}”, allow writing to its folder.',
    '为《{name}》开启随书存档，需要允许写入它所在的文件夹。',
    '「{name}」のデータを一緒に保存するには、フォルダーへの書き込みを許可してください。',
    '「{name}」의 데이터를 함께 저장하려면 폴더 쓰기를 허용하세요.',
  ],
  bookHibAllow: ['Allow', '允许', '許可', '허용'],
  bookHibPick: [
    'To save data with “{name}”, choose the folder that contains “{pack}” (the save file goes next to it).',
    '为《{name}》开启随书存档，请选择「{pack}」所在的文件夹（存档写在包旁边）。',
    '「{name}」のデータを一緒に保存するには、「{pack}」があるフォルダーを選んでください（保存ファイルはその隣に置きます）。',
    '「{name}」의 데이터를 함께 저장하려면 「{pack}」이 있는 폴더를 선택하세요(저장 파일은 그 옆에 둡니다).',
  ],
  bookHibChoose: ['Choose folder', '选择文件夹', 'フォルダーを選ぶ', '폴더 선택'],
  bookHibNoPack: [
    '“{pack}” isn’t in that folder',
    '所选文件夹里没有「{pack}」',
    'そのフォルダーに「{pack}」がありません',
    '그 폴더에 「{pack}」이 없습니다',
  ],
  bookHibDone: ['Save file written', '已写入随书存档', '保存ファイルを書き込みました', '저장 파일을 썼습니다'],
  bookHibWait: [
    'Couldn’t write the save file now; it will be written later',
    '暂时写不了随书存档，稍后补写',
    '今は保存ファイルを書き込めません。あとで書き込みます',
    '지금은 저장 파일을 쓸 수 없습니다. 나중에 씁니다',
  ],
  bookHibNewer: [
    'The save file of “{name}” comes from a newer version of the app and was left as it is. Update the app first.',
    '《{name}》的随书存档来自更新的版本，没有覆盖。请先更新应用',
    '「{name}」の保存ファイルは新しいバージョンのものなので、上書きしませんでした。先にアプリを更新してください',
    '「{name}」의 저장 파일은 더 새로운 버전의 것이어서 덮어쓰지 않았습니다. 먼저 앱을 업데이트하세요',
  ],
});

const LOCK = 'mv-bookhib',
  PENDING = 'mv-hibPending',
  START = 10_000;
type Note = { type: 'flush' } | { type: 'now'; ids: BookId[] };

let ctx: Ctx | null = null,
  engine: HibSync | null = null,
  post: (n: Note) => void = () => {};
const sigs = new Map<BookId, HibSigs>(),
  warned = new Set<BookId>();

const deps = (): HibDeps => ({
  zip: zipWriter,
  thumb: (key) => storage().thumbs.get(key),
  version: __MV_VERSION__,
  pos: (b) => readingPositions.get(b.id),
  now: () => Date.now(),
});
const access = (dir: DirRef, ask: boolean): Promise<RefPermission> =>
  ask
    ? ctx!.host.files.writeAccess(dir, true)
    : timed(dir, () => ctx!.host.files.writeAccess(dir, false)).catch((): RefPermission => 'prompt');
async function stored(id: BookId): Promise<Book | null> {
  const rec = await storage().books.get(id);
  return rec && typeof rec === 'object' ? normalize(rec) : null;
}
const sigsOf = (book: Book, root: HibRoot): HibSigs => {
  const plan = hibPlan(book, root);
  return hibSigs(
    buildHib(book, {
      pathOf: plan.pathOf,
      pos: readingPositions.get(book.id),
      version: '',
      now: 0,
      ...(root.at === 'pack' && { pack: root.pack }),
      ...(plan.packs && { packs: plan.packs }),
    }),
  );
};
async function writeBook(id: BookId): Promise<HibWrite> {
  const book = await stored(id);
  if (!book?.hibSync) {
    sigs.delete(id);
    return 'skip';
  }
  const root = hibRoot(book);
  if (!root) return 'skip';
  const { dir, name } = hibTarget(root);
  if (!dir || (await access(dir, false)) !== 'granted') return 'wait';
  const io = fsOf(),
    prior = await timed(dir, async () => io.getFile(await io.child(dir, name))).catch((e) => {
      if (errName(e) === 'NotFoundError') return null;
      throw e;
    });
  if (prior && (await openHib(openZip, prior))?.hib.newer) {
    if (!warned.has(id)) say(ctx!.fmt('bookHibNewer', { name: ctx!.title(book) }));
    warned.add(id);
    return 'newer';
  }
  const hib = await writeHib(
    ctx!.host.files.writeFolderAt(dir),
    name,
    book,
    hibPlan(book, root),
    deps(),
    root.at === 'pack' ? root.pack : undefined,
  );
  sigs.set(id, hibSigs(hib));
  return 'done';
}
const watched = (id: BookId | null): id is BookId => !!id && (!!ctx!.books.get(id)?.hibSync || sigs.has(id));
async function bookWritten(id: BookId): Promise<void> {
  if (!engine || !watched(id)) return;
  const book = await stored(id).catch(() => null);
  const root = book?.hibSync ? hibRoot(book) : null;
  if (!book || !root) {
    engine.drop(id);
    sigs.delete(id);
    return;
  }
  const level = levelOf(sigs.get(id), sigsOf(book, root));
  if (level) engine.touch(id, level);
}
function thumbWritten(key: string): void {
  const id = keepBook(key),
    kind = keepKind(key);
  if (engine && kind && watched(id)) engine.touch(id, kind === 'custom' || kind === 'bm' ? 'soon' : 'late');
}
function posWritten(key: string): void {
  const id = parseReadingPosKey(key);
  if (engine && watched(id)) engine.touch(id, 'late');
}
const ids = (v: unknown): BookId[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
function pending(): { u: BookId[]; f: BookId[] } {
  try {
    const v = JSON.parse(storage().kv.get(PENDING) ?? 'null') as { u?: unknown; f?: unknown } | null;
    return { u: ids(v?.u), f: ids(v?.f) };
  } catch {
    return { u: [], f: [] };
  }
}
function savePending(u: BookId[], f: BookId[]): void {
  try {
    if (u.length || f.length) storage().kv.set(PENDING, JSON.stringify({ u, f }));
    else storage().kv.remove(PENDING);
  } catch {}
}
function lead(): void {
  const was = pending(),
    later = new Set([...was.u, ...was.f]);
  engine = createHibSync({ write: writeBook, unsaved: savePending });
  engine.restore(was.u, was.f);
  for (const b of [...ctx!.books.values()]) {
    if (!b.hibSync) continue;
    if (later.has(b.id)) continue;
    const root = hibRoot(b);
    if (root) sigs.set(b.id, sigsOf(b, root));
  }
  setTimeout(() => void engine?.retry(), START);
}
async function writeNow(ids: BookId[]): Promise<Array<HibWrite | null>> {
  if (engine) return Promise.all(ids.map((id) => engine!.now(id)));
  post({ type: 'now', ids });
  return ids.map(() => null);
}

async function pickParent(book: Book, root: Extract<HibRoot, { at: 'pack' }>): Promise<DirRef | null> {
  const c = ctx!;
  const ok = await c.confirm(c.fmt('bookHibPick', { name: c.title(book), pack: root.name }), {
    ok: c.t('bookHibChoose'),
  });
  if (!ok) return null;
  const folder = await c.host.files.pickWriteFolder({ id: LOCK }).catch(() => null),
    dir = folder?.ref?.();
  if (!dir) return null;
  const io = fsOf(),
    files = await Promise.all(root.files.map((f) => timed(dir, () => io.child(dir, f.name)))).catch(() => null);
  if (!files || (await identify(root.files, files, (a, b) => io.isSameEntry(a, b))) !== 'same') {
    say(c.fmt('bookHibNoPack', { pack: root.name }));
    return null;
  }
  return dir;
}
async function grant(book: Book): Promise<boolean | null> {
  const c = ctx!,
    root = hibRoot(book);
  if (!root) return false;
  if (root.at === 'pack' && !root.parent) {
    const dir = await pickParent(book, root);
    if (!dir || !root.files.every((f, i) => book.sources[0]?.file?.[i] === f)) return null;
    for (const s of book.sources) s.parent = dir;
    return true;
  }
  const dir = hibTarget(root).dir!;
  let p = await access(dir, false);
  if (p !== 'granted') p = await access(dir, true);
  if (p === 'prompt' && (await c.confirm(c.fmt('bookHibAsk', { name: c.title(book) }), { ok: c.t('bookHibAllow') })))
    p = await access(dir, true);
  return p === 'granted';
}
export async function setBookHib(list: readonly Book[], on: boolean): Promise<void> {
  const c = ctx;
  if (!c) return;
  if (!on) {
    const off = list.filter((b) => b.hibSync);
    for (const b of off) {
      delete b.hibSync;
      if (!(await c.persist(b)).ok) return;
      engine?.drop(b.id);
      sigs.delete(b.id);
    }
    if (off.length) say(c.fmt('bookHibOff', { n: off.length }));
    return;
  }
  const done: Book[] = [];
  let denied = 0;
  for (const b of list) {
    if (b.hibSync || !canHib(b) || c.expired(b)) continue;
    const ok = await grant(b);
    if (!ok) {
      if (ok === false) denied++;
      continue;
    }
    b.hibSync = true;
    if (!(await c.persist(b)).ok) return;
    done.push(b);
  }
  if (denied) say(c.fmt('bookHibDenied', { n: denied }));
  else if (done.length)
    say(done.length === 1 ? c.fmt('bookHibOn', { name: c.title(done[0]) }) : c.fmt('bookHibOnN', { n: done.length }));
  await writeNow(done.map((b) => b.id));
}
export const hibWaiting = (book: Book): boolean => !!book.hibSync && pending().f.includes(book.id);
export async function retryBookHib(book: Book): Promise<void> {
  const c = ctx;
  if (!c || !book.hibSync) return;
  const root = hibRoot(book),
    picks = root?.at === 'pack' && !root.parent;
  const ok = await grant(book);
  if (ok === false) say(c.fmt('bookHibDenied', { n: 1 }));
  if (!ok) return;
  if (picks && !(await c.persist(book)).ok) return;
  const [r] = await writeNow([book.id]);
  if (r === 'newer') say(c.fmt('bookHibNewer', { name: c.title(book) }));
  else if (r) say(c.t(r === 'done' ? 'bookHibDone' : 'bookHibWait'));
}

export async function enableBookHib(list: readonly Book[]): Promise<void> {
  const c = ctx;
  if (!c) return;
  const ids: BookId[] = [];
  for (const b of list) {
    if (!canHib(b)) continue;
    if (!b.hibSync) {
      b.hibSync = true;
      if (!(await c.persist(b)).ok) return;
    }
    ids.push(b.id);
  }
  await writeNow(ids);
}

export function install(c: Ctx): void {
  ctx = c;
  const { windows } = c.host,
    channel = windows.channel(LOCK);
  post = (n) => channel?.post(n);
  channel?.onMessage((m) => {
    const n = m as Note;
    if (!engine || !n || typeof n !== 'object') return;
    if (n.type === 'flush') void engine.flush();
    else if (n.type === 'now' && Array.isArray(n.ids))
      for (const id of n.ids) if (typeof id === 'string') void engine.now(id);
  });
  if (windows.locks)
    void windows.locks
      .request(LOCK)
      .then(lead)
      .catch(() => {});
  else lead();
  storage().onWrite((store, method, key) => {
    if (!engine || typeof key !== 'string') return;
    if (store === 'books') void bookWritten(key);
    else if (store === 'thumbs' && method === 'put') thumbWritten(key);
  });
  c.on('remoteBooks', (ids) => {
    for (const id of ids) void bookWritten(id);
  });
  c.on('remoteWrite', (keys) => {
    for (const k of keys) thumbWritten(k);
  });
  c.on('kv', posWritten);
  c.on('storage', posWritten);
  windows.onVisibility((hidden) => {
    if (!hidden) void engine?.retry();
  });
  windows.onPageHide(() => {
    if (engine) void engine.flush();
    else post({ type: 'flush' });
  });
}
