import type { Ctx } from '../types/ctx.ts';
import type { DataDirState } from '../types/platform.ts';
import type { KeyRow } from '../ui/keyrow.ts';
import type { ShelfState } from './state.ts';
import { extend } from '../core/lang.ts';
import { CACHE_DEFAULT, GB } from '../core/packlru.ts';
import * as form from '../ui/form.ts';

extend({
  shelfRestore: ['Restore', '恢复备份', '復元', '백업 복원'],
  shelfCache: ['Unpack cache', '解压缓存', '展開キャッシュ', '압축 해제 캐시'],
  shelfBackupOff: [
    'Automatic backup is off',
    '自动备份已关闭',
    '自動バックアップはオフです',
    '자동 백업이 꺼져 있습니다',
  ],
});

const usable = (s: DataDirState): boolean => s === 'granted' || s === 'opfs';
const bytes = (n: number): string =>
  n >= GB ? (n / GB).toFixed(1).replace(/\.0$/, '') + ' GB' : Math.round(n / 1024 ** 2) + ' MB';

export function shelfDrawer(ctx: Ctx, S: ShelfState, keys: KeyRow, display: () => void): void {
  const { t, get, put } = ctx;
  const add = (id: string, row: form.Row): void => {
    row.el.dataset.id = id;
    keys.add({ id, el: row.el, tier: 2, sync: row.sync });
  };
  const go = (id: string, icon: string, label: string, act: string): void => {
    const row = form.act({ icon, label: () => t(label), click: () => {} });
    row.el.dataset.act = act;
    add(id, row);
  };

  let info: { state: DataDirState; used: number | null } | null = null;
  const whyStore = (): string | null =>
    !info || usable(info.state) ? null : t(info.state === 'prompt' ? 'autoBakLocked' : 'autoBakNo');
  const backupOn = (): boolean => get('autoBackup') !== false;
  async function refresh(): Promise<void> {
    const state = await ctx.host.data.state().catch((): DataDirState => 'none'),
      cache = usable(state) ? await ctx.dataDir.cache().catch(() => null) : null,
      used = cache ? await cache.usage().catch(() => null) : null;
    info = { state, used };
    S.syncDrawer();
  }
  keys.drawer.addEventListener('toggle', (e) => {
    if ((e as ToggleEvent).newState === 'open') void refresh();
  });

  go('importFolder', 'folder-plus', 'shelfFolder', 'folder');
  go('importFiles', 'image-plus', 'dropLoose', 'files');
  go('importRefresh', 'refresh', 'refresh', 'refresh');

  for (const [id, key, icon] of [
    ['titlesRow', 'shelfTitles', 'titles'],
    ['progressRow', 'shelfProgress', 'progress'],
  ] as const) {
    add(
      id,
      form.toggle({
        icon,
        label: () => t(key),
        get: () => get(key) !== false,
        set: (on) => {
          put(key, on);
          display();
        },
      }),
    );
  }

  add(
    'cacheRow',
    form.meter({
      icon: 'unarchive',
      label: () => t('shelfCache'),
      get: () => {
        if (!info) return null;
        const max = Number(get('packCacheMax')) || CACHE_DEFAULT;
        if (info.used == null) return { ratio: 0, text: '—' };
        return {
          ratio: info.used / (max * GB),
          text: bytes(info.used).replace(' GB', '') + ' / ' + max + ' GB',
        };
      },
      why: whyStore,
    }),
  );
  add(
    'backupNow',
    form.act({
      icon: 'download',
      label: () => t('autoBakNow'),
      click: () => void ctx.autoBackup.run(),
      why: () => (!backupOn() ? t('shelfBackupOff') : !ctx.host.windows.locks ? t('autoBakNoLock') : whyStore()),
    }),
  );
  add(
    'restoreRow',
    form.act({
      icon: 'history',
      label: () => t('shelfRestore'),
      click: () => void ctx.autoBackup.restore(),
      why: whyStore,
    }),
  );
  S.syncDrawer();
  ctx.on('lang', () => S.syncDrawer());
}
