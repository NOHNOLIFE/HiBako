import type { Ctx } from '../types/ctx.ts';
import type { Book, Page, PageKind } from '../types/model.ts';
import type { Recap, Records, Span, Used } from '../core/recap.ts';
import { extend } from '../core/lang.ts';
import { recap, since, streak, unpack } from '../core/recap.ts';
import { fmt, lang, t } from '../core/locale.ts';
import { docKind, isAv, kindIcon, pageKind, shownName, stem } from '../core/model.ts';
import { pageNumber } from '../core/pageindex.ts';
import { storedStats } from '../core/stats.ts';
import { openSettingsPage } from '../panels/settings.ts';
import { dialogHeader, onClosed } from '../ui/dialog.ts';
import { $, icon, iconButton, make, safe, setLabel } from '../ui/dom.ts';
import { segments } from '../ui/form.ts';
import { sharedPop } from '../ui/hoverpop.ts';
import { placePop } from '../ui/placepop.ts';
import { EARS, WHOLE, createFox } from './fox.ts';
import { usage } from './stats.ts';

extend({
  recap: ['Memory box', '回忆箱', 'おもいで箱', '추억 상자'],
  rcWeek: ['Week', '本周', '今週', '이번 주'],
  rcMonth: ['Month', '本月', '今月', '이번 달'],
  rcAll: ['All', '全部', 'すべて', '전체'],
  rcHM: ['{h} h {m} min', '{h} 小时 {m} 分', '{h} 時間 {m} 分', '{h}시간 {m}분'],
  rcH: ['{h} h', '{h} 小时', '{h} 時間', '{h}시간'],
  rcM: ['{m} min', '{m} 分钟', '{m} 分', '{m}분'],
  rcN: ['{n}×', '{n} 次', '{n} 回', '{n}회'],
  rcSum: ['We spent {s} together!', '一起待了 {s}！', '{s}、いっしょでした！', '{s} 함께했어요!'],
  rcTop: ['This one the most: {s}', '最常翻的是「{s}」', 'いちばん長く見たのは「{s}」', '가장 오래 본 건 「{s}」'],
  rcAgain: ['“{s}” on repeat: {n} times', '「{s}」放了 {n} 遍', '「{s}」を {n} 回', '「{s}」 {n}번 재생'],
  rcLate: [
    'Still up at {s} one night…',
    '有一晚 {s} 还没睡…',
    'ある夜は {s} まで起きてた…',
    '어느 밤은 {s}까지 안 잤어요…',
  ],
  rcRow: ['{n} days in a row!', '已经连着来了 {n} 天！', '{n} 日連続！', '{n}일 연속이에요!'],
  rcBusy: ['{d} was the big one: {s}', '{d}最投入，{s}', '{d}は {s} も！', '{d}에는 {s}이나!'],
  rcNone: [
    'Still empty. Go open something!',
    '箱子还空着，去看点什么吧',
    'まだからっぽ。何か開いてみて！',
    '아직 비어 있어요. 뭔가 열어 보세요!',
  ],
  rcQuiet: ['Nothing from these days', '这段时间没有来过', 'この間は来ていません', '이 기간에는 기록이 없어요'],
  rcOwn: ['{n} in the box', '箱子里有 {n} 个', '箱の中に {n} 個', '상자 안에 {n}개'],
  rcSince: ['Since {s}', '自 {s} 起', '{s} から', '{s}부터'],
  rcClear: ['Clear stats', '清空统计', '統計を消去', '통계 지우기'],
  rcClearAsk: [
    'Clear all usage stats? This cannot be undone. Books, bookmarks and reading progress are kept.',
    '清空全部使用统计？清空后无法找回。书、书签和阅读进度不受影响。',
    '使用統計をすべて消去しますか？ 元に戻せません。本・しおり・読書位置はそのままです。',
    '사용 통계를 모두 지울까요? 되돌릴 수 없습니다. 책, 책갈피, 읽기 위치는 유지됩니다.',
  ],
});

interface Item extends Used {
  book: Book;
  page?: Page;
}
const KINDS: Record<PageKind, string> = { image: 'kindImage', video: 'kindVideo', audio: 'kindAudio', doc: 'kindDoc' },
  FAN = 7,
  TALL = 112,
  STACK = 5,
  THIN = 14;

const spent = (ms: number): string => {
  const m = Math.max(1, Math.round(ms / 60_000)),
    h = m < 600 ? Math.floor(m / 60) : Math.round(m / 60);
  return fmt(!h ? 'rcM' : m < 600 && m % 60 ? 'rcHM' : 'rcH', { h: h.toLocaleString(lang), m: m % 60 });
};
const date = (at: number, how: Intl.DateTimeFormatOptions): string => new Date(at).toLocaleDateString(lang, how);
const hour = (at: number): string => new Date(at).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' });

function create(ctx: Ctx) {
  const dialog = make('dialog', 'recap'),
    header = dialogHeader({ id: 'recapTitle', onClose: () => dialog.close() }),
    body = make('div', 'rc-body scroll-grid'),
    pop = make('div', 'rc-pop');
  let data: Records = { log: [], sums: [] },
    span: Span = 'week';
  const pics = new Map<Element, Item>(),
    spans = segments<Span>({
      options: [
        { value: 'week', label: () => t('rcWeek') },
        { value: 'month', label: () => t('rcMonth') },
        { value: 'all', label: () => t('rcAll') },
      ],
      get: () => span,
      set(v) {
        span = v;
        render();
      },
    });
  dialog.id = 'recap';
  dialog.setAttribute('aria-labelledby', 'recapTitle');
  header.close.before(spans.el);
  dialog.append(header.head, body, pop);
  document.body.append(dialog);

  function item(u: Used): Item | null {
    const book = ctx.books.get(u.b);
    if (!book || u.f == null) return book ? { ...u, book } : null;
    const page = book.pages[pageNumber(book, u.f)];
    return page ? { ...u, book, page } : null;
  }
  const items = (list: readonly Used[]): Item[] => list.map(item).filter((x) => x != null);
  const nameOf = (x: Item): string => (x.page ? stem(shownName(x.page)) : ctx.title(x.book));
  const tipOf = (x: Item): string => nameOf(x) + '\n' + spent(x.d) + (x.n > 1 ? ' · ' + fmt('rcN', { n: x.n }) : '');
  function fill(host: HTMLElement, ...nodes: HTMLElement[]): void {
    for (const box of pics.keys())
      if (host.contains(box)) {
        ctx.pic.drop(box);
        pics.delete(box);
      }
    host.replaceChildren(...nodes);
    if (host.isConnected)
      for (const [box, x] of pics) if (host.contains(box)) ctx.pic.show(box as HTMLElement, x.book, x.page);
  }
  function clear(): void {
    parts.hide();
    fill(body);
    fill(pop);
  }
  function play(x: Item): void {
    const { book, page } = x;
    if (!page || ctx.expired(book)) return ctx.openBook(book);
    if (ctx.packPass.gate(book, () => play(x))) return;
    ctx.shelves.ensure(book);
    if (ctx.shelf.open) ctx.shelf.close();
    if (docKind(page)) return ctx.doc.open(book, pageNumber(book, page.name));
    if (ctx.doc.on) ctx.doc.exit();
    ctx.deck.play({ book, page });
  }
  function button(cls: string, x: Item): HTMLButtonElement {
    const b = make('button', cls),
      box = make('span', 'rc-pic');
    b.dataset.b = x.b;
    b.append(box);
    pics.set(box, x);
    b.onclick = safe(() => go(x));
    return b;
  }
  function go(x: Item): void {
    $<HTMLDialogElement>('settings').close();
    if (dialog.open) dialog.close();
    if (['marks', 'thumbs'].includes(ctx.route.current())) ctx.route.back();
    play(x);
  }
  function mark(b?: string): void {
    for (const el of body.querySelectorAll<HTMLElement>('[data-b]')) el.classList.toggle('on', el.dataset.b === b);
  }
  body.onpointerover = (e) => mark((e.target as Element).closest<HTMLElement>('[data-b]')?.dataset.b);
  body.onpointerleave = () => mark();

  const some = (r: Recap): boolean => r.total >= 60_000 && r.books.length > 0;

  function hero(r: Recap): HTMLElement {
    const el = make('section', 'rc-hero'),
      fan = make('div', 'rc-fan'),
      top = some(r) ? items(r.books).slice(0, FAN) : [],
      full = top.length > 0,
      fox = createFox(full ? EARS : {}),
      poke = make('button', 'rc-fox'),
      say = make('p', 'rc-say');
    function deal(list: readonly Item[], kind = ''): void {
      const n = list.length || 5;
      fan.dataset.kind = kind;
      fill(
        fan,
        ...Array.from({ length: n }, (_, i) => {
          const card = list[i] ? button('rc-card', list[i]) : make('span', 'rc-card rc-ghost'),
            at = (i % 2 ? 1 : -1) * Math.ceil(i / 2) - (n % 2 ? 0 : 0.5);
          card.style.cssText = `--i:${at};--a:${Math.abs(at)};--n:${i}`;
          if (list[i]) setLabel(card, tipOf(list[i]));
          return card;
        }),
      );
    }
    const lines: Array<[text: string, b?: string]> = [];
    if (some(r)) {
      lines.push([fmt('rcSum', { s: spent(r.total) })]);
      if (top[0]) lines.push([fmt('rcTop', { s: nameOf(top[0]) }), top[0].b]);
      const again = items(
          r.files
            .filter((f) => f.n > 2)
            .sort((x, y) => y.n - x.n)
            .slice(0, 5),
        ).find((x) => x.page && isAv(pageKind(x.page))),
        days = streak(data, Date.now()),
        busy = r.slots.reduce((x, y) => (y.d > x.d ? y : x));
      if (again) lines.push([fmt('rcAgain', { s: nameOf(again), n: again.n })]);
      if (days > 2) lines.push([fmt('rcRow', { n: days })]);
      if (r.late) lines.push([fmt('rcLate', { s: hour(new Date().setHours(0, r.late)) })]);
      if (r.slots.filter((s) => s.d).length > 1) lines.push([fmt('rcBusy', { d: dayName(busy.at), s: spent(busy.d) })]);
    } else lines.push([t(spans.el.hidden ? 'rcNone' : 'rcQuiet')]);
    let line = 0;
    poke.setAttribute('aria-label', 'HiBako');
    poke.append(fox.el);
    poke.onclick = () => {
      line = (line + 1) % lines.length;
      say.textContent = lines[line][0];
      mark(lines[line][1]);
      void fox.greet();
    };
    say.setAttribute('aria-live', 'polite');
    say.textContent = lines[0][0];
    el.append(fan, poke, say);
    deal(top);
    const kinds = rings(r, (k, list) => {
      deal(k ? list : top, k);
      say.textContent = k ? t(KINDS[k]) + ' ' + spent(r.kinds[k]) : lines[line][0];
    });
    if (kinds) el.append(kinds);
    void (full ? fox.greet() : fox.to({ ...WHOLE, paw: 0, dot: 0, rise: 0.8 }).then(() => fox.blink()));
    return el;
  }
  function rings(r: Recap, pick: (k: PageKind | undefined, list: Item[]) => void): HTMLElement | null {
    const row = make('div', 'rc-rings'),
      sum = Object.values(r.kinds).reduce((a, b) => a + b, 0) || 1,
      own: Record<PageKind, number> = { image: 0, video: 0, audio: 0, doc: 0 },
      sorted: Record<PageKind, Item[]> = {
        image: items(r.books).filter(
          ({ book: { pages } }) => pages.filter((p) => pageKind(p) === 'image').length * 2 > pages.length,
        ),
        video: [],
        audio: [],
        doc: [],
      };
    for (const b of ctx.books.values()) if (!b.virtual) for (const p of b.pages) own[pageKind(p)]++;
    for (const x of items(r.files)) {
      const kind = pageKind(x.page!);
      if (kind !== 'image' && !(kind === 'audio' && sorted.audio.some((y) => y.b === x.b))) sorted[kind].push(x);
    }
    const kinds = (Object.keys(KINDS) as PageKind[]).filter((k) => sorted[k].length && r.kinds[k] >= 30_000);
    row.append(
      ...kinds.map((k) => {
        const b = make('button', 'rc-ring');
        b.dataset.kind = k;
        b.style.setProperty('--v', String(r.kinds[k] / sum));
        b.append(icon(kindIcon(k)));
        b.setAttribute('aria-pressed', 'false');
        setLabel(b, [t(KINDS[k]), spent(r.kinds[k]), fmt('rcOwn', { n: own[k].toLocaleString(lang) })].join('\n'));
        b.onclick = () => {
          const on = b.getAttribute('aria-pressed') !== 'true';
          for (const x of row.children) x.setAttribute('aria-pressed', String(on && x === b));
          pick(on ? k : undefined, sorted[k].slice(0, FAN));
        };
        return b;
      }),
    );
    return kinds.length > 1 ? row : null;
  }

  const dayName = (at: number): string =>
    date(at, span === 'all' ? { year: 'numeric', month: 'short' } : { month: 'short', day: 'numeric' });
  const shown = new WeakMap<HTMLElement, { list: Item[]; title: string }>(),
    parts = sharedPop(pop, {
      fill(b) {
        const { list, title } = shown.get(b)!;
        pop.dataset.heading = title;
        fill(
          pop,
          ...list.map((x) => {
            const card = button('rc-hit', x);
            card.append(make('span', 'name-line', nameOf(x)), make('small', '', spent(x.d)));
            return card;
          }),
        );
      },
      after: (b) => placePop(b.closest<HTMLElement>('.rc-col, .rc-month')!, pop),
    });
  function part(cls: string, list: Item[], title: string): HTMLElement {
    const b = make(list.length ? 'button' : 'span', cls);
    if (!list.length) {
      setLabel(b, title);
      return b;
    }
    if (list.length === 1) b.dataset.b = list[0].b;
    b.setAttribute('aria-label', [title, ...list.map(tipOf)].join('\n'));
    shown.set(b, { list: list.slice(0, 3), title });
    parts.attach(b, list.length === 1);
    b.onclick = safe((e: MouseEvent) => {
      if (list.length === 1) go(list[0]);
      else if (!e.detail) pop.querySelector('button')?.focus();
    });
    b.onfocus = () => b.matches(':focus-visible') && parts.show(b);
    b.onblur = () => queueMicrotask(parts.check);
    return b;
  }
  function days(r: Recap): HTMLElement {
    const chart = make('section', 'rc-chart rc-' + span),
      most = Math.max(...r.slots.map((s) => s.d), 1),
      now = Date.now();
    chart.style.cssText = `--tall:${TALL}px;--thin:${THIN}px`;
    for (const s of r.slots) {
      const known = items(s.books),
        sum = known.reduce((d, x) => d + x.d, 0),
        title = dayName(s.at) + (s.d ? ' · ' + spent(s.d) : '');
      let el: HTMLElement;
      if (span === 'month') el = part('rc-day', known, title);
      else {
        const fit = Math.max(1, Math.min(STACK, Math.floor(((s.d / most) * TALL) / (THIN + 2)))),
          main = known.length > fit ? known.slice(0, fit - 1) : known,
          rest = known.slice(main.length),
          col = make('div', 'rc-col');
        for (const list of [...main.map((x) => [x]), rest]) {
          if (!list.length && (sum || !s.d)) continue;
          const seg = part('rc-seg', list, title);
          seg.style.flexGrow = String(list.reduce((d, x) => d + x.d, 0) / (sum || 1) || 1);
          col.append(seg);
        }
        el = make('div', 'rc-slot');
        el.append(col, make('small', '', date(s.at, span === 'all' ? { month: 'narrow' } : { weekday: 'narrow' })));
      }
      el.style.setProperty('--v', String(s.d / most));
      if (span === 'month' && !chart.childElementCount)
        el.style.gridColumnStart = String(((new Date(s.at).getDay() + 6) % 7) + 1);
      el.classList.toggle('none', !s.d);
      el.classList.toggle('later', s.at > now);
      el.classList.toggle('now', span !== 'all' && s.at <= now && now - s.at < 86_400_000);
      chart.append(el);
    }
    return chart;
  }

  function foot(): HTMLElement {
    const el = make('footer', 'rc-foot'),
      from = since(data),
      label = t('rcClear') + (from ? '\n' + fmt('rcSince', { s: date(from, { dateStyle: 'long' }) }) : '');
    el.append(
      iconButton(
        'trash',
        label,
        async () => {
          if (!(await ctx.confirm(t('rcClearAsk'), { ok: t('rcClear'), danger: true }))) return;
          await usage.clear();
          await load();
        },
        'danger',
      ),
    );
    return el;
  }

  function render(): void {
    clear();
    header.sync(t('recap'));
    const r = recap(data, span, Date.now());
    spans.el.hidden = !some(r) && !some(recap(data, 'all', Date.now()));
    spans.sync();
    fill(body, hero(r), ...(some(r) ? [days(r), foot()] : []));
  }
  async function load(): Promise<void> {
    await usage.flush();
    data = unpack(await storedStats());
    render();
  }
  onClosed(dialog, clear);
  return {
    async open(): Promise<void> {
      if (dialog.open) return;
      clear();
      header.sync(t('recap'));
      openSettingsPage(dialog);
      await load();
      body.scrollTop = 0;
    },
  };
}
let page: ReturnType<typeof create> | undefined;
export const open = (ctx: Ctx): Promise<void> => (page ??= create(ctx)).open();
