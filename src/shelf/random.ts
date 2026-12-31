import type { Ctx } from '../types/ctx.ts';
import type { Book } from '../types/model.ts';
import type { ShelfState } from './state.ts';
import { extend } from '../core/lang.ts';
import { sample } from '../core/shelfdata.ts';
import { iconButton, make, say, setLabel } from '../ui/dom.ts';
import { act, select } from '../ui/form.ts';
import { morePop } from '../ui/hoverpop.ts';
import type { KeyRow } from '../ui/keyrow.ts';

extend({
  rndBooks: ['Random books', '随机加书', 'ランダムに追加', '무작위 추가'],
  rndNote: [
    'Drawn from the library with the current filters, into the temporary shelf.',
    '按当前筛选从书库抽取，放进临时书架。',
    '現在の絞り込みでライブラリから選び、一時的な本棚に入れます。',
    '현재 필터로 서고에서 뽑아 임시 책장에 넣습니다.',
  ],
  rndCount: ['How many', '本数', '冊数', '권수'],
  rndAppend: ['Add', '追加', '追加', '추가'],
  rndReplace: ['Replace', '替换', '入れ替え', '바꾸기'],
  rndLess: [
    'Only {n} more books match, all added',
    '符合条件的只剩 {n} 本，已全部加入',
    '条件に合う本は残り {n} 冊だったため、すべて追加しました',
    '조건에 맞는 책이 {n}권뿐이라 모두 추가했습니다',
  ],
  rndNone: [
    'No more matching books in the library',
    '书库里没有更多符合条件的书',
    'ライブラリに条件に合う本はもうありません',
    '서고에 조건에 맞는 책이 더 없습니다',
  ],
});
const COUNTS = [5, 10, 20, 40] as const;

export function install(ctx: Ctx, S: ShelfState, keys: KeyRow): void {
  const { t, fmt, shelves } = ctx;
  ctx.prefs.add('randomCount', 10);
  function pool(skip: ReadonlySet<string>): Book[] {
    return [...ctx.books.values()].filter(
      (b) => !b.archived && !skip.has(b.id) && !ctx.expired(b) && ctx.matchFilter(b),
    );
  }
  async function add(replace: boolean): Promise<void> {
    const want = ctx.get('randomCount'),
      picked = sample(pool(new Set(shelves.temp())), want);
    if (replace && picked.length < want)
      picked.push(...sample(pool(new Set(picked.map((b) => b.id))), want - picked.length));
    if (!picked.length) return say(t('rndNone'));
    shelves.use(null);
    if (replace && shelves.ids().length && (await shelves.clear()) !== 'saved') return;
    S.clearPicks();
    shelves.back(picked);
    ctx.shelfGo('shelf');
    S.setActive(picked[0].id, { scroll: 'nearest' });
    if (picked.length < want) say(fmt('rndLess', { n: picked.length }));
  }
  const pop = make('div', 'rnd-pop'),
    count = select({
      label: () => t('rndCount'),
      more: () => t('rndNote'),
      options: () => COUNTS.map((n) => ({ value: String(n), label: String(n) })),
      get: () => String(ctx.get('randomCount')),
      set: (v) => ctx.put('randomCount', Number(v)),
    }),
    append = act({ icon: 'plus', label: () => t('rndAppend'), keep: true, click: () => void ctx.safe(add)(false) }),
    replace = act({ icon: 'refresh', label: () => t('rndReplace'), keep: true, click: () => void ctx.safe(add)(true) });
  pop.append(count.el, append.el, replace.el);
  const sync = (): void => {
    for (const row of [count, append, replace]) row.sync();
  };
  pop.addEventListener('beforetoggle', sync);
  ctx.on('shelves', sync);
  const el = iconButton('dice', t('rndBooks'), () => {});
  ctx.on('lang', () => setLabel(el, t('rndBooks')));
  morePop(el, pop, () => t('rndBooks'));
  sync();
  keys.add({ id: 'random', el, pop });
}
