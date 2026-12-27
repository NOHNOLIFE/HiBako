import type { Ctx } from '../types/ctx.ts';
import type { Book } from '../types/model.ts';
import type { ChipOptions, ShelfState, TagCount } from './state.ts';
import { natural } from '../core/model.ts';
import { hue } from '../core/match.ts';
import { liveFix, rulesFor } from '../core/filename.ts';
import { extend } from '../core/lang.ts';
import { tagsOf, normTag } from './criteria.ts';
import { $ as byId, setLabel } from '../ui/dom.ts';
import { requireSaved } from '../core/books.ts';
import { modal } from '../ui/dialog.ts';
import { toolsState } from '../reader/shell.ts';
import { bookName } from '../ui/virtmark.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => byId(id) as T;
interface Suggestion extends TagCount {
  recent?: boolean;
}

extend({
  tagRecent: ['Recent', '最近', '最近', '최근'],
  tagFill: [
    'Add “{tag}” to all {n} books',
    '给全部 {n} 本加上「{tag}」',
    '{n} 冊すべてに「{tag}」を付ける',
    '{n}권 모두에 「{tag}」 추가',
  ],
});
export function install(ctx: Ctx, S: ShelfState): void {
  const { books, t, fmt, make, icon, safe, get, put } = ctx;
  modal({
    id: 'tagEditor',
    titleId: 'tagTitle',
    titleKey: 'editTags',
    html: `<p id="tagBook" class="tag-book"></p><div id="tagList" class="tag-list"></div><form id="tagForm" class="tag-form"><input id="tagInput" data-placeholder="addTag" autocomplete="off" maxlength="40" role="combobox" aria-autocomplete="list" aria-controls="tagSuggest" aria-expanded="false"><button class="icon-btn primary" type="submit" data-label="add"><svg class="i" aria-hidden="true"><use href="#i-plus"/></svg></button><div id="tagSuggest" class="tag-suggest" role="listbox" data-aria="editTags" hidden></div></form>`,
  });
  modal({
    id: 'renameBook',
    titleId: 'renameTitle',
    titleKey: 'rename',
    html: `<form id="renameForm" class="tag-form"><input id="renameInput" autocomplete="off" maxlength="200"><button class="icon-btn primary" type="submit" data-label="renameSave"><svg class="i" aria-hidden="true"><use href="#i-check"/></svg></button></form><p id="renameHint" class="tag-book"></p>`,
  });
  function allTags(filter: (book: Book) => boolean = () => true): Array<[string, TagCount]> {
    const counts = new Map<string, TagCount>();
    for (const b of books.values())
      if (filter(b))
        for (const x of tagsOf(b)) {
          const k = normTag(x),
            c = counts.get(k);
          counts.set(k, { tag: c?.tag ?? x, n: (c?.n ?? 0) + 1 });
        }
    return [...counts].sort((a, b) => b[1].n - a[1].n || natural(a[1].tag, b[1].tag));
  }
  function chip(
    tag: string,
    { onclick, pressed, count, remove, plain }: ChipOptions = {},
  ): HTMLButtonElement | HTMLSpanElement {
    const el = make(onclick ? 'button' : 'span', plain ? 'fchip' : 'tag', tag);
    if (!plain) el.style.setProperty('--h', String(hue(tag)));
    if (onclick) {
      (el as HTMLButtonElement).type = 'button';
      el.onclick = onclick;
      if (pressed != null) el.setAttribute('aria-pressed', String(pressed));
    }
    if (count != null) el.append(make('small', '', String(count)));
    if (remove) {
      const x = make('button', 'tag-x');
      x.type = 'button';
      x.setAttribute('aria-label', t('remove') + ' · ' + tag);
      x.append(icon('close'));
      x.onclick = remove;
      el.append(x);
    }
    return el;
  }

  let tagging: readonly Book[] = [],
    hl = -1,
    sugs: Suggestion[] = [],
    sugOff = false;
  const recentTags = (): string[] => {
    const r = get('recentTags', []);
    return Array.isArray(r) ? r.filter((x) => typeof x === 'string') : [];
  };
  function editTags(list: readonly Book[]): void {
    tagging = list;
    hl = -1;
    sugOff = false;
    if (list.length > 1) bookName($('tagBook'), fmt('bulkPicked', { n: list.length }));
    else bookName($('tagBook'), ctx.title(list[0]), ctx.virtual.is(list[0]));
    $<HTMLInputElement>('tagInput').value = '';
    drawTagEditor();
    $<HTMLDialogElement>('tagEditor').showModal();
    $<HTMLInputElement>('tagInput').focus();
  }
  function present(): Map<string, TagCount> {
    const out = new Map<string, TagCount>();
    for (const b of tagging)
      for (const tag of tagsOf(b)) {
        const k = normTag(tag),
          had = out.get(k);
        out.set(k, { tag: had?.tag ?? tag, n: (had?.n ?? 0) + 1 });
      }
    return out;
  }
  const lastPart = (v: string) => v.split(/[,，、#]/).pop() as string;
  function suggestions(): Suggestion[] {
    const have = present(),
      q: string = normTag(lastPart($<HTMLInputElement>('tagInput').value)),
      all = allTags().filter(([k]) => !have.has(k));
    if (!q) {
      const byKey = new Map(all),
        out: Suggestion[] = [],
        seen = new Set<string>();
      for (const x of recentTags()) {
        const k = normTag(x),
          c = byKey.get(k);
        if (c && !seen.has(k)) {
          seen.add(k);
          out.push({ tag: c.tag, n: c.n, recent: true });
        }
        if (out.length >= 8) break;
      }
      for (const [k, { tag, n }] of all) {
        if (out.length >= 30) break;
        if (!seen.has(k)) out.push({ tag, n });
      }
      return out;
    }
    const pre: Suggestion[] = [],
      mid: Suggestion[] = [];
    for (const [k, { tag, n }] of all)
      if (k.startsWith(q)) pre.push({ tag, n });
      else if (k.includes(q)) mid.push({ tag, n });
    return pre.concat(mid).slice(0, 30);
  }
  function drawTagEditor() {
    if (!tagging.length) return;
    const input = $<HTMLInputElement>('tagInput'),
      all = tagging.length;
    $('tagList').replaceChildren(
      ...[...present()].map(([k, { tag, n }]) => {
        const el = chip(tag, {
          remove: safe(async () => {
            const has = tagging.filter((b) => tagsOf(b).some((y) => normTag(y) === k));
            for (const b of has) b.tags = tagsOf(b).filter((y) => normTag(y) !== k);
            await saveTags(has);
          }),
        });
        if (n < all) {
          const fill = make('button', 'tag-part', tag);
          fill.type = 'button';
          fill.append(make('small', '', n + '/' + all));
          setLabel(fill, fmt('tagFill', { tag, n: all }));
          fill.onclick = safe(() => addTags(tag));
          el.firstChild!.replaceWith(fill);
        }
        return el;
      }),
    );
    sugs = suggestions();
    if (hl >= sugs.length) hl = sugs.length - 1;
    const box = $('tagSuggest');
    box.hidden = sugOff || !sugs.length;
    input.setAttribute('aria-expanded', String(!box.hidden));
    box.replaceChildren(
      ...sugs.map((s, i) => {
        const row = make('button', 'sug');
        row.type = 'button';
        row.id = 'tag-sug-' + i;
        row.tabIndex = -1;
        row.setAttribute('role', 'option');
        row.setAttribute('aria-selected', String(i === hl));
        row.append(chip(s.tag), make('small', '', s.recent ? t('tagRecent') : String(s.n)));
        row.onmousedown = (e) => e.preventDefault();
        row.onclick = safe(() => pick(i));
        return row;
      }),
    );
    if (hl >= 0 && !box.hidden) {
      input.setAttribute('aria-activedescendant', 'tag-sug-' + hl);
      box.children[hl]?.scrollIntoView({ block: 'nearest' });
    } else input.removeAttribute('aria-activedescendant');
  }
  function pick(i: number) {
    const s = sugs[i];
    if (!s) return;
    const parts = $<HTMLInputElement>('tagInput').value.split(/[,，、#]/);
    parts[parts.length - 1] = s.tag;
    hl = -1;
    return addTags(parts.join(','));
  }
  async function addTags(raw: string): Promise<void> {
    if (!tagging.length) return;
    const changed = new Set<Book>(),
      known = new Map(allTags().map(([k, { tag }]) => [k, tag])),
      added: string[] = [];
    for (let x of raw
      .split(/[,，、#]/)
      .map((s: string) => s.trim())
      .filter(Boolean)) {
      x = known.get(normTag(x)) ?? x;
      const lacks = tagging.filter((b) => !tagsOf(b).some((y) => normTag(y) === normTag(x)));
      for (const b of lacks) {
        b.tags = [...tagsOf(b), x];
        changed.add(b);
      }
      if (lacks.length) added.push(x);
    }
    if (added.length) {
      const r = recentTags().filter((x) => !added.some((y) => normTag(y) === normTag(x)));
      put('recentTags', [...added.reverse(), ...r].slice(0, 12));
    }
    $<HTMLInputElement>('tagInput').value = '';
    hl = -1;
    await saveTags([...changed]);
    $<HTMLInputElement>('tagInput').focus();
  }
  async function saveTags(list: Book[]): Promise<void> {
    if (list.length) requireSaved(await ctx.persistFields(list, ['tags']));
    drawTagEditor();
    if (list.length === 1) S.cardChanged(list[0]);
    else if (list.length) S.draw();
  }
  $('tagForm').onsubmit = (e) => {
    e.preventDefault();
    if (hl >= 0) safe(pick)(hl);
    else safe(addTags)($<HTMLInputElement>('tagInput').value);
  };
  $<HTMLInputElement>('tagInput').oninput = () => {
    hl = -1;
    sugOff = false;
    drawTagEditor();
  };
  $<HTMLInputElement>('tagInput').onkeydown = (e) => {
    if (e.isComposing) return;
    const step = { ArrowDown: 1, ArrowUp: -1, ...(hl >= 0 && !sugOff ? { ArrowRight: 1, ArrowLeft: -1 } : {}) }[e.key];
    if (step) {
      e.preventDefault();
      if (!sugs.length) return;
      if (sugOff) {
        sugOff = false;
        hl = -1;
      }
      hl = step > 0 ? (hl + 1) % sugs.length : hl <= 0 ? sugs.length - 1 : hl - 1;
      drawTagEditor();
    } else if (e.key === 'Escape' && !$('tagSuggest').hidden) {
      e.preventDefault();
      hl = -1;
      sugOff = true;
      drawTagEditor();
    }
  };
  $<HTMLDialogElement>('tagEditor').addEventListener('close', () => {
    if (!$<HTMLDialogElement>('tagEditor').open) tagging = [];
  });
  let renaming: Book | null = null;
  function editName(b: Book): void {
    renaming = b;
    $<HTMLInputElement>('renameInput').value = ctx.title(b);
    const old = b.title ?? t('loose');
    $<HTMLInputElement>('renameInput').placeholder = old;
    $('renameHint').textContent = fmt('renameHint', { name: old });
    $<HTMLDialogElement>('renameBook').showModal();
    $<HTMLInputElement>('renameInput').select();
  }
  const renameInput = $<HTMLInputElement>('renameInput');
  function widen(): void {
    const el = renameInput,
      rules = rulesFor(ctx.host.system.platform()),
      v = el.value,
      next = liveFix(v, rules);
    if (next === v) return;
    const start = el.selectionStart ?? v.length,
      end = el.selectionEnd ?? start;
    el.value = next;
    el.setSelectionRange(liveFix(v.slice(0, start), rules).length, liveFix(v.slice(0, end), rules).length);
  }
  renameInput.addEventListener('input', (e) => {
    if (!(e as InputEvent).isComposing) widen();
  });
  renameInput.addEventListener('compositionend', widen);
  $('renameForm').onsubmit = (e) => {
    e.preventDefault();
    safe(async () => {
      const b = renaming,
        v = $<HTMLInputElement>('renameInput').value.trim();
      if (!b) return;
      if (v && v !== (b.title ?? t('loose'))) b.name = v;
      else delete b.name;
      if (!(await ctx.persist(b)).ok) return;
      $<HTMLDialogElement>('renameBook').close();
      toolsState();
      S.changed();
    })();
  };
  $<HTMLDialogElement>('renameBook').addEventListener('close', () => {
    if (!$<HTMLDialogElement>('renameBook').open) renaming = null;
  });
  S.editName = editName;
  S.allTags = allTags;
  S.chip = chip;
  S.editTags = editTags;
}
