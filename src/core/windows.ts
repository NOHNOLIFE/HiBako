import type { OperationLease } from '../types/storage.ts';
import type { Ctx } from '../types/ctx.ts';
import type { WindowHost } from '../types/platform.ts';
import { extend } from './lang.ts';
import { dropView, get } from './prefs.ts';
import { emit } from './events.ts';
import { storage } from './store.ts';
extend({
  removedElsewhere: [
    'This book was removed in another window',
    '这本书已在另一个窗口中被删除',
    'この本は別のウィンドウで削除されました',
    '이 책은 다른 창에서 삭제되었습니다',
  ],
  reloadedReset: [
    'Settings were restored to defaults in another window; reloaded',
    '另一个窗口重置了设置，已重新载入',
    '別のウィンドウで既定の設定に戻したため、再読み込みしました',
    '다른 창에서 기본 설정으로 복원하여 다시 불러왔습니다',
  ],
  reloadedImport: [
    'Data was imported in another window; reloaded',
    '另一个窗口导入了数据，已重新载入',
    '別のウィンドウでデータを読み込んだため、再読み込みしました',
    '다른 창에서 데이터를 가져와 다시 불러왔습니다',
  ],
  reloadedRepoint: [
    'Books were switched to their new packages in another window; reloaded',
    '另一个窗口启用了新文件包，已重新载入',
    '別のウィンドウで新しいファイルパッケージに切り替えたため、再読み込みしました',
    '다른 창에서 새 파일 패키지로 전환하여 다시 불러왔습니다',
  ],
  reloadedClear: [
    'All data was cleared in another window; reloaded',
    '另一个窗口清除了全部数据，已重新载入',
    '別のウィンドウですべてのデータを消去したため、再読み込みしました',
    '다른 창에서 모든 데이터를 지워 다시 불러왔습니다',
  ],
  dbUpgraded: [
    'HiBako was updated in another window. Reload this window to keep saving your progress.',
    '另一个窗口已将 HiBako 更新到新版本。请重新载入本窗口，才能继续保存阅读进度。',
    '別のウィンドウで HiBako が新しいバージョンに更新されました。進行状況を保存し続けるには、このウィンドウを再読み込みしてください。',
    '다른 창에서 HiBako가 새 버전으로 업데이트되었습니다. 진행 상황을 계속 저장하려면 이 창을 다시 불러오세요.',
  ],
  dbFailedTitle: [
    "HiBako can't open its library",
    'HiBako 打不开书库数据',
    'HiBako のライブラリを開けません',
    'HiBako 서재를 열 수 없습니다',
  ],
  dbFailed: [
    'The browser could not open its storage. The disk may be full, or this may be a private window. Your files are not affected. Free up some space or close other windows, then reload.',
    '浏览器没能打开本机存储，可能是磁盘已满，或正在使用无痕窗口。你的文件不受影响。请腾出空间或关闭其他窗口后重新载入。',
    'ブラウザーのストレージを開けませんでした。ディスクの空き容量不足か、シークレットウィンドウの可能性があります。ファイルには影響ありません。空き容量を増やすか他のウィンドウを閉じてから、再読み込みしてください。',
    '브라우저 저장소를 열지 못했습니다. 디스크가 가득 찼거나 시크릿 창일 수 있습니다. 파일에는 영향이 없습니다. 공간을 확보하거나 다른 창을 닫은 뒤 다시 불러오세요.',
  ],
  dbReload: ['Reload', '重新载入', '再読み込み', '다시 불러오기'],
  dbBlocked: [
    'Close other HiBako windows to finish updating',
    '请关闭其他 HiBako 窗口以完成更新',
    '更新を完了するには他の HiBako ウィンドウを閉じてください',
    '업데이트를 마치려면 다른 HiBako 창을 닫으세요',
  ],
});
const CHANNEL = 'hibako',
  LOCK = 'hibako-disk',
  RELOADED = 'mv-reloaded',
  BATCH = 50;
const why: Record<string, string> = {
  reset: 'reloadedReset',
  merge: 'reloadedImport',
  replace: 'reloadedImport',
  clear: 'reloadedClear',
  repoint: 'reloadedRepoint',
};
interface Message {
  type?: unknown;
  books?: string[];
  thumbs?: string[];
  seed?: number;
}
type WindowsCtx = Pick<Ctx, 'sayKey' | 'started' | 'hold' | 'reloadOthers' | 'broadcastHide' | 'disk'>;
export function install(ctx: WindowsCtx, host: WindowHost) {
  const store = storage(),
    channel = host.channel(CHANNEL);
  const post = (message: Message) => channel?.post(message);
  try {
    const done = store.session.get(RELOADED);
    if (done) {
      store.session.remove(RELOADED);
      setTimeout(() => ctx.sayKey(why[done] ?? 'reloadedImport', 6000), 300);
    }
  } catch {}

  let batch: { books: Set<string>; thumbs: Set<string>; timer?: ReturnType<typeof setTimeout> } | null = null;
  store.onWrite((storeName, method, key) => {
    if (method === 'clear') return;
    batch ??= { books: new Set(), thumbs: new Set() };
    if (storeName === 'books') {
      if (typeof key === 'string') batch.books.add(key);
    } else if (typeof key === 'string') batch.thumbs.add(key);
    else if (typeof key?.prefix === 'string') batch.thumbs.add(key.prefix);
    if (batch.timer) return;
    batch.timer = setTimeout(() => {
      const b = batch!;
      batch = null;
      post({ type: 'write', books: [...b.books], thumbs: [...b.thumbs] });
    }, BATCH);
  });
  const waitingBooks = new Set<string>(),
    waitingThumbs = new Set<string>();
  store.onResume(() => {
    received({ books: [...waitingBooks], thumbs: [...waitingThumbs] });
    waitingBooks.clear();
    waitingThumbs.clear();
  });
  function received({ books = [], thumbs = [] }: Message) {
    if (store.isFrozen()) {
      for (const id of books) waitingBooks.add(id);
      for (const key of thumbs) waitingThumbs.add(key);
      return;
    }
    if (thumbs.length) {
      emit('remoteWrite', thumbs);
      emit('thumbs', thumbs);
    }
    if (books.length) emit('remoteBooks', books);
  }

  let lease: OperationLease | undefined;
  function reload(reason?: string) {
    if (reason === 'reset') dropView();
    try {
      store.session.set(RELOADED, reason || 'merge');
    } catch {}
    host.reload();
  }
  store.onReload(reload);
  ctx.hold = async () => {
    lease = await store.hold(undefined, false);
  };
  ctx.reloadOthers = (reason) => {
    const held = lease;
    lease = undefined;
    if (held) void held.release(reason).catch(() => ctx.sayKey('storage'));
  };
  ctx.broadcastHide = (seed) => post({ type: 'quickHide', seed });

  const locks = host.locks,
    disk = { owner: !locks, checked: false };
  let release: (() => void) | null = null,
    pending: AbortController | null = null,
    waiters: Array<() => void> = [];
  const wake = () => {
    const list = waiters;
    waiters = [];
    for (const fn of list) fn();
  };
  function gained() {
    disk.owner = true;
    wake();
    if (ctx.started && !host.isHidden() && !disk.checked && get('autoCheck'))
      emit('checkAll', () => disk.owner && !host.isHidden() && !disk.checked);
  }
  function wait() {
    if (!locks || disk.owner || pending) return;
    const ctrl = new AbortController();
    pending = ctrl;
    locks
      .request(LOCK, { signal: ctrl.signal })
      .then((rel) => {
        pending = null;
        release = rel;
        gained();
      })
      .catch(() => {
        if (pending === ctrl) pending = null;
      });
  }
  function claim() {
    return new Promise<void>((done) => {
      if (!locks || disk.owner || pending || host.isHidden()) {
        done();
        return;
      }
      locks
        .tryRequest(LOCK)
        .then((rel) => {
          done();
          if (!rel) {
            wait();
            return;
          }
          release = rel;
          gained();
        })
        .catch(() => done());
    });
  }
  function handoff() {
    if (!disk.owner || !locks) return;
    disk.owner = false;
    const r = release;
    release = null;
    r?.();
    wake();
  }
  async function yieldIfWanted() {
    const n = (await locks?.waiting(LOCK).catch(() => 0)) ?? 0;
    if (host.isHidden() && disk.owner && n > 0) handoff();
  }
  host.onVisibility((hidden) => {
    if (hidden) {
      if (pending) {
        pending.abort();
        pending = null;
      }
      if (disk.owner) yieldIfWanted();
    } else if (!disk.owner) {
      claim().then(() => {
        if (!disk.owner) post({ type: 'want' });
      });
    } else gained();
    wake();
  });
  const ready = claim();
  ctx.disk = {
    get owner() {
      return disk.owner && !host.isHidden();
    },
    turn: () =>
      new Promise<void>((r) => {
        const go = () => {
          if (disk.owner && !host.isHidden()) r();
          else waiters.push(go);
        };
        go();
      }),
    check: async () => {
      await ready;
      return disk.owner && !host.isHidden() && !disk.checked;
    },
    done() {
      disk.checked = true;
      post({ type: 'checked' });
    },
  };

  channel?.onMessage((data) => {
    const m = data as Message | null;
    if (!m || typeof m !== 'object') return;
    switch (m.type) {
      case 'write':
        received(m);
        break;
      case 'hello':
        if (disk.checked) post({ type: 'checked' });
        break;
      case 'checked':
        disk.checked = true;
        break;
      case 'want':
        if (disk.owner && host.isHidden()) handoff();
        break;
      case 'quickHide':
        emit('quickHide', typeof m.seed === 'number' ? m.seed : 0);
        break;
    }
  });
  post({ type: 'hello' });

  store.onVersionChange(() => emit('dbUpgraded'));
  store.onBlocked(() => ctx.sayKey('dbBlocked', 15000));
}
