import type { Ctx } from '../types/ctx.ts';
import type { Book, DirRef, Source, FolderBook } from '../types/model.ts';
import type { ShelfState } from './state.ts';
import { isLoose, down } from '../core/sources.ts';
import { requestAccess } from '../core/handles.ts';
import { assign } from '../core/match.ts';
import { t, fmt } from '../core/locale.ts';
import { emit } from '../core/events.ts';
import { books } from '../core/books.ts';
import { accessTarget, expired, looseLost } from '../core/status.ts';
import { $ as byId, safe, say, sayKey } from '../ui/dom.ts';
import type { MatchPair } from '../core/recoveryplan.ts';
import { candidates, matchPair, slotsOf, allSlots, pairs, installSizes, collectPacks, lostPacks } from './pairing.ts';
import { planRestore } from '../core/recoveryplan.ts';
import { linkBatch, folder, saveDraft, isPackGroup, sourceMatches } from './relink.ts';
import { bindingGuard } from '../core/importcommit.ts';
import { planBookShape, materializeShape, bookDraft } from '../core/shape.ts';
import { mergeKeys } from '../core/sources.ts';
import { clearPageData } from '../core/virtual.ts';
import { looseImages } from '../core/scan.ts';
import { mediaSizes } from '../core/loose.ts';
import { reconnect } from '../core/rebind.ts';
import { syncTimes } from '../core/pagetimes.ts';
import { pick } from './pick.ts';
import { refreshGranted } from './refresh.ts';
import { openRestore } from './restoredialog.ts';
import { extend } from '../core/lang.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => byId(id) as T;

extend({
  accessDenied: [
    'Access was refused. Allow it from the site settings in the address bar, or pick the folder again under “Sources”.',
    '浏览器拒绝了访问。请在地址栏的网站设置里允许，或在「来源」里重新选择文件夹',
    'アクセスが拒否されました。アドレスバーのサイト設定で許可するか、「ソース」でフォルダーを選び直してください',
    '접근이 거부되었습니다. 주소창의 사이트 설정에서 허용하거나 「소스」에서 폴더를 다시 선택하세요',
  ],
  reviewTitle: ['Confirm matches', '确认匹配结果', '一致の確認', '일치 항목 확인'],
  restoreSelected: ['Restore selected', '恢复所选', '選択を復元', '선택 항목 복원'],
  forceRestore: ['Restore anyway', '强制恢复', '強制的に復元', '강제로 복원'],
  forceMergedHint: [
    "None of this book's folders were recognised in the selected folder. Restore anyway to rebuild the book from it: volumes at the same relative paths keep their bookmarks and progress.",
    '所选文件夹中没有认出这本书的任何一卷。强制恢复将按所选文件夹重建这本书：相对路径相同的卷保留书签和进度。',
    '選んだフォルダーにこの本の巻が見つかりません。強制的に復元すると、このフォルダーから本を作り直します。相対パスが同じ巻はしおりと進捗を引き継ぎます。',
    '선택한 폴더에서 이 책의 권을 하나도 찾지 못했습니다. 강제로 복원하면 이 폴더로 책을 다시 구성하며, 상대 경로가 같은 권은 책갈피와 진행 상황을 유지합니다.',
  ],
  forceVolume: ['Link to this volume anyway', '强制接到这一卷', 'この巻として強制的に復元', '이 권으로 강제 연결'],
  forceVolumeHint: [
    "The selected folder wasn't recognised as the missing volume. Link it anyway to use it for that volume only; the book's other volumes are left as they are.",
    '所选文件夹没有被认出是缺失的那一卷。强制接上后，它只作为这一卷使用，这本书的其他卷保持不变。',
    '選んだフォルダーは見つからない巻として認識されませんでした。強制的に関連付けると、この巻としてのみ使われ、ほかの巻はそのまま残ります。',
    '선택한 폴더가 없어진 권으로 인식되지 않았습니다. 강제로 연결하면 이 권으로만 사용되며 책의 다른 권은 그대로 유지됩니다.',
  ],
  forceHint: [
    "The folder doesn't fully match this record. Restore anyway to keep its tags, bookmarks and progress.",
    '所选文件夹与原记录不完全一致。强制恢复后，标签、书签和进度会关联到这个文件夹。',
    '選んだフォルダーは記録と完全には一致しません。強制的に復元すると、タグ・しおり・進捗がこのフォルダーに引き継がれます。',
    '선택한 폴더가 기록과 완전히 일치하지 않습니다. 강제로 복원하면 태그, 책갈피, 진행 상황이 이 폴더로 연결됩니다.',
  ],
  reviewHint: [
    'These folders probably match, but the name or cover differs. Tick the ones to restore.',
    '这些文件夹可能对应原来的书，但名称或封面不一致。请勾选要恢复的项。',
    '名前または表紙が異なりますが、対応する可能性のあるフォルダーです。復元するものを選んでください。',
    '이름이나 표지가 다르지만 일치할 가능성이 있는 폴더입니다. 복원할 항목을 선택하세요.',
  ],
  noMatch: [
    'No matching folder found',
    '没有找到匹配的文件夹',
    '一致するフォルダーが見つかりません',
    '일치하는 폴더를 찾지 못했습니다',
  ],
  restoredN: ['{n} restored', '已恢复 {n} 本', '{n} 冊を復元', '{n}권 복원'],
  pendingN: ['{n} need confirmation', '{n} 本待确认', '{n} 冊は確認が必要', '{n}권 확인 필요'],
  unmatchedN: ['{n} still missing', '{n} 本仍未找到', '{n} 冊は見つかりません', '{n}권 여전히 없음'],
  packRestoreBroken: [
    "Damaged archive couldn't be restored: {names}",
    '压缩包已损坏，无法恢复：{names}',
    '壊れているため復元できませんでした：{names}',
    '손상된 압축 파일은 복원할 수 없습니다: {names}',
  ],
  needFsa: [
    "This browser can't reconnect folders. Use the latest Chrome or Edge.",
    '当前浏览器无法重新关联文件夹，请使用最新版 Chrome 或 Edge。',
    'このブラウザーではフォルダーを再接続できません。最新の Chrome か Edge を使ってください。',
    '이 브라우저에서는 폴더를 다시 연결할 수 없습니다. 최신 Chrome 또는 Edge를 사용하세요.',
  ],
});

export function install(ctx: Ctx, S: ShelfState): void {
  const draw = (reason?: string) => S.draw(reason);
  installSizes(ctx);
  async function pickRoot(): Promise<DirRef | null> {
    if (!ctx.host.files.canPickHandles) {
      sayKey('needFsa');
      return null;
    }
    const picked = await ctx.host.files.pickFolder({ id: 'mv-restore' });
    return picked && 'handles' in picked ? ((picked.handles[0] as DirRef | undefined) ?? null) : null;
  }
  const brokenText = (broken: readonly string[]): string => {
    const uniq = [...new Set(broken)];
    if (!uniq.length) return '';
    const list =
      uniq.slice(0, 5).join(t('packImportSep')) +
      (uniq.length > 5 ? fmt('packImportMore', { n: uniq.length - 5 }) : '');
    return fmt('packRestoreBroken', { names: list });
  };
  function summary(done: number, pending: number, left: number, broken: readonly string[] = []): void {
    const parts: string[] = [];
    if (done) parts.push(fmt('restoredN', { n: done }));
    if (pending) parts.push(fmt('pendingN', { n: pending }));
    if (left) parts.push(fmt('unmatchedN', { n: left }));
    const bad = brokenText(broken);
    if (bad) parts.push(bad);
    say(parts.join(' · ') || t('noMatch'), bad ? 8000 : undefined);
  }
  async function restore(b?: Book) {
    if (b && ctx.virtual.is(b)) return sayKey('virtualGone');
    if (b && !ctx.host.files.canPickHandles) return pick('folder', b);
    const selected = b && bindingGuard(b),
      dir = await pickRoot();
    if (!dir || (selected && !selected())) return;
    const album = b && isLoose(b) ? b : [...books.values()].find(looseLost),
      slots = allSlots(),
      packs = lostPacks(),
      broken: string[] = [],
      done = new Set<string>(),
      targets = new Set([...slots, ...packs].map((x) => x.book));
    if (b) targets.add(b);
    if (album) targets.add(album);
    const root = dir,
      guard = new Map([...targets].map((x) => [x, bindingGuard(x)])),
      valid = (x: Book) => !!guard.get(x)?.(),
      left = () => [...targets].filter((x) => books.get(x.id) === x && expired(x)).length;
    if (!b) say(fmt('scanningN', { n: 0 }), 120000);
    const cands = await candidates(dir, (n) => {
        if (!b && n % 25 === 0) say(fmt('scanningN', { n }), 120000);
      }),
      batch = linkBatch();
    await collectPacks(dir, batch, broken);
    const loose = album && valid(album) ? (await looseImages([dir]))[0] : undefined;
    if (loose && album) await mediaSizes(album, loose);
    const other = assign(
      await pairs(
        slots.filter((x) => x.book !== b),
        cands,
      ),
    );
    const sure = other.filter((p) => p.level === 2),
      maybe = b ? [] : other.filter((p) => p.level === 1);
    const mine = b && !isLoose(b) ? slotsOf(b) : [];
    if (b && !mine.length && !isLoose(b) && !packs.some((x) => x.book === b)) mine.push(...slotsOf(b, null, true));
    const graded: MatchPair[] = [];
    if (b && mine.length && !mine[0].merged) for (const c of cands) graded.push(await matchPair(mine[0], c));
    const plan =
      b && mine.length && valid(b)
        ? planRestore({
            book: b,
            dir,
            cands,
            mine,
            graded,
            matched: mine[0].merged ? assign(await pairs(mine, cands)) : [],
            expired: expired(b),
            lost: b.sources.filter((s) => down(b, s)),
          })
        : undefined;
    if (plan?.kind === 'sure') sure.push(plan.best);
    if (plan?.kind === 'volumes') {
      sure.push(...plan.sure);
      maybe.push(...plan.maybe);
    }
    const show = (pending = 0) => {
      for (const x of books.values()) if (x.virtual) syncTimes(x);
      draw();
      emit('books');
      if (!done.size && !pending && !broken.length && b) return sayKey(plan?.kind === 'none' ? plan.note : 'noMatch');
      summary(done.size, pending, pending ? 0 : left(), broken);
    };
    async function apply(chosen: MatchPair[]) {
      for (const p of chosen) if (valid(p.book)) batch.add(p.book, p.cand, p.source);
      await batch.flush(done);
    }
    try {
      await apply(sure);
      if (album && loose && valid(album)) {
        const draft = bookDraft(album);
        if (reconnect(draft, loose)) {
          await saveDraft(album, () => {
            const next = bookDraft(album);
            reconnect(next, loose);
            return { book: next, thumbs: [] };
          });
          done.add(album.id);
        }
      }
    } catch (e) {
      show();
      throw e;
    }
    const pending = maybe.filter((p) => books.get(p.book.id) === p.book && p.book.sources.some((s) => s === p.source));
    for (const p of pending) if (done.has(p.book.id)) guard.set(p.book, bindingGuard(p.book));
    async function replace(
      book: FolderBook,
      groups: typeof cands,
      pairs: Map<(typeof cands)[number], Source>,
      volume = false,
    ) {
      if (!valid(book)) return sayKey('noMatch');
      const { plan } = await saveDraft(book, () => {
        const shape = planBookShape(
            groups,
            volume
              ? { at: 'folder', root: book.path ?? '', title: book.title }
              : { at: 'multiple', root: root.name, roots: [root], title: book.title },
            book,
            volume ? 'replaceVolume' : 'replace',
            pairs,
          ),
          next = materializeShape(shape);
        clearPageData(next, new Set(shape.removed.keys()));
        return { book: next, thumbs: [], removed: shape.removed };
      });
      if (plan.removed?.size) ctx.media.queue.remap(book.id, plan.removed);
      done.add(book.id);
      show();
    }
    if (b && plan && valid(b)) {
      if (plan.kind === 'force' || plan.kind === 'forceVolume') {
        const one = plan.kind === 'force' ? plan.best : plan.row;
        return openRestore(ctx, {
          title: t('restoreTitle'),
          hint: t(plan.kind === 'force' ? 'forceHint' : 'forceVolumeHint'),
          go: t(plan.kind === 'force' ? (one.level ? 'restore' : 'forceRestore') : 'forceVolume'),
          rows: [one],
          async onGo() {
            const book = folder(one.book);
            if (!book || !valid(book) || !book.sources.includes(one.source)) return sayKey('noMatch');
            await replace(book, [one.cand], new Map([[one.cand, one.source]]), true);
          },
        });
      }
      if (plan.kind === 'forceMerged') {
        const book = folder(b);
        if (book && !book.sources.some(isPackGroup))
          return openRestore(ctx, {
            title: t('restoreTitle'),
            hint: t('forceMergedHint'),
            go: t('forceRestore'),
            rows: [plan.row],
            async onGo() {
              if (!valid(book)) return sayKey('noMatch');
              const pairs = new Map<(typeof cands)[number], Source>(),
                left = new Set(book.sources);
              for (const g of cands)
                for (const s of left)
                  if (await sourceMatches(s, g)) {
                    pairs.set(g, s);
                    left.delete(s);
                    break;
                  }
              for (const { group, key } of mergeKeys(cands)) {
                if (pairs.has(group)) continue;
                const match = [...left].find((s) => s.key === key);
                if (match) {
                  pairs.set(group, match);
                  left.delete(match);
                }
              }
              await replace(book, cands, pairs);
            },
          });
      }
    }
    if (pending.length)
      openRestore(ctx, {
        title: t('reviewTitle'),
        hint: t('reviewHint'),
        go: t('restoreSelected'),
        rows: pending,
        checks: true,
        async onGo(chosen) {
          await apply(chosen);
          show();
        },
      });
    show(new Set(pending.map((p) => p.book)).size);
  }
  ctx.regain = async (b) => {
    const ref = accessTarget(b),
      got = ref && (await requestAccess(ref));
    if (got === 'granted') await refreshGranted();
    else if (got === 'denied') sayKey('accessDenied');
    return books.get(b.id) === b && !expired(b);
  };
  const restoreOne = (b: Book): Promise<unknown> => (accessTarget(b) ? ctx.regain(b) : restore(b));
  $('restoreAllBtn').onclick = safe(() => restore());
  S.restoreOne = restoreOne;
}
