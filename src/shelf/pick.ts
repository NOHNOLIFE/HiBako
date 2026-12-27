import type { Book } from '../types/model.ts';
import type { FileHost } from '../types/platform.ts';
import { fileGroups, looseFiles } from '../core/scan.ts';
import { bindingGuard } from '../core/importcommit.ts';
import { bookDraft } from '../core/shape.ts';
import { reconnect } from '../core/rebind.ts';
import { settle, isMerged, isLoose } from '../core/sources.ts';
import { emit } from '../core/events.ts';
import { t } from '../core/locale.ts';
import { $ as byId, sayKey } from '../ui/dom.ts';
import { saveDraft, isPackGroup } from './relink.ts';
import type { AddItem } from './addlist.ts';
import { PICK_TYPES, ACCEPT, fromHandle, fromFiles } from './addlist.ts';
import { extend } from '../core/lang.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => byId(id) as T;

export type PickKind = 'folder' | 'file';
let files: FileHost;

extend({
  packTypes: ['Archives', '压缩包', '圧縮ファイル', '압축 파일'],
  imageTypes: [
    'Images, videos, audio, documents and archives',
    '图片、视频、音频、文档和压缩包',
    '画像・動画・音声・文書・圧縮ファイル',
    '이미지, 동영상, 오디오, 문서, 압축 파일',
  ],
});
let pendingInput: ((files: File[]) => void) | undefined;
function input(kind: PickKind) {
  pendingInput?.([]);
  return new Promise<File[]>((resolve) => {
    pendingInput = resolve;
    const el = $<HTMLInputElement>(kind + 'Input');
    el.value = '';
    el.click();
  });
}
export function install(host: FileHost) {
  files = host;
  $<HTMLInputElement>('fileInput').accept = ACCEPT;
  for (const kind of ['folder', 'file'] as const) {
    const el = $<HTMLInputElement>(kind + 'Input');
    const done = (files: File[]) => {
      pendingInput?.(files);
      pendingInput = undefined;
    };
    el.addEventListener('cancel', () => done([]));
    el.onchange = (e) => done([...((e.target as HTMLInputElement).files ?? [])]);
  }
}
export async function pick(kind: PickKind, book: Book) {
  const valid = bindingGuard(book),
    picked = await input(kind);
  if (!picked.length || !valid()) return;
  const groups = isLoose(book) ? looseFiles(picked) : fileGroups(picked);
  function attach() {
    const next = bookDraft(book),
      left = new Set(next.sources.filter((s) => !isPackGroup(s)));
    let count = 0;
    for (const g of groups) {
      if (isLoose(next)) {
        count += reconnect(next, g);
        continue;
      }
      const options = [...left].filter((s) =>
        isMerged(next) ? s.title === g.title : g.title === next.title || groups.length === 1,
      );
      if (options.length !== 1) continue;
      const s = options[0];
      left.delete(s);
      const n = reconnect(next, g, s);
      if (n) delete s.missing;
      count += n;
    }
    settle(next);
    return { book: next, count, thumbs: [] };
  }
  const draft = attach();
  if (!draft.count) return sayKey('noImages');
  let first = true;
  await saveDraft(book, () => {
    if (!first) return attach();
    first = false;
    return draft;
  });
  emit('books');
}
export async function choose(kind: PickKind | 'pack'): Promise<AddItem[]> {
  if (kind === 'folder' ? files.canPickHandles : files.canPickFiles) {
    const picked =
      kind === 'folder'
        ? await files.pickFolder()
        : await files.pickFiles({
            multiple: true,
            types: [
              kind === 'pack'
                ? { description: t('packTypes'), accept: { 'application/zip': PICK_TYPES['application/zip'] } }
                : { description: t('imageTypes'), accept: PICK_TYPES },
            ],
          });
    return picked && 'handles' in picked ? picked.handles.map(fromHandle) : [];
  }
  return fromFiles(await input(kind === 'folder' ? kind : 'file'));
}
