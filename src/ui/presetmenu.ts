import { norm } from '../core/match.ts';
import { extend } from '../core/lang.ts';
import { t } from '../core/locale.ts';
import { say, setLabel } from './dom.ts';
import { anchorPop } from './placepop.ts';
import type { CoreCtx } from '../core/types.ts';
import type { UiCtx } from './types.ts';

export interface PresetItem {
  id: string;
  name: string;
}
export interface PresetMenuOptions<P extends PresetItem> {
  items(): readonly P[];
  current(): string | null | undefined;
  modified(p: P): boolean;
  sub(p: P): string;
  defaultName(): string;
  create(name: string): void;
  apply?(p: P): void | Promise<void>;
  tryApply?(p: P): boolean | Promise<boolean>;
  gone?: string;
  update(p: P): void;
  rename(p: P, name: string): void;
  remove(p: P): unknown;
  renameLabel?: string;
  deleteLabel?: string;
  icon: string;
  changed(): void;
  empty: string;
  updateLabel: string;
  title?: string;
  idle: string;
  now: string;
  saved?: string | null;
  nameHint?: string;
  pinned(): HTMLElement[];
  extra?(p: P): HTMLElement[];
  mark?(p: P | undefined, modified: boolean): void;
}
export interface PresetRowOptions {
  on: boolean;
  icon: string;
  name: string;
  sub: string;
  acts?: HTMLElement[];
  keep?: HTMLElement[];
  tip?: string;
}
export interface PresetMenuHandle {
  draw(): void;
  create(): void;
  sync(): void;
  editing(): string | null;
  note(text: string): void;
}
type PresetMenuCtx = Pick<CoreCtx, 't' | 'fmt' | 'lang'> & Pick<UiCtx, 'make' | 'icon' | 'iconButton' | 'safe'>;

extend({
  presetName: ['Preset name', '预设名称', 'プリセット名', '프리셋 이름'],
  presetFind: ['Find preset', '查找预设', 'プリセットを検索', '프리셋 찾기'],
  presetNoMatch: ['No matching presets', '没有匹配的预设', '一致するプリセットはありません', '일치하는 프리셋 없음'],
  presetModified: ['modified', '已修改', '変更あり', '수정됨'],
  presetRename: ['Rename', '重命名', '名前を変更', '이름 바꾸기'],
  presetDelete: ['Delete preset', '删除预设', 'プリセットを削除', '프리셋 삭제'],
  presetSaved: ['Preset saved', '已保存预设', 'プリセットを保存しました', '프리셋을 저장했습니다'],
  histRecent: ['Recent', '最近', '最近', '최근'],
  histEmpty: ['None yet', '暂无', 'なし', '없음'],
});
export function presetRow(
  ctx: Pick<UiCtx, 'make' | 'icon'>,
  { on, icon: glyph, name, sub, acts = [], keep = [], tip }: PresetRowOptions,
): { row: HTMLElement; apply: HTMLButtonElement } {
  const { make, icon } = ctx,
    row = make('div', 'pp-row' + (on ? ' on' : '')),
    apply = make('button', 'pp-apply');
  apply.type = 'button';
  apply.setAttribute('aria-pressed', String(on));
  apply.dataset.tip = tip ?? (sub ? name + ' · ' + sub : name);
  apply.append(icon(on ? 'check' : glyph), make('strong', '', name), make('small', '', sub));
  row.append(apply);
  if (acts.length) {
    const box = make('span', 'pp-acts');
    box.append(...acts);
    row.style.setProperty('--acts', String(acts.length));
    row.append(box);
  }
  if (keep.length) {
    const box = make('span', 'pp-keep');
    box.append(...keep);
    row.append(box);
  }
  return { row, apply };
}

export interface TempHistEntry {
  id: string;
  updatedAt: number;
  mine: boolean;
  busy: boolean;
}
export interface TempHistOptions<E extends TempHistEntry> {
  pop: HTMLElement;
  menu(): PresetMenuHandle;
  icon: string;
  name(): string;
  sub(): string;
  tip?(): string;
  on(): boolean;
  saveLabel(): string;
  saveDisabled?(): boolean;
  acts?(): HTMLElement[];
  hereLabel(): string;
  busyLabel(): string;
  load(): Promise<E[]>;
  itemName(e: E): string;
  itemExtra?(e: E): string;
  itemTip?(e: E): string;
  apply(): void;
  open(e: E): void | Promise<void>;
}
export interface TempHistHandle<E extends TempHistEntry> {
  rows(): HTMLElement[];
  reload(): void;
  cached(): readonly E[] | null;
}
export function tempHistory<E extends TempHistEntry>(ctx: PresetMenuCtx, o: TempHistOptions<E>): TempHistHandle<E> {
  const { make, icon, iconButton } = ctx;
  let open = false,
    hist: E[] | null = null,
    asking = 0;
  const DAY = { month: 'numeric', day: 'numeric' } as const,
    TIME = { hour: '2-digit', minute: '2-digit' } as const;
  const short = (at: Date): string =>
    at.toLocaleString(ctx.lang, at.toDateString() === new Date().toDateString() ? TIME : DAY);
  async function loadHistory(): Promise<void> {
    const n = ++asking,
      list = await o.load();
    if (n !== asking || !open) return;
    hist = list;
    if (!o.menu().editing()) o.menu().draw();
  }
  o.pop.addEventListener('beforetoggle', (e) => {
    if ((e as ToggleEvent).newState !== 'open') return;
    open = false;
    hist = null;
  });
  function rows(): HTMLElement[] {
    const on = o.on(),
      saveBtn = iconButton('plus', o.saveLabel(), () => o.menu().create(), 'pp-save'),
      more = iconButton(
        'chevron-down',
        t('histRecent'),
        () => {
          open = !open;
          hist = null;
          o.menu().draw();
          if (open) void loadHistory();
        },
        'pp-hist-btn',
      );
    saveBtn.disabled = !!o.saveDisabled?.();
    const { row, apply } = presetRow(ctx, {
      on,
      icon: o.icon,
      name: o.name(),
      sub: o.sub(),
      acts: [...(o.acts?.() ?? []), saveBtn],
      keep: [more],
      tip: o.tip?.(),
    });
    row.classList.add('pp-temp');
    apply.onclick = () => o.apply();
    more.setAttribute('aria-expanded', String(open));
    if (!open) return [row];
    const box = make('div', 'pp-hist');
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', t('histRecent'));
    if (hist && !hist.length) box.append(make('p', 'pp-empty', t('histEmpty')));
    for (const s of hist ?? []) {
      const b = make('button', 'pp-hist-item' + (s.mine ? ' mine' : '')),
        tag = s.mine ? o.hereLabel() : s.busy ? o.busyLabel() : '',
        title = o.itemName(s),
        nameEl = make('strong', '', title);
      b.type = 'button';
      b.dataset.tempId = s.id;
      if (s.mine) b.dataset.mine = '1';
      b.setAttribute('aria-current', String(s.mine && on));
      const at = new Date(s.updatedAt),
        extra = o.itemExtra?.(s),
        sub = [short(at), extra, tag].filter(Boolean).join(' · ');
      b.dataset.tip = [title, at.toLocaleString(ctx.lang, { ...DAY, ...TIME }), extra ?? o.itemTip?.(s), tag]
        .filter(Boolean)
        .join(' · ');
      b.append(icon(s.mine && on ? 'check' : 'history'), nameEl, make('small', '', sub));
      b.onclick = ctx.safe(async () => {
        await o.open(s);
      });
      box.append(b);
    }
    return [row, box];
  }
  return {
    rows,
    reload() {
      if (open && o.pop.matches(':popover-open')) void loadHistory();
    },
    cached: () => hist,
  };
}

export function presetMenu<P extends PresetItem>(
  ctx: Pick<CoreCtx, 't' | 'fmt'> & Pick<UiCtx, 'make' | 'icon' | 'iconButton'>,
  btn: HTMLElement,
  pop: HTMLElement,
  o: PresetMenuOptions<P>,
): PresetMenuHandle {
  const { t, fmt, make, icon, iconButton } = ctx;
  let query = '',
    note = '',
    editing: string | null = null;
  const isOpen = (): boolean => pop.matches(':popover-open');
  const pick = <T extends HTMLElement = HTMLElement>(sel: string): T | null => pop.querySelector<T>(sel);
  function draw(): void {
    const q: string = norm(query),
      all = o.items(),
      list = all.filter((p) => !q || norm(p.name).includes(q) || norm(o.sub(p)).includes(q)),
      rows: HTMLElement[] = [];
    if (note) rows.push(make('p', 'pp-note', note));
    if (all.length > 6) {
      const s = make('label', 'pp-search'),
        input = make('input');
      input.type = 'search';
      input.value = query;
      input.placeholder = t('presetFind');
      input.setAttribute('aria-label', input.placeholder);
      input.oninput = () => {
        query = input.value;
        draw();
        const again = pick<HTMLInputElement>('.pp-search input');
        again?.focus();
        again?.setSelectionRange(9999, 9999);
      };
      s.append(icon('search'), input);
      rows.push(s);
    }
    const box = make('div', 'pp-list');
    box.append(...o.pinned());
    if (editing === 'new')
      box.append(
        nameRow(o.defaultName(), (name) => {
          o.create(name);
          if (o.saved !== null) say(t(o.saved || 'presetSaved'));
        }),
      );
    if (!all.length) box.append(make('p', 'pp-empty', t(o.empty)));
    else if (!list.length) box.append(make('p', 'pp-empty', t('presetNoMatch')));
    for (const p of list) {
      if (editing === p.id) {
        box.append(nameRow(p.name, (name) => o.rename(p, name)));
        continue;
      }
      const on = p.id === o.current(),
        mod = on && o.modified(p),
        acts = [
          ...(mod
            ? [
                iconButton(
                  'refresh',
                  t(o.updateLabel),
                  () => {
                    o.update(p);
                    o.changed();
                    sync();
                    draw();
                  },
                  'pp-update',
                ),
              ]
            : []),
          ...(o.extra?.(p) ?? []),
          iconButton('pencil', t(o.renameLabel || 'presetRename'), () => {
            editing = p.id;
            note = '';
            draw();
          }),
          iconButton(
            'trash',
            t(o.deleteLabel || 'presetDelete'),
            async () => {
              await o.remove(p);
              o.changed();
              sync();
              draw();
            },
            'danger',
          ),
        ];
      const subText = o.sub(p);
      const { row, apply } = presetRow(ctx, {
        on,
        icon: o.icon,
        name: p.name,
        sub: mod ? t('presetModified') + (subText ? ' · ' + subText : '') : subText,
        acts,
      });
      row.dataset.presetId = p.id;
      apply.onclick = async () => {
        if (o.tryApply) {
          if (!(await o.tryApply(p))) {
            note = o.gone ? t(o.gone) : '';
            return draw();
          }
          pop.hidePopover();
        } else {
          pop.hidePopover();
          await o.apply?.(p);
        }
        sync();
      };
      box.append(row);
    }
    rows.push(box);
    pop.replaceChildren(...rows);
  }
  function nameRow(value: string, done: (name: string) => void): HTMLFormElement {
    const f = make('form', 'pp-name'),
      input = make('input'),
      ok = iconButton('check', t('renameSave'), () => {}, 'primary');
    input.value = value;
    input.maxLength = 60;
    input.placeholder = t(o.nameHint || 'presetName');
    input.setAttribute('aria-label', input.placeholder);
    ok.type = 'submit';
    f.onsubmit = (e) => {
      e.preventDefault();
      const v = input.value.trim();
      if (!v) return input.focus();
      done(v);
      editing = null;
      o.changed();
      sync();
      draw();
    };
    input.onkeydown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        editing = null;
        draw();
      }
    };
    f.append(input, ok);
    queueMicrotask(() => {
      input.focus();
      input.select();
    });
    return f;
  }
  function sync(): void {
    const p = o.items().find((x) => x.id === o.current()),
      mod = !!p && o.modified(p);
    if (o.mark) o.mark(p, mod);
    else markButton(p, mod);
    if (isOpen() && !editing) draw();
  }
  function markButton(p: P | undefined, mod: boolean): void {
    btn.classList.toggle('on', !!p);
    btn.classList.toggle('modified', mod);
    setLabel(btn, p ? fmt(o.now, { s: p.name + (mod ? ' (' + t('presetModified') + ')' : '') }) : t(o.idle));
  }
  pop.addEventListener('beforetoggle', (e) => {
    if (e.newState === 'open') {
      editing = null;
      query = '';
      note = '';
      draw();
    }
  });
  anchorPop(btn, pop, o.title ? () => t(o.title!) : undefined);
  return {
    draw,
    create() {
      editing = 'new';
      note = '';
      draw();
    },
    sync,
    editing: () => editing,
    note(text) {
      note = text;
      draw();
    },
  };
}
