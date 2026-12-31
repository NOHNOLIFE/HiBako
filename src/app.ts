import { natural, pageList } from './core/model.ts';
import { initStorage } from './core/store.ts';
import {
  createWebPlatform,
  createFsaDriver,
  createFsaProvider,
  createPackCache,
  createStreamHost,
} from './platform/web/index.ts';
import { createPackProvider } from './pack/provider.ts';
import { isPackName } from './pack/volumes.ts';
import { usePacks } from './core/scan.ts';
import { installSources } from './core/provider.ts';
import { t, fmt, title, lang, initLocale } from './core/locale.ts';
import { listeners, emit } from './core/events.ts';
import type { Ctx } from './types/ctx.ts';
import type { EventHandler, EventName } from './types/events.ts';
import { expired, probeAll } from './core/status.ts';
import { prefs, prefix, get, put } from './core/prefs.ts';
import { books, persist, persistFields, load } from './core/books.ts';
import { banner } from './ui/banner.ts';
import { alertBox, plainBody } from './ui/alertbox.ts';
import { main, shelf, make, icon, iconButton, safe, sayKey, holdRing } from './ui/dom.ts';
import { confirm } from './ui/confirm.ts';
import { noticeHost } from './ui/noticelayer.ts';
import { installIcons } from './ui/icons.ts';
import { getThumb, saveThumb, makeThumb } from './reader/thumbs.ts';
import { installFrames } from './reader/frames.ts';
import { current, view, createView, select, readingList, flush } from './reader/session.ts';
import { destination, remember, resume } from './reader/resume.ts';
import { openWindow } from './reader/newwin.ts';
import { localize, updateProgress, toolsState } from './reader/shell.ts';
import { actions } from './reader/actions.ts';
import { holdInput } from './reader/startup.ts';
import { createToolbar } from './reader/toolbar.ts';
import { refreshAll, packBroken, packChanged, recheck } from './shelf/refresh.ts';
import { install as prefsSync } from './core/prefs.ts';
import { install as bookStore } from './core/books.ts';
import { install as draftRecovery } from './panels/draftRecovery.ts';
import { install as shelves } from './core/shelves.ts';
import { takeHandoff } from './core/handoff.ts';
import { recallLost } from './core/lostlog.ts';
import type { Handoff } from './core/handoff.ts';
import { install as session } from './reader/session.ts';
import { install as bookEvents } from './reader/bookevents.ts';
import { install as readerShell } from './reader/shell.ts';
import { install as pageSort, sortIfNeeded } from './reader/sort.ts';
import { install as importer } from './shelf/import.ts';
import { install as filePick } from './shelf/pick.ts';
import { install as dropImport } from './shelf/drop.ts';
import { install as folderRefresh } from './shelf/refresh.ts';
import { install as bookRemove } from './shelf/remove.ts';
import { install as virtualBooks } from './shelf/virtual.ts';
import { install as access } from './reader/access.ts';
import { install as actionTable } from './reader/actions.ts';
import { install as dragScroll } from './ui/dragscroll.ts';
import { install as press } from './ui/press.ts';
import { install as tooltip } from './ui/tooltip.ts';
import { install as scrollbars } from './ui/scrollbar.ts';
import { install as readerNav } from './reader/nav.ts';
import { install as readerEdges } from './reader/edges.ts';
import { install as keyInput } from './reader/keys.ts';
import { install as windows } from './core/windows.ts';
import { install as shelfUI } from './shelf/shelf.ts';
import { install as settingsPanel, visitSwitch } from './panels/settings.ts';
import { install as backup } from './panels/backup.ts';
import { install as dataDir } from './panels/datadir.ts';
import { install as autoBackup } from './panels/autobackup.ts';
import { install as bookHib } from './shelf/bookhib.ts';
import { install as storagePanel } from './panels/storage.ts';
import { install as packPass } from './shelf/packpass.ts';
import { install as listPanes } from './ui/listpane.ts';
import { install as fileCard } from './media/filecard.ts';
import { install as bookPeek } from './shelf/bookpeek.ts';
import { install as bookmarks } from './marks/bookmarks.ts';
import { install as markRange } from './marks/range.ts';
import { install as addTo } from './marks/addto.ts';
import { install as focusMode } from './reader/focus.ts';
import { install as keyFocus } from './ui/keyfocus.ts';
import { install as overview } from './reader/overview.ts';
import { install as newsPanel } from './panels/news.ts';
import { install as quickHide } from './panels/quickhide.ts';
import { install as pictures } from './pic/pic.ts';
import { install as coverPicker } from './shelf/cover.ts';
import { install as toolPanel } from './reader/toolbar.ts';
import { install as transport } from './reader/transport.ts';
import { install as appUpdate, reloadFresh } from './reader/update.ts';
import { install as runEngine } from './reader/engine.ts';
import { install as singleFile } from './reader/single.ts';
import { install as controlBar } from './reader/controlbar.ts';
import { install as mediaPlayer } from './media/media.ts';
import { install as docCards } from './doc/card.ts';
import { install as docReader } from './doc/open.ts';
import { install as fileBar } from './reader/filebar.ts';
import { canCopyFile } from './reader/copyfile.ts';
import { install as playerMode } from './media/deck.ts';
import { install as pbfImport } from './marks/pbf.ts';
import { install as navHistory } from './reader/navhistory.ts';
import { install as usageStats, usage } from './stats/stats.ts';
import { reportVisits } from './platform/web/visit.ts';

function copied(): Handoff | null {
  const q = new URLSearchParams(location.search),
    token = q.get('copy');
  if (token !== null) {
    q.delete('copy');
    history.replaceState(history.state, '', location.pathname + (q.size ? '?' + q : '') + location.hash);
  }
  return takeHandoff(token);
}
const platform = createWebPlatform();
const offBlocked = platform.storage.onBlocked(() => sayKey('dbBlocked', 15000));
try {
  await platform.storage.ready;
} catch (error) {
  alertBox({
    id: 'dbFailed',
    title: t('dbFailedTitle'),
    body: plainBody(t('dbFailed')),
    blocking: true,
    actions: [{ text: t('dbReload'), primary: true, run: () => void reloadFresh() }],
  });
  throw error;
} finally {
  offBlocked();
}
initStorage(platform.storage);
initLocale(platform.storage.kv, platform.host.system.languages);
const fsaDriver = createFsaDriver();
const packs = createPackProvider({
  getFile: (ref) => fsaDriver.getFile(ref),
  compare: (a, b) => fsaDriver.isSameEntry(a, b),
  *sources() {
    for (const b of books.values()) yield* b.sources;
  },
  permission: (ref, ask) => (ask ? fsaDriver.requestPermission(ref) : fsaDriver.queryPermission(ref)),
  cache: () => ctx.dataDir.cache(),
  stream: createStreamHost(),
  password: async (src, fp) => ctx.packPass.candidates(src, fp),
  changed: packChanged,
  broken: (src) => packBroken(src),
});
usePacks(packs, isPackName);
const resolver = installSources({ fsa: createFsaProvider(), pack: packs });
installIcons();
noticeHost();
const ring = holdRing();
createView({ updateProgress, toolsState, sortIfNeeded });
const installed = [
  'disk',
  'hold',
  'reloadOthers',
  'broadcastHide',
  'shelfView',
  'shelfAnchor',
  'filtering',
  'clearFilters',
  'searchHandoff',
  'refreshCard',
  'openBook',
  'openIn',
  'pageIn',
  'regain',
  'pickCover',
  'virtual',
  'shelfGo',
  'shelves',
  'readFolderTimes',
  'pic',
  'coverChanged',
  'canSetCover',
  'bookPeek',
  'marks',
  'lists',
  'range',
  'addTo',
  'pbf',
  'overview',
  'frames',
  'transport',
  'engine',
  'single',
  'route',
  'topBar',
  'bottomBar',
  'controlBar',
  'fold',
  'motion',
  'nav',
  'media',
  'doc',
  'player',
  'artwork',
  'pageHold',
  'deck',
  'fileCard',
  'dataDir',
  'autoBackup',
  'packPass',
] as const satisfies readonly (keyof Ctx)[];
type Installed = (typeof installed)[number];

export function checkInstalled(candidate: Partial<Pick<Ctx, Installed>>): void {
  const missing = installed.filter((key) => candidate[key] == null);
  if (missing.length) throw new Error('Missing ctx services: ' + missing.join(', '));
}

const assembled: Omit<Ctx, Installed> = {
  started: false,
  books,
  get current() {
    return current;
  },
  select,
  readingList,
  persist,
  persistFields,
  flush,
  openWindow: (intent) => openWindow(ctx, intent),
  view,
  main,
  shelf,
  resolver,
  host: platform.host,
  actions,
  canCopyFile: () => canCopyFile(ctx),
  expired,
  get lang() {
    return lang;
  },
  t,
  fmt,
  title,
  sayKey,
  make,
  icon,
  iconButton,
  safe,
  confirm,
  ring,
  get,
  put,
  prefs,
  getThumb,
  saveThumb,
  makeThumb,
  keys: [],
  settings: [],
  on<K extends EventName>(type: K, fn: EventHandler<K>) {
    ((listeners[type] ??= []) as Array<EventHandler<K>>).push(fn);
  },
  emit,
  orderBooks: (list) => list.sort((a, b) => natural(title(a), title(b))),
  matchFilter: () => true,
  drawShelf() {},
  redrawShelf() {
    ctx.drawShelf();
  },
};
const ctx = assembled as Ctx;
const releaseInput = holdInput();
const toolbar = createToolbar(ctx);
localize();
prefsSync(ctx, platform.host.windows);
readerShell(ctx);
pageSort(ctx);
bookStore(ctx);
const copy = copied();
const { target, cold } = await destination(ctx, copy);
const handoff = cold ? target : copy;
if (handoff) {
  const setView = (key: string, val: unknown): void => {
    try {
      platform.storage.session.set(prefix + 'view:' + key, JSON.stringify(val));
    } catch {}
  };
  if (handoff.tempId) setView('shelf', null);
  else if (handoff.shelf !== undefined) setView('shelf', handoff.shelf);
  if (handoff.tempListId) setView('playlist', null);
  else if (handoff.playlist !== undefined) setView('playlist', handoff.playlist);
  else if (copy?.deck?.book) setView('playlist', null);
  if (handoff.openShelf?.view && handoff.openShelf.view !== 'expired') setView('shelfView', handoff.openShelf.view);
  if (handoff.openShelf?.scope) setView('libScope', handoff.openShelf.scope);
}
draftRecovery(ctx);
shelves(ctx, platform.host.windows, handoff?.ids ?? null, handoff?.tempId);
session(ctx);
bookEvents(ctx);
importer(ctx);
filePick(platform.host.files);
dropImport(platform.host.files);
folderRefresh(ctx);
bookRemove(ctx);
virtualBooks(ctx);
const checkAccess = access(ctx);
actionTable(ctx);
const connectHide = quickHide(ctx);
toolbar.view.hover();
press();
dragScroll();
tooltip();
scrollbars();
readerNav(ctx, toolbar.view);
readerEdges(ctx);
keyInput(ctx);
await load();
const lost = recallLost(books);
windows(ctx, platform.host.windows);
shelfUI(ctx, copy?.search ?? null);
settingsPanel(ctx);
dataDir(ctx, (max) => createPackCache(platform.host.data, max));
autoBackup(ctx);
backup(ctx);
bookHib(ctx);
storagePanel(ctx);
packPass(ctx, packs);
fileCard(ctx);
bookPeek(ctx);
listPanes(ctx);
bookmarks(ctx);
markRange(ctx);
addTo(ctx);
focusMode(ctx);
keyFocus(ctx);
overview(ctx);
newsPanel(ctx);
pictures(ctx);
coverPicker(ctx);
toolPanel(ctx, toolbar);
transport(ctx);
runEngine(ctx);
singleFile(ctx);
const mountMedia = controlBar(ctx, toolbar.keys);
const media = mediaPlayer(ctx, handoff);
mountMedia(media);
docCards(ctx);
docReader(ctx);
fileBar(ctx, toolbar.keys);
playerMode(ctx);
installFrames(ctx);
pbfImport(ctx);
navHistory(ctx);
usageStats(ctx);
visitSwitch(ctx, reportVisits(usage.hours));
connectHide();
checkInstalled(ctx);
const testHook = globalThis as typeof globalThis & { __mvTest?: unknown; mvCtx?: Ctx };
if (testHook.__mvTest) testHook.mvCtx = ctx;

const rest = await resume(ctx, target, cold, !!copy);
if (copy?.page && ctx.current) {
  const p = copy.page,
    b = ctx.current;
  const locatePage = (): boolean => {
    const i = pageList(b).findIndex((x) => x.name === p.name);
    if (ctx.current !== b || i < 0) return true;
    if (!ctx.marks.starts()) return false;
    ctx.marks.seat(i, p.t != null ? { t: p.t } : { f: p.f ?? 0.5, x: p.x });
    return true;
  };
  if (!locatePage()) requestAnimationFrame(() => locatePage());
}
ctx.route.sync();
ctx.started = true;
ctx.fold.tell();
toolsState();
remember(ctx);
releaseInput();
if (copy?.openOverview) ctx.route.go(copy.openOverview);
void ctx.packPass.clean();
checkAccess();
void probeAll(lost.filter((b) => rest.includes(b)));
safe(async () => {
  if (get('autoCheck') && (await ctx.disk.check())) await refreshAll(false);
  else {
    if (rest.length) await probeAll(rest);
    if (lost.length) await recheck(lost);
  }
  checkAccess(true);
})();
try {
  if (platform.storage.session.get(prefix + 'reset')) {
    platform.storage.session.remove(prefix + 'reset');
    sayKey('resetDone');
  }
} catch {}
if (new URLSearchParams(location.search).get('from') === 'v1') {
  history.replaceState(null, '', location.pathname);
  const moved = banner({
    id: 'movedNotice',
    icon: 'info',
    text: 'upgraded',
    tone: 'neutral',
    float: true,
    actions: [{ key: 'close', icon: 'close', iconOnly: true, run: () => moved.el.remove() }],
  });
  moved.show();
}
appUpdate(ctx, cold);
