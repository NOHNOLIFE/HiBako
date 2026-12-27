import type { Ctx } from '../types/ctx.ts';
import type { Book, Page, ReadingAnchor } from '../types/model.ts';
import type { PlayMode } from '../types/prefs.ts';
import type { FoldResult } from './types.ts';
import { extend } from '../core/lang.ts';
import { pageKind, at, docKind } from '../core/model.ts';
import { stepWhere } from '../core/reading.ts';
import { foldOn, keeps, folded, goneDocs, runsOf, unfolded } from '../core/fold.ts';
import { toggle } from '../panels/toggle.ts';
import { say, sayTop } from '../ui/dom.ts';

interface FoldCache extends FoldResult {
  pages: Page[];
  n: number;
  version: number;
  mode: PlayMode;
  count: number;
}
interface FoldPlan {
  anchor?: ReadingAnchor | null;
  land?: number;
  image?: boolean;
}

extend({
  hidCount: ['{n} hidden', '已隐藏 {n} 项', '{n} 件を非表示中', '{n}개 숨김'],
  hidShowAll: ['Show all', '显示全部', 'すべて表示', '모두 표시'],
  hidFile: ['File is hidden', '文件已被隐藏', 'ファイルは非表示です', '숨겨진 파일입니다'],
  hidShow: ['Show', '显示', '表示', '표시'],
  hidTip: ['Switch to Mixed mode', '切换到混合模式', 'ミックスモードに切り替え', '혼합 모드로 전환'],
  hidOff: [
    'This file type is turned off in Settings',
    '已在设置中关闭显示',
    '設定で非表示になっています',
    '설정에서 표시를 껐습니다',
  ],
  hidOthers: [
    'Nothing to show in the other books',
    '其他书没有可显示的内容',
    '他の本に表示できる内容がありません',
    '다른 책에 표시할 내용이 없습니다',
  ],
  hidAll: [
    'Everything in this book is hidden',
    '本书内容均已隐藏',
    'この本の内容はすべて非表示です',
    '이 책의 내용이 모두 숨겨져 있습니다',
  ],
  docShowPdf: ['Show PDF', '显示 PDF', 'PDF を表示', 'PDF 표시'],
  docShowText: ['Show text', '显示文本', 'テキストを表示', '텍스트 표시'],
  docShowHint: [
    'For books that also have other content; document-only books always show them',
    '用于与其他内容混排的书；纯文档书总是显示',
    '他の内容と混在する本が対象。文書だけの本では常に表示します',
    '다른 내용과 섞인 책에 적용. 문서만 있는 책은 항상 표시',
  ],
});

export function install(ctx: Ctx): void {
  const { view, t, fmt } = ctx;
  let version = 0;
  const cache = new WeakMap<Book, FoldCache>();
  function result(book: Book | null | undefined): FoldCache | null {
    const mode = ctx.transport.mode,
      pdf = ctx.get('docPdf') !== false,
      text = ctx.get('docText') !== false;
    if (!book || (!foldOn(mode) && pdf && text)) return null;
    let c = cache.get(book);
    if (!c || c.pages !== book.pages || c.n !== book.pages.length || c.version !== version || c.mode !== mode) {
      const gone = pdf && text ? null : goneDocs(book.pages.map(docKind), { pdf, text }),
        hide = folded({ kinds: book.pages.map(pageKind), mode, gone }),
        runs = runsOf(hide);
      c = {
        pages: book.pages,
        n: book.pages.length,
        version,
        mode,
        hide,
        gone,
        runs,
        sig: runs.join(';'),
        count: hide.reduce((n, h, i) => n + (h && !gone?.[i] ? 1 : 0), 0),
      };
      cache.set(book, c);
    }
    return c.runs.length ? c : null;
  }
  function fits(book: Book | null | undefined): boolean {
    if (!book?.pages.length) return false;
    const mode = ctx.transport.mode;
    return !foldOn(mode) || book.pages.some((p) => keeps(mode, pageKind(p)));
  }
  const next = (d: number, book: Book | null = ctx.current): Book | null =>
    stepWhere(ctx.readingList(), book, d, fits, (l) => ctx.shelves.order(l));
  view.hooks.fold = result;
  function anchorNow(): ReadingAnchor | null {
    const a = view.anchor();
    if (a || !view.folded || !ctx.current) return a;
    const f = ctx.media.focus();
    if (f?.book === ctx.current && f.page && !view.folded.hide[f.i]) return { name: f.page.name, f: 0.5 };
    const s = view.panes[0].starts;
    if (s.length !== ctx.current.pages.length + 1) return null;
    const { i, f: y } = at(s, view.top + view.main.clientHeight / 2);
    return { name: ctx.current.pages[i].name, f: y };
  }
  function plan(): FoldPlan {
    const book = ctx.current;
    if (!book) return {};
    const old = view.folded,
      s = view.panes[0].starts,
      n = book.pages.length,
      focus = ctx.media.focus();
    let anchor: ReadingAnchor | null, i: number;
    if (!view.single && focus?.book === book && focus.i >= 0 && !old?.hide[focus.i] && s.length === n + 1) {
      i = focus.i;
      const h = s[i + 1] - s[i];
      const at = view.anchor();
      anchor =
        at?.name === book.pages[i].name
          ? at
          : { name: book.pages[i].name, f: h ? (view.top + view.main.clientHeight / 2 - s[i]) / h : 0.5 };
    } else {
      const now = (anchor = anchorNow());
      i = now ? book.pages.findIndex((p) => p.name === now.name) : -1;
    }
    const next = result(book);
    if (i < 0 || !next?.hide[i]) return { anchor };
    const j = unfolded(next.runs, n, i);
    if (next.hide[j]) return { anchor };
    return { anchor: { name: book.pages[j].name, f: 0.5 }, land: j, image: pageKind(book.pages[j]) === 'image' };
  }
  let queued = false;
  function refresh(): void {
    version++;
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      const p = plan(),
        j = p.land;
      view.refold(
        p.anchor,
        j == null
          ? null
          : () => {
              ctx.motion.to(
                !view.single && p.image ? view.panes[0].starts[j] : { i: j, f: p.image ? undefined : 0.5 },
                {
                  focus: j,
                  instant: true,
                  owner: 'fold',
                },
              );
            },
      );
      ctx.emit('fold');
    });
  }

  const exit = (): void => ctx.transport.setMode('mixed');
  const offer = (text: string, label: string, run: () => void, tell = say): void =>
    tell(text, 6000, { label: t(label), tip: t('hidTip'), run });
  const count = (): number => result(ctx.current)?.count ?? 0;
  function tell(): void {
    const n = count();
    if (n && ctx.started && ctx.route.current() === 'reader' && fits(ctx.current))
      offer(fmt('hidCount', { n }), 'hidShowAll', exit, sayTop);
    else sayTop('');
  }
  ctx.route.on(tell);
  ctx.on('transport', (field) => {
    if (field !== 'mode') return;
    if (ctx.transport.running) ctx.transport.stop();
    refresh();
    queueMicrotask(tell);
  });
  ctx.on('select', (_book, auto) => {
    if (auto) sayTop('');
    else tell();
  });
  const note = ctx.make('div', 'fold-note surf'),
    noteText = ctx.make('p', 'fold-note-text'),
    noteExit = ctx.make('button', 'fold-note-exit');
  noteExit.onclick = exit;
  note.id = 'foldNote';
  note.hidden = true;
  note.setAttribute('role', 'status');
  note.append(noteText, noteExit);
  document.body.append(note);
  function noted(): void {
    const on = !!ctx.current?.pages.length && !fits(ctx.current);
    if (on) {
      noteText.textContent = t('hidAll');
      noteExit.textContent = t('hidShowAll');
      noteExit.dataset.tip = t('hidTip');
    }
    note.hidden = !on;
  }
  for (const type of ['fold', 'select', 'books', 'lang'] as const) ctx.on(type, () => queueMicrotask(noted));
  ctx.on('transport', (field) => {
    if (field === 'single') queueMicrotask(noted);
  });
  ctx.fold = {
    get on() {
      return foldOn(ctx.transport.mode);
    },
    hides(book) {
      const c = result(book);
      return c && ((i) => !!c.hide[i]);
    },
    hidden: (i, book = ctx.current) => !!result(book)?.hide[i],
    gone: (i, book = ctx.current) => !!result(book)?.gone?.[i],
    count,
    tell,
    fits,
    next,
    guard(book, i, run) {
      const c = result(book);
      if (!c?.hide[i]) return run();
      if (c.gone?.[i]) return say(t('hidOff'));
      offer(t('hidFile'), 'hidShow', () => {
        exit();
        queueMicrotask(run);
      });
    },
    none: () => offer(t('hidOthers'), 'hidShowAll', exit),
  };
  toggle(ctx, { id: 'docPdf', group: 'reading', label: 'docShowPdf', more: 'docShowHint', apply: refresh });
  toggle(ctx, { id: 'docText', group: 'reading', label: 'docShowText', apply: refresh });
}
