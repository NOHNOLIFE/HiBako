import type { Ctx } from '../types/ctx.ts';
import type { FileHost } from '../types/platform.ts';
import type { AddItem, AddItemType } from './addlist.ts';
import type { ImportHow } from './import.ts';
import { extend } from '../core/lang.ts';
import { t, fmt } from '../core/locale.ts';
import { vgrid } from '../ui/vgrid.ts';
import type { VGridHandle } from '../ui/vgrid.ts';
import { layout, cell } from '../core/tilegrid.ts';
import { $, make, icon, safe, setLabel } from '../ui/dom.ts';
import { onClosed, modal } from '../ui/dialog.ts';
import { importAs, importTarget, showImportTarget } from './import.ts';
import { choose } from './pick.ts';
import { selection, typeOf, hasFolder, hasFiles, dragCounter, itemsOfDrop } from './addlist.ts';

let files: FileHost;

modal({
  id: 'addDialog',
  titleId: 'addTitle',
  html: `<div id="addTarget" class="import-target"></div><div class="add-box"><ul id="addList" class="add-list"></ul><p id="addEmpty" class="add-empty" hidden></p></div><div class="add-more"><button type="button" id="addFolder"><svg class="i" aria-hidden="true"><use href="#i-folder-plus"/></svg><span></span></button><button type="button" id="addFiles"><svg class="i" aria-hidden="true"><use href="#i-file-plus"/></svg><span></span></button></div><footer><button type="button" id="addOne"></button><button type="button" id="addMany" class="primary"></button><button type="button" id="addLoose" class="primary" data-t="dropLoose" hidden></button></footer>`,
});

extend({
  addEmpty: [
    'Drop folders or files here',
    '拖入文件夹或文件',
    'フォルダーやファイルをドロップ',
    '폴더나 파일을 끌어다 놓으세요',
  ],
  addFolder: ['Folder', '文件夹', 'フォルダー', '폴더'],
  addMany: ['Separate books', '分为多本', '別々の本にする', '여러 권으로 나누기'],
  addOneHint: [
    'Join all the folders into one book',
    '把所有文件夹合成一本书',
    'すべてのフォルダーを 1 冊にまとめます',
    '모든 폴더를 한 권으로 합칩니다',
  ],
  addOneNoFolder: [
    'Add a folder to make one book',
    '添加文件夹后才能合成一本',
    'フォルダーを追加すると 1 冊にまとめられます',
    '폴더를 추가해야 한 권으로 합칠 수 있습니다',
  ],
  addRemove: ['Remove {name}', '移除：{name}', '{name} を外す', '{name} 제거'],
  addTypeFile: ['File', '文件', 'ファイル', '파일'],
});
const TYPE_ICON: Record<AddItemType, string> = {
    folder: 'folder',
    image: 'photo',
    video: 'film',
    audio: 'music',
    doc: 'doc',
    file: 'file',
  },
  TYPE_LABEL: Record<AddItemType, string> = {
    folder: 'addFolder',
    image: 'kindImage',
    video: 'kindVideo',
    audio: 'kindAudio',
    doc: 'kindDoc',
    file: 'addTypeFile',
  };
const byId = <T extends HTMLElement = HTMLElement>(id: string) => $(id) as T;
let dlg: HTMLDialogElement, grid: VGridHandle;
const drag = dragCounter();
const ids = new WeakMap<AddItem, string>();
let seq = 0;
function session() {
  return {
    target: importTarget(),
    items: selection(),
    tail: Promise.resolve(),
    picking: false,
    closed: false,
    shown: false,
  };
}
let active: ReturnType<typeof session> | undefined;
const list = () => active?.items.list ?? [];
function row(i: number) {
  const it = list()[i];
  const li = make('li', 'add-item', undefined) as HTMLLIElement,
    type = typeOf(it),
    mark = make('span', 'add-type ' + type, undefined) as HTMLSpanElement,
    name = make('span', 'add-name', it.name) as HTMLSpanElement,
    x = make('button', 'icon-btn add-x', undefined) as HTMLButtonElement;
  setLabel(mark, t(TYPE_LABEL[type]));
  mark.setAttribute('role', 'img');
  mark.append(icon(TYPE_ICON[type]));
  name.dataset.tip = it.name;
  setLabel(x, fmt('addRemove', { name: it.name }));
  x.append(icon('close'));
  x.onclick = () => removeItem(it);
  li.append(mark, name, x);
  return li;
}
function draw(focus?: AddItem) {
  const items = list(),
    space = byId('addList'),
    scroller = space.parentElement!;
  const h = parseFloat(getComputedStyle(space).getPropertyValue('--item'));
  grid.lay((width) =>
    layout([items.length], { width, cols: 1, pad: [8, 8, 8, 8], gap: 2, ratio: h / Math.max(1, width - 16) }),
  );
  const i = focus ? items.indexOf(focus) : -1;
  if (i >= 0 && grid.layout) {
    const { top: y, h } = cell(grid.layout, i),
      top = scroller.scrollTop;
    if (y < top) scroller.scrollTop = y;
    else if (y + h > top + scroller.clientHeight) scroller.scrollTop = y + h - scroller.clientHeight;
  }
  grid.paint();
  byId('addEmpty').hidden = items.length > 0;
  const folder = hasFolder(items);
  byId<HTMLButtonElement>('addMany').disabled = byId<HTMLButtonElement>('addLoose').disabled = !items.length;
  byId<HTMLButtonElement>('addOne').disabled = !folder;
  byId('addOne').dataset.tip = t(folder ? 'addOneHint' : 'addOneNoFolder');
}
function removeItem(it: AddItem) {
  if (!active) return;
  const i = active.items.remove(it);
  if (i < 0) return;
  const next = list()[i] ?? list()[i - 1];
  draw(next);
  (grid.node(list().indexOf(next))?.querySelector<HTMLButtonElement>('.add-x') ?? byId('addFolder')).focus();
}
function take(got: Promise<AddItem[]>) {
  const s = active;
  if (!s) return;
  got.catch(() => {});
  const run = s.tail.then(async () => {
    const items = await got;
    if (s.closed) return;
    const { added, dups } = await s.items.append(items);
    if (active !== s || !dlg.open) return;
    draw(dups[0] ?? added.at(-1));
    const flash = new Set(dups.map((x) => ids.get(x)));
    grid.each((el, key) => {
      el.classList.toggle('dup', flash.has(key));
      if (flash.has(key)) for (const a of el.getAnimations({ subtree: true })) a.currentTime = 0;
    });
  });
  s.tail = run.catch(() => {});
  return run;
}
async function more(kind: 'folder' | 'file') {
  const s = active;
  if (!s || s.picking) return;
  s.picking = true;
  try {
    await take(choose(kind));
  } finally {
    s.picking = false;
  }
}
async function confirm(how: ImportHow) {
  const s = active;
  if (!s || !list().length || (how === 'one' && !hasFolder(list()))) return;
  active = undefined;
  dlg.close();
  await importAs(
    how,
    s.tail.then(() => s.items.list.slice()),
    s.target,
  );
}
function dropping(): void {
  dlg.addEventListener('dragenter', (e) => {
    e.stopPropagation();
    if (!hasFiles(e)) return;
    e.preventDefault();
    drag.enter();
    dlg.classList.add('over');
  });
  dlg.addEventListener('dragleave', (e) => {
    e.stopPropagation();
    if (hasFiles(e) && drag.leave()) dlg.classList.remove('over');
  });
  dlg.addEventListener('dragover', (e) => {
    e.stopPropagation();
    if (!hasFiles(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  });
  dlg.addEventListener('drop', (e) => {
    e.stopPropagation();
    drag.reset();
    dlg.classList.remove('over');
    if (!hasFiles(e)) return;
    e.preventDefault();
    const pending = take(itemsOfDrop(e, files));
    safe(() => pending)();
  });
}
function setup(): void {
  if (dlg) return;
  dlg = byId<HTMLDialogElement>('addDialog');
  byId<HTMLButtonElement>('addFolder').onclick = safe(() => more('folder'));
  byId<HTMLButtonElement>('addFiles').onclick = safe(() => more('file'));
  byId<HTMLButtonElement>('addMany').onclick = safe(() => confirm('many'));
  byId<HTMLButtonElement>('addOne').onclick = safe(() => confirm('one'));
  byId<HTMLButtonElement>('addLoose').onclick = safe(() => confirm('loose'));
  const space = byId('addList'),
    scroller = space.parentElement!;
  grid = vgrid({
    space,
    scroller,
    sized: true,
    item: row,
    ikey: (i) => {
      const x = list()[i];
      if (!x) return;
      let id = ids.get(x);
      if (!id) ids.set(x, (id = String(++seq)));
      return id;
    },
  });
  new ResizeObserver(() => {
    if (dlg.open && active) draw();
  }).observe(scroller);
  onClosed(dlg, () => {
    if (dlg.open) return;
    if (active?.shown) {
      active.closed = true;
      active = undefined;
    }
    drag.reset();
    dlg.classList.remove('over');
    grid.clear();
  });
  dropping();
}
export function install(ctx: Ctx): void {
  files = ctx.host.files;
  ctx.actions.folder = () => openAdd('add');
  ctx.actions.files = () => openAdd('loose');
}
export async function openAdd(how: 'add' | 'loose'): Promise<void> {
  setup();
  if (dlg.open || (active && !active.shown)) return;
  if (active) active.closed = true;
  const s = (active = session());
  try {
    await s.items.append(await choose(how === 'loose' ? 'file' : 'folder'));
    if (!s.items.list.length) return;
  } finally {
    if (!s.items.list.length) active = undefined;
  }
  const loose = how === 'loose';
  byId('addTitle').textContent = t(loose ? 'dropLoose' : 'add');
  showImportTarget(byId('addTarget'), s.target);
  byId('addEmpty').textContent = t('addEmpty');
  byId('addFolder').lastChild!.textContent = t('addFolder');
  byId('addFiles').lastChild!.textContent = t('addTypeFile');
  byId('addLoose').dataset.tip = t('dropLooseHint');
  byId('addOne').textContent = t('dropMerge');
  byId('addMany').textContent = t('addMany');
  dlg.classList.toggle('loose', loose);
  byId('addMany').hidden = byId('addOne').hidden = loose;
  byId('addLoose').hidden = !loose;
  s.shown = true;
  dlg.showModal();
  draw();
  byId(loose ? 'addLoose' : 'addMany').focus();
}
