import type { Ctx } from '../types/ctx.ts';
import type { Book } from '../types/model.ts';
import { edgeRefresh, edgeSwipe, scrollEnds } from '../ui/gesture.ts';
import { main, make, setLabel } from '../ui/dom.ts';
import { moreTip } from '../ui/form.ts';
import { setQuick } from '../ui/reel.ts';
import type { ReelSource } from '../ui/reel.ts';
import { chip, readRing, slot, tileRoot } from '../ui/tilekit.ts';
import { EDGES } from '../ui/edgepins.ts';
import { extend } from '../core/lang.ts';
import { shortCount } from '../core/readstate.ts';
import { getLook } from '../ui/viewmode.ts';
import { rowView } from '../core/viewmode.ts';
import { current, readingList, readingNow, select } from './session.ts';
import { t, title } from '../core/locale.ts';

extend({
  setEdge: ['Mouse edge gestures', '鼠标边缘手势', 'マウスの端ジェスチャー', '마우스 가장자리 제스처'],
  setEdgeHint: [
    'Choose which sides use it. For the mouse only; touch gestures always work.\n\nOn: click that edge to open its bar, and drag along it to switch.\n\nOff: the bar opens when the mouse reaches the edge.\n\nDrag away from the edge before letting go to cancel.',
    '选择在哪几边使用。只管鼠标，触屏手势始终可用。\n\n开启：点按该侧弹出栏，沿边拖动切换。\n\n关闭：鼠标移到边缘就弹出。\n\n松手前拖离这条边即取消。',
    '使う端を選びます。マウスだけの設定です。タッチのジェスチャーは常に使えます。\n\nオン：その端をクリックするとバーが開き、端に沿ってドラッグすると切り替わります。\n\nオフ：マウスを端に寄せるとバーが開きます。\n\n離す前に端から遠ざけると取り消せます。',
    '사용할 쪽을 고릅니다. 마우스에만 적용됩니다. 터치 제스처는 항상 쓸 수 있습니다.\n\n켜기: 그쪽 가장자리를 클릭하면 바가 열리고, 가장자리를 따라 끌면 전환됩니다.\n\n끄기: 마우스를 가장자리로 옮기면 바가 열립니다.\n\n손을 떼기 전에 가장자리에서 멀어지면 취소됩니다.',
  ],
  gqLabel: ['Quick edge gestures', '快速边缘手势', 'クイック端ジェスチャー', '빠른 가장자리 제스처'],
  gqHint: [
    'Dragging along an edge shows a wheel of books, bookmarks, files or pages to choose from. For both mouse and touch.\n\nOn: no confirmation. The wheel turns one step at a time, and letting go jumps to the middle one.\n\nOff: the wheel stays after you let go. Keep turning it, then tap one of the middle five to go there; tap an empty area to cancel.',
    '沿边拖动时会出现转轮，用来选书、书签、文件或页面。鼠标与触屏都适用。\n\n开启：跳过二次确认。转轮一格一格地转，松手就跳到正中那一项。\n\n关闭：松手后转轮留着，可反复拨动，点中间五项之一才跳转，点空白处取消。',
    '端に沿ってドラッグすると、本・しおり・ファイル・ページを選ぶホイールが出ます。マウスとタッチの両方に適用されます。\n\nオン：確認を省きます。ホイールは1つずつ回り、離すと中央の項目へ移動します。\n\nオフ：指を離してもホイールが残り、何度でも回せます。中央の5つのどれかをタップすると移動し、空いた所をタップすると取り消します。',
    '가장자리를 따라 끌면 책, 책갈피, 파일, 페이지를 고르는 휠이 나타납니다. 마우스와 터치 모두에 적용됩니다.\n\n켜기: 확인을 건너뜁니다. 휠이 한 칸씩 돌고, 손을 떼면 가운데 항목으로 이동합니다.\n\n끄기: 손을 떼도 휠이 남아 계속 돌릴 수 있습니다. 가운데 다섯 항목 중 하나를 누르면 이동하고, 빈 곳을 누르면 취소됩니다.',
  ],
  sideTop: ['Top', '上', '上', '위'],
  sideBottom: ['Bottom', '下', '下', '아래'],
  sideLeft: ['Left', '左', '左', '왼쪽'],
  sideRight: ['Right', '右', '右', '오른쪽'],
});

const GESTURE = { top: 'gestureTop', bottom: 'gestureBottom', left: 'gestureLeft', right: 'gestureRight' } as const,
  SIDE = { top: 'sideTop', bottom: 'sideBottom', left: 'sideLeft', right: 'sideRight' } as const;

export function install(ctx: Ctx): void {
  for (const id of Object.values(GESTURE)) ctx.prefs.sync(id, null, false);
  ctx.prefs.sync('gestureQuick', null, false);
  setQuick(() => ctx.get('gestureQuick'));
  ctx.settings.push({
    id: 'edgeGesture',
    group: 'general',
    type: 'custom',
    render(_, row) {
      const name = make('span', 'set-label'),
        more = moreTip(),
        text = make('div', 'set-text'),
        group = make('div', 'f-segs f-multi'),
        sides = EDGES.map((edge) => {
          const b = make('button', 'f-seg-btn');
          b.onclick = () => {
            ctx.put(GESTURE[edge], !ctx.get(GESTURE[edge]));
            sync();
          };
          return { b, edge };
        });
      group.setAttribute('role', 'group');
      group.append(...sides.map((x) => x.b));
      text.append(name, more);
      row.append(text, group);
      function sync(): void {
        name.textContent = t('setEdge');
        setLabel(more, t('setEdgeHint'));
        group.setAttribute('aria-label', t('setEdge'));
        for (const { b, edge } of sides) {
          b.textContent = t(SIDE[edge]);
          b.setAttribute('aria-pressed', String(!!ctx.get(GESTURE[edge])));
        }
      }
      return { sync };
    },
  });
  ctx.settings.push({
    id: 'gestureQuick',
    group: 'general',
    type: 'toggle',
    label: 'gqLabel',
    more: 'gqHint',
    get: () => ctx.get('gestureQuick'),
    set: (on) => ctx.put('gestureQuick', !!on),
  });
  function books(): ReelSource | null {
    const page = ctx.route.current(),
      place = page === 'player' || page === 'text' ? page : null,
      now = (): Book | null | undefined =>
        !place
          ? current
          : place === 'player'
            ? ctx.media.queue.track()?.book
            : ctx.books.get(ctx.doc.current?.book ?? ''),
      fits = (b: Book): boolean => (place ? !!ctx.pageIn(b, place) : !ctx.fold.on || ctx.fold.fits(b)),
      book = now(),
      list = readingList(),
      choices = (!book || list.includes(book) ? list : ctx.shelves.order([...list, book])).filter(
        (b) => b === book || fits(b),
      ),
      here = book ? choices.indexOf(book) : -1,
      { view } = getLook(ctx, 'lookLibrary'),
      pic = (el: HTMLElement): HTMLElement => slot(el, 'bk');
    return {
      start: Math.max(0, here),
      here,
      count: choices.length,
      view: rowView(view) ? 'fit' : view,
      build: () => tileRoot(make('div'), { kind: 'book', profile: 'lite' }),
      load: (el, i) => ctx.pic.show(pic(el), choices[i]),
      drop: (el) => ctx.pic.drop(pic(el)),
      ratio: (i) => ctx.pic.ratio(choices[i]),
      caption: (i) => title(choices[i]),
      note(i) {
        const b = choices[i];
        if (ctx.expired(b)) return [];
        const pages = chip(null, shortCount(b.pages.length)),
          { state, ratio } = readingNow(b);
        if (ctx.get('shelfProgress')) pages.prepend(readRing(state, ratio));
        return [pages];
      },
      go(i) {
        const b = choices[i];
        if (now() !== book || b === book || ctx.books.get(b.id) !== b || !readingList().includes(b) || !fits(b)) return;
        if (place) ctx.openIn(b, place);
        else select(b);
      },
    };
  }
  edgeSwipe({
    side: 'bottom',
    enabled: () => {
      const page = ctx.route.current();
      return (
        (page === 'reader' ? !!current : page === 'player' || page === 'text') &&
        !document.querySelector('dialog:modal')
      );
    },
    labels: ['prev', 'next'],
    reel: books,
  });
  scrollEnds({
    scroller: main as HTMLElement,
    far: (side) => {
      const { view } = ctx;
      return !current || view.single ? Infinity : side === 'top' ? view.top : view.max - view.top;
    },
  });
  ctx.on('layout', edgeRefresh);
}
