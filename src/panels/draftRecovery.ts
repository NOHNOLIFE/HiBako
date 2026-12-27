import type { Ctx } from '../types/ctx.ts';
import type { AppEvents } from '../types/events.ts';
import { extend } from '../core/lang.ts';
import { banner } from '../ui/banner.ts';

extend({
  shelfDraftConflict: [
    'Temporary shelf conflict. Draft kept separately.',
    '临时书架引用冲突，草稿已单独保留。',
    '一時本棚の参照が競合しました。下書きは別に保持しています。',
    '임시 책장의 참조가 충돌했습니다. 초안을 따로 보관했습니다.',
  ],
  listDraftConflict: [
    'Temporary playlist conflict. Draft kept separately.',
    '临时播放列表引用冲突，草稿已单独保留。',
    '一時プレイリストの参照が競合しました。下書きは別に保持しています。',
    '임시 재생목록의 참조가 충돌했습니다. 초안을 따로 보관했습니다.',
  ],
  reviewDraft: ['Review', '核对草稿', '下書きを確認', '초안 확인'],
  saveDraftCopy: [
    'Change history is incomplete. Save {matched} matches by current book ID and page name as a new temporary history entry? {omitted} unmatched items will be discarded. Cancel to keep the draft.',
    '变更记录不完整。按当前书 ID 和页名匹配到 {matched} 项，另存到临时历史吗？未匹配的 {omitted} 项将丢弃。取消可保留原草稿。',
    '変更履歴が不足しています。現在の本 ID とページ名が一致する {matched} 件を一時履歴に別途保存しますか？不一致の {omitted} 件は破棄されます。キャンセルすると下書きが残ります。',
    '변경 기록이 불완전합니다. 현재 책 ID와 페이지 이름이 일치하는 {matched}개를 임시 기록에 따로 저장할까요? 일치하지 않는 {omitted}개는 버립니다. 취소하면 초안이 유지됩니다.',
  ],
  discardDraft: [
    'No matching items. Discard this draft? Cancel to keep it.',
    '没有匹配的条目。丢弃这份草稿吗？取消可保留。',
    '一致する項目がありません。下書きを破棄しますか？キャンセルすると残ります。',
    '일치하는 항목이 없습니다. 초안을 버릴까요? 취소하면 유지됩니다.',
  ],
});

export function install(ctx: Ctx) {
  const queue: AppEvents['tempConflict'][] = [];
  function show() {
    const [kind, recover] = queue[0];
    let busy = false;
    function next() {
      bar.el.remove();
      queue.shift();
      if (queue.length) show();
    }
    const bar = banner({
      id: 'draftConflict',
      icon: 'history',
      float: true,
      text: kind === 'tempShelves' ? 'shelfDraftConflict' : 'listDraftConflict',
      actions: [
        {
          key: 'reviewDraft',
          primary: true,
          async run() {
            if (busy) return;
            busy = true;
            bar.hide();
            try {
              if (
                await recover((matched, omitted) =>
                  ctx.confirm(matched ? ctx.fmt('saveDraftCopy', { matched, omitted }) : ctx.t('discardDraft'), {
                    danger: !!omitted || !matched,
                  }),
                )
              )
                next();
            } catch {
              ctx.sayKey('storage');
            } finally {
              busy = false;
              if (bar.el.isConnected) bar.show();
            }
          },
        },
        {
          key: 'close',
          icon: 'close',
          iconOnly: true,
          run: () => {
            if (!busy) next();
          },
        },
      ],
    });
    bar.show();
  }
  ctx.on('tempConflict', (...entry) => {
    if (queue.push(entry) === 1) show();
  });
}
