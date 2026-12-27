import { extend } from '../core/lang.ts';
import { CACHE_DEFAULT, CACHE_SIZES, GB } from '../core/packlru.ts';
import { banner } from '../ui/banner.ts';
import type { BannerHandle } from '../ui/banner.ts';
import { dropdown } from '../ui/dropdown.ts';
import { sayKey, setLabel, make } from '../ui/dom.ts';
import { t, fmt } from '../core/locale.ts';
import { visibleRead } from './visibleRead.ts';
import { storageUsage } from './backup.ts';
import { settingAction } from './settingAction.ts';
import { moreTip } from '../ui/form.ts';
import type { Ctx } from '../types/ctx.ts';
import type { PackCache } from '../types/pack.ts';
import type { DataDirState } from '../types/platform.ts';

extend({
  dataDirTitle: ['Storage location', '存储位置', '保存場所', '저장 위치'],
  dataDirHint: [
    'Holds the automatic backups and the unpacking cache.\n\nBy default this is browser storage: it is on the system drive and is cleared together with the browser data.\n\nAnother folder keeps backups safer and saves space on the system drive.\n\nA cloud-synced folder suits backups, but the unpacking cache is synced too.',
    '存放自动备份和解压缓存。\n\n默认用浏览器存储：位于系统盘，清除浏览器数据时会一起清掉。\n\n换到其他文件夹：备份更安全，也省系统盘空间。\n\n云盘同步的文件夹适合放备份，但解压缓存也会被同步。',
    '自動バックアップと展開キャッシュを置きます。\n\n既定はブラウザーのストレージ：システムドライブにあり、ブラウザーのデータを消去すると一緒に消えます。\n\n別のフォルダーに変えると、バックアップがより安全になり、システムドライブの空きも増えます。\n\nクラウド同期のフォルダーはバックアップ向きですが、展開キャッシュも同期されます。',
    '자동 백업과 압축 해제 캐시를 둡니다.\n\n기본은 브라우저 저장소: 시스템 드라이브에 있으며 브라우저 데이터를 지우면 함께 지워집니다.\n\n다른 폴더로 바꾸면 백업이 더 안전하고 시스템 드라이브 공간도 아낄 수 있습니다.\n\n클라우드 동기화 폴더는 백업에 알맞지만 압축 해제 캐시도 동기화됩니다.',
  ],
  dataDirHintFixed: [
    'Holds the automatic backups and the unpacking cache, in browser storage.\n\nIt is cleared together with the browser data or when the app is uninstalled, so export a backup now and then.',
    '存放自动备份和解压缓存，在浏览器存储里。\n\n清除浏览器数据或卸载应用时会一起清掉，请不时导出一份备份。',
    '自動バックアップと展開キャッシュをブラウザーのストレージに置きます。\n\nブラウザーのデータの消去やアプリのアンインストールで一緒に消えるので、ときどきバックアップを書き出してください。',
    '자동 백업과 압축 해제 캐시를 브라우저 저장소에 둡니다.\n\n브라우저 데이터를 지우거나 앱을 제거하면 함께 지워지니 가끔 백업을 내보내 두세요.',
  ],
  autoBakWhere: [
    'In the chosen folder:\nBackups: HiBako/backups/auto\nPictures: HiBako/backups/images',
    '在所选文件夹里：\n备份：HiBako/backups/auto\n图片：HiBako/backups/images',
    '選んだフォルダーの中：\nバックアップ：HiBako/backups/auto\n画像：HiBako/backups/images',
    '선택한 폴더 안:\n백업: HiBako/backups/auto\n이미지: HiBako/backups/images',
  ],
  dataDirNone: [
    'Not available in this browser',
    '这个浏览器不支持',
    'このブラウザーでは使えません',
    '이 브라우저에서는 쓸 수 없음',
  ],
  dataDirOpfs: [
    'Browser storage (default)',
    '浏览器存储（默认）',
    'ブラウザーのストレージ（既定）',
    '브라우저 저장소(기본)',
  ],
  dataDirLocked: [
    '{name} · access needs restoring',
    '{name} · 需要恢复授权',
    '{name} · アクセスの復元が必要',
    '{name} · 접근 권한 복원 필요',
  ],
  dataDirChoose: ['Choose', '选择', '選択', '선택'],
  dataDirChange: ['Change', '更换', '変更', '변경'],
  dataDirRestore: ['Restore access', '恢复授权', 'アクセスを復元', '접근 복원'],
  dataDirReset: [
    'Back to browser storage',
    '改回浏览器存储',
    'ブラウザーのストレージに戻す',
    '브라우저 저장소로 되돌리기',
  ],
  dataDirResetAsk: [
    'Stop using this folder and go back to browser storage? Its unpacking cache is deleted; backups and other files stay where they are.',
    '不再使用这个文件夹，改回浏览器存储？其中的解压缓存会删除，备份等其他文件留在原处。',
    'このフォルダーの使用をやめてブラウザーのストレージに戻しますか？ 展開キャッシュは削除し、バックアップなどのファイルは元の場所に残します。',
    '이 폴더를 더 이상 쓰지 않고 브라우저 저장소로 되돌릴까요? 압축 해제 캐시는 지우고, 백업 등 다른 파일은 원래 위치에 남깁니다.',
  ],
  dataDirResetBtn: ['Use default', '改回默认', '既定に戻す', '기본값으로'],
  dataDirPrompt: [
    'Restore access to the storage folder (automatic backups, unpacking cache).',
    '点一下恢复存储文件夹（自动备份、解压缓存）的访问权限。',
    '保存先フォルダー（自動バックアップ・展開キャッシュ）へのアクセスを復元してください。',
    '저장 폴더(자동 백업, 압축 해제 캐시)에 대한 접근 권한을 복원하세요.',
  ],
  dataDirMoved: [
    'Storage location changed. The old unpacking cache was deleted; backups and other files stay in the old location.',
    '已更换存储位置：旧位置的解压缓存已删除，备份等其他文件留在原处，可自行处理。',
    '保存場所を変更しました。古い展開キャッシュは削除しました。バックアップなどのファイルは元の場所に残っています。',
    '저장 위치를 바꿨습니다. 이전 압축 해제 캐시는 지웠고, 백업 등 다른 파일은 원래 위치에 남아 있습니다.',
  ],
  dataDirNewer: [
    'This folder was set up by a newer version of the app. Update the app first.',
    '这个文件夹来自更新的版本，请先更新应用。',
    'このフォルダーは新しいバージョンで作られています。先にアプリを更新してください。',
    '이 폴더는 더 새로운 버전에서 만들어졌습니다. 먼저 앱을 업데이트하세요.',
  ],
  dataDirFailed: [
    'This folder cannot be used.',
    '无法使用这个文件夹。',
    'このフォルダーは使用できません。',
    '이 폴더는 사용할 수 없습니다.',
  ],
  packCacheMax: ['Cache limit', '缓存上限', 'キャッシュの上限', '캐시 한도'],
  packCacheMore: [
    'Compressed or encrypted videos in archives are unpacked while playing. The unpacked parts are kept here, so replaying or seeking back does not unpack again.\n\nOver the limit, the parts not used for the longest time are deleted first.\n\nLarge videos stored compressed play slowly: better unpack them before adding.',
    '压缩包里压缩过或加密的视频边解压边播放，解出的部分存在这里，再看或往回拖不用重新解压。\n\n超出上限时，先删最久没用的部分。\n\n压缩存储的大视频播放会很卡，最好先解压再添加。',
    '圧縮ファイル内の圧縮・暗号化された動画は再生しながら展開します。展開した部分をここに保存するので、見直しや巻き戻しで展開し直しません。\n\n上限を超えると、最も長く使っていない部分から削除します。\n\n圧縮して格納された大きな動画は再生が重くなるので、できれば展開してから追加してください。',
    '압축 파일 안의 압축·암호화된 동영상은 재생하면서 풉니다. 풀린 부분을 여기에 저장하므로 다시 보거나 뒤로 이동할 때 다시 풀지 않습니다.\n\n한도를 넘으면 가장 오래 쓰지 않은 부분부터 지웁니다.\n\n압축 저장된 큰 동영상은 재생이 느리니 되도록 압축을 푼 뒤 추가하세요.',
  ],
  packCache: ['Unpacking cache', '解压缓存', '展開キャッシュ', '압축 해제 캐시'],
  packCacheUsage: ['In use: {size}', '当前占用 {size}', '使用量 {size}', '사용량 {size}'],
  packCacheClear: ['Clear', '清空', '消去', '지우기'],
  packCacheCleared: [
    'Unpacking cache cleared',
    '已清空解压缓存',
    '展開キャッシュを消去しました',
    '압축 해제 캐시를 지웠습니다',
  ],
});

const usable = (s: DataDirState) => s === 'granted' || s === 'opfs';
const bytes = (n: number) =>
  n >= GB ? (n / GB).toFixed(1).replace(/\.0$/, '') + ' GB' : Math.round(n / 1024 ** 2) + ' MB';
const named = (e: unknown) => (e as { name?: string } | null)?.name;

export function install(ctx: Ctx, createCache: (maxBytes: () => number) => PackCache): void {
  const host = ctx.host.data;
  ctx.prefs.sync('packCacheMax', null, CACHE_DEFAULT);
  const cache = createCache(() => GB * (Number(ctx.get('packCacheMax')) || CACHE_DEFAULT));

  async function choose(): Promise<boolean> {
    const label = host.label(),
      had = cache.usage().catch(() => 0);
    try {
      if (!(await host.choose())) return false;
    } catch (e) {
      sayKey(named(e) === 'DataDirNewerError' ? 'dataDirNewer' : 'dataDirFailed', 6000);
      return false;
    }
    if (host.label() !== label && (label !== null || (await had) > 0)) sayKey('dataDirMoved', 8000);
    await ctx.autoBackup.offer();
    return true;
  }
  ctx.dataDir = {
    async cache() {
      return usable(await host.state()) ? cache : null;
    },
  };

  let bar: BannerHandle | null = null;
  const hide = () => bar?.hide();
  const check = () =>
    void host
      .state()
      .then((s) => {
        if (s !== 'prompt') return hide();
        bar ??= banner({
          id: 'dataDir',
          icon: 'folder',
          text: 'dataDirPrompt',
          float: true,
          actions: [{ key: 'dataDirRestore', primary: true, run: () => void host.restore().finally(check) }],
        });
        bar.show();
      })
      .catch(() => {});
  check();

  host.onChange(check);
  const subscribe = (refresh: () => void) => host.onChange(refresh);
  function folderRow(_: Ctx, row: HTMLElement) {
    const text = make('div', 'set-text'),
      name = make('span', 'set-label'),
      more = moreTip(),
      where = make('small', 'dd-where');
    text.append(name, more, where);
    const restore = settingAction('dd-restore', 'dataDirRestore', 'unlock', () => host.restore()),
      reset = settingAction('dd-reset', 'dataDirResetBtn', 'history', async () => {
        if (await ctx.confirm(t('dataDirResetAsk'), { ok: t('dataDirResetBtn') })) await host.reset();
      }),
      pick = settingAction('dd-choose', 'dataDirChoose', 'folder', choose);
    row.append(text, restore.el, reset.el, pick.el);
    return visibleRead(
      () => host.state(),
      (s, failed) => {
        const label = host.label(),
          can = host.canChoose();
        name.textContent = t('dataDirTitle');
        setLabel(
          more,
          t(can ? 'dataDirHint' : 'dataDirHintFixed') + (s === 'granted' ? '\n\n' + t('autoBakWhere') : ''),
        );
        restore.sync();
        reset.sync();
        reset.el.dataset.tip = t('dataDirReset');
        pick.sync();
        where.textContent = failed
          ? t('dataDirFailed')
          : !s
            ? '…'
            : s === 'none'
              ? t('dataDirNone')
              : s === 'opfs'
                ? t('dataDirOpfs')
                : s === 'prompt'
                  ? fmt('dataDirLocked', { name: label ?? '' })
                  : label;
        restore.el.hidden = s !== 'prompt';
        reset.el.hidden = !s || label === null;
        pick.el.hidden = !can;
        if (s && s !== 'none') pick.el.lastElementChild!.textContent = t('dataDirChange');
      },
      subscribe,
    );
  }
  function cacheRow(_: Ctx, row: HTMLElement) {
    const text = make('div', 'set-text'),
      name = make('span', 'set-label'),
      more = moreTip(),
      used = make('small', 'dd-usage');
    text.append(name, more, used);
    const clear = settingAction('dd-clear', 'packCacheClear', 'trash', async () => {
        await cache.clear();
        sayKey('packCacheCleared');
        usage.refresh();
      }),
      max = dropdown({ cls: 'set-select', pick: (v) => ctx.put('packCacheMax', Number(v)) });
    row.append(text, clear.el, max.el);
    const usage = visibleRead(
      () => cache.usage(),
      (n) => {
        name.textContent = t('packCache');
        setLabel(more, t('packCacheMore'));
        used.textContent = fmt('packCacheUsage', { size: n == null ? '…' : bytes(n) });
        clear.sync();
        max.label(t('packCacheMax'));
        max.sync(
          CACHE_SIZES.map((n) => ({ value: String(n), label: n + ' GB' })),
          String(Number(ctx.get('packCacheMax')) || CACHE_DEFAULT),
        );
      },
      (refresh) => {
        const off = subscribe(refresh);
        return () => {
          max.hide();
          off();
        };
      },
    );
    return usage;
  }
  ctx.settings.push(
    { id: 'dataDir', group: 'stoLoc', panel: 'storage', type: 'custom', render: folderRow },
    { id: 'bakStorage', group: 'stoLoc', panel: 'storage', type: 'custom', render: storageUsage },
    { id: 'packCache', group: 'stoLoc', panel: 'storage', type: 'custom', render: cacheRow },
  );
}
