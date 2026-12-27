import { extend } from '../core/lang.ts';
import { createPanel } from './settings.ts';
import type { Ctx } from '../types/ctx.ts';

extend({
  storageTitle: ['Storage & backup', '存储与备份', '保存とバックアップ', '저장 및 백업'],
  storageHint: [
    'Storage location, automatic backups, import and export, and the unpacking cache.',
    '存储位置、自动备份、导入导出和解压缓存。',
    '保存場所、自動バックアップ、読み込みと書き出し、展開キャッシュ。',
    '저장 위치, 자동 백업, 가져오기와 내보내기, 압축 해제 캐시.',
  ],
  storageOpen: ['Open', '打开', '開く', '열기'],
  stoLoc: ['Location & usage', '位置与占用', '場所と使用量', '위치와 사용량'],
  stoAuto: ['Backup & restore', '备份与恢复', 'バックアップと復元', '백업과 복원'],
  stoClear: ['Danger zone', '危险操作', '危険な操作', '위험한 작업'],
});

export function install(ctx: Ctx): void {
  const panel = createPanel(ctx, {
    id: 'storage',
    title: 'storageTitle',
    panel: 'storage',
    groups: [
      ['stoLoc', 'stoLoc'],
      ['stoAuto', 'stoAuto'],
      ['stoClear', 'stoClear'],
    ],
  });
  ctx.actions.storage = panel.open;
  ctx.settings.push({
    id: 'storage',
    group: 'data',
    type: 'navigate',
    label: 'storageTitle',
    more: 'storageHint',
    action: 'storageOpen',
    icon: 'folder',
    run: panel.open,
  });
}
