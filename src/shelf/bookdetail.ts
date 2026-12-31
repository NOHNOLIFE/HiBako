import type { Ctx } from '../types/ctx.ts';
import type { Book } from '../types/model.ts';
import type { ShelfState } from './state.ts';
import { extend } from '../core/lang.ts';
import { bookStats } from '../core/bookstats.ts';
import { isLoose } from '../core/sources.ts';
import { readablePage } from '../core/live.ts';
import { isLost, lostSources } from '../core/status.ts';
import { isVirtual } from '../core/virtual.ts';
import { shownSources } from '../core/bookhib.ts';
import { percent } from '../core/readstate.ts';
import { readText } from './criteria.ts';
import { readingNow } from '../reader/session.ts';
import { sourceKey } from './sources.ts';
import { contentFacts, rateFact, tagChips } from './bookfacts.ts';
import { PLACE } from './kinds.ts';
import { detailDialog, detailLine, onClosed } from '../ui/dialog.ts';
import { bookName, virtMark } from '../ui/virtmark.ts';
import { copy, setLabel } from '../ui/dom.ts';

extend({
  bookDetail: ['Book details', '书的详情', '本の詳細', '책 정보'],
  bdOpen: ['Open', '打开阅读', '開く', '열기'],
  bdState: ['Status', '状态', '状態', '상태'],
  bdProgress: ['Progress', '进度', '進捗', '진행'],
  bdContent: ['Content', '内容', '内容', '내용'],
  bdRating: ['Rating', '评分', '評価', '평점'],
  bdTags: ['Tags', '标签', 'タグ', '태그'],
  bdSources: ['Sources', '来源', 'ソース', '소스'],
  bdLoose: ['{n} loose files', '{n} 个零散文件', '個別ファイル {n} 個', '낱개 파일 {n}개'],
  bdLooseGone: ['{n} unavailable', '{n} 个不可用', '{n} 個は利用不可', '{n}개 사용 불가'],
  bdNone: ['None', '无', 'なし', '없음'],
  bdCurrent: ['Reading now', '当前在读', '閲覧中', '읽는 중'],
  bdArchived: ['Archived', '已归档', 'アーカイブ済み', '보관됨'],
});

export function install(ctx: Ctx, S: ShelfState): void {
  const { books, t, fmt, make, icon, iconButton, safe, title } = ctx;
  const cover = make('div', 'dt-art bd-cover'),
    face = make('span'),
    { dialog, title: head, list, sync } = detailDialog('bdTitle', 'book-detail', cover),
    rename = iconButton('pencil', '', () => on(S.editName)()),
    foot = make('footer'),
    go = make('button', 'primary');
  let curId: string | null = null;
  const live = (): Book | undefined => (curId ? books.get(curId) : undefined);
  const on = (fn: (b: Book) => unknown) => (): unknown => {
    const b = live();
    return b && fn(b);
  };
  const box = (cls: string, nodes: readonly (Node | string)[]): HTMLElement => {
    const el = make('div', nodes.length ? cls : 'bd-none', nodes.length ? null : t('bdNone'));
    el.append(...nodes);
    return el;
  };
  head.after(rename);
  dialog.append(foot);
  onClosed(dialog, () => {
    curId = null;
  });

  function flags(b: Book, ex: boolean): HTMLElement[] {
    const out: HTMLElement[] = [],
      lost = ex ? 0 : lostSources(b),
      add = (text: string, cls = ''): void => void out.push(make('span', 'flag ' + cls, text));
    if (b === ctx.current) add(t('bdCurrent'), 'is-cur');
    if (isVirtual(b)) {
      add(fmt('bpVirtual', { n: bookStats(b).originBooks }), 'is-virt');
      out.at(-1)!.prepend(virtMark());
    }
    if (ex) add(t('viewExpired'), 'is-danger');
    else if (lost) add(fmt('lostN', { n: lost }), 'is-warn');
    if (ctx.packPass.locked(b)) add(t('packPassLocked'));
    if (b.archived) add(t('bdArchived'));
    return out;
  }
  function progress(b: Book): HTMLElement {
    const now = readingNow(b),
      bar = make('span', 'bd-bar'),
      fill = make('span', 'bd-fill');
    fill.style.width = percent(now.ratio) + '%';
    bar.append(fill);
    return box('bd-prog', [bar, readText(t, now)]);
  }
  function copyKey(tip: string, text: () => string | undefined, nodes: readonly Node[]): HTMLButtonElement {
    const el = make('button', 'bd-copy');
    el.dataset.tip = tip;
    el.append(...nodes);
    el.onclick = safe(() => {
      const s = text();
      return s === undefined ? undefined : copy(s);
    });
    return el;
  }
  function sources(b: Book): HTMLElement[] {
    if (isVirtual(b)) return [];
    if (!isLoose(b)) return shownSources(b).map(sourceKey);
    const lost = b.pages.filter((p) => !readablePage(p)).length,
      line = make('span', 'bd-loose', fmt('bdLoose', { n: b.pages.length }));
    line.prepend(icon('files'));
    if (lost) line.append(make('span', 'flag is-warn', fmt('bdLooseGone', { n: lost })));
    return [line];
  }

  function render(): void {
    const b = live();
    if (!b) return dialog.close();
    const ex = isLost(b),
      virtual = isVirtual(b),
      name = make('span'),
      state = flags(b, ex),
      from = sources(b);

    bookName(name, title(b), virtual, { icon: false });
    sync('');
    head.append(
      copyKey(
        t('titleCopy'),
        () => {
          const x = live();
          return x && title(x);
        },
        [name],
      ),
    );
    setLabel(rename, t('rename'));

    cover.style.setProperty('--ar', String(1 / ctx.pic.ratio(b)));
    cover.replaceChildren(face);
    if (!ctx.expired(b)) cover.append(iconButton('cover', t('coverSet'), on(ctx.pickCover), 'bd-cover-key'));
    ctx.pic.show(face, b);

    list.replaceChildren(
      ...(state.length ? detailLine(t('bdState'), box('dt-chips', state)) : []),
      ...detailLine(t('bdContent'), box('bd-facts', contentFacts(b))),
      ...detailLine(t('bdRating'), box('', [rateFact(b) ?? []].flat())),
      ...detailLine(
        t('bdTags'),
        box('dt-chips', tagChips(b)),
        ex
          ? []
          : [
              iconButton(
                'pencil',
                t('editTags'),
                on((x) => S.editTags([x])),
              ),
            ],
      ),
      ...(ex ? [] : detailLine(t('bdProgress'), progress(b))),
      ...(from.length
        ? detailLine(
            t('bdSources'),
            box('bd-keys', from),
            isLoose(b) ? [] : [iconButton('pencil', t('srcEdit'), on(S.editSources))],
          )
        : []),
    );
    go.replaceChildren(icon(ex ? 'link' : 'book-open'), make('span', '', t(ex ? 'restore' : 'bdOpen')));
    go.onclick = safe(
      on((x) => {
        dialog.close();
        return ex ? S.restoreOne(x) : S.openBook(x);
      }),
    );
    const places = (['player', 'text'] as const).filter((p) => !ex && ctx.pageIn(b, p));
    foot.replaceChildren(
      ...places.map((p) => {
        const el = make('button');
        el.append(icon(PLACE[p].icon), make('span', '', t(PLACE[p].name)));
        setLabel(el, t(PLACE[p].label));
        el.onclick = safe(
          on((x) => {
            dialog.close();
            ctx.openIn(x, p);
          }),
        );
        return el;
      }),
      go,
    );
  }

  S.showDetail = (b: Book) => {
    curId = b.id;
    render();
    if (!dialog.open) dialog.showModal();
  };
  S.onEscape(() => {
    if (!dialog.open) return false;
    dialog.close();
    return true;
  });
  for (const ev of ['books', 'marks', 'lang', 'synced'] as const)
    ctx.on(ev, () => {
      if (dialog.open) render();
    });
}
