import type { Ctx } from '../types/ctx.ts';
import type { Book, DocKind, Page } from '../types/model.ts';
import type { DocInput } from '../types/doc.ts';
export { restoreProgress as unstashPos } from '../reader/progress.ts';
import { accessRefs } from '../core/docreader.ts';
import { requestAccess } from '../core/handles.ts';
import { t, fmt } from '../core/locale.ts';
import { make } from '../ui/dom.ts';

const MB = 1 << 20,
  TEXT_MAX = 64 * MB,
  EXTRACT_MAX = 256 * MB;

export class TooLarge extends Error {}

export async function readDoc(
  ctx: Pick<Ctx, 'resolver'>,
  book: Book,
  page: Page,
  kind: DocKind,
  signal: AbortSignal,
): Promise<DocInput> {
  const raw = await ctx.resolver.openRaw(book, page);
  signal.throwIfAborted();
  if (kind !== 'pdf' && raw.size > TEXT_MAX) throw new TooLarge();
  if (raw.blob) return { name: raw.name, blob: raw.blob };
  if (raw.size > EXTRACT_MAX) throw new TooLarge();
  const stream = raw.stream().pipeThrough(new TransformStream(), { signal });
  return { name: raw.name, blob: await new Response(stream).blob() };
}

export async function grantAccess(book: Book, page: Page): Promise<void> {
  for (const ref of accessRefs(book, page)) await requestAccess(ref);
}

export function askPassword(
  parent: HTMLElement,
  name: string,
  wrong: boolean,
  signal: AbortSignal,
): Promise<string | null> {
  if (signal.aborted) return Promise.resolve(null);
  const dialog = make('dialog', 'confirm-box pack-pass dr-pass'),
    form = make('form'),
    text = make('p', 'cf-text', fmt('drPassText', { name })),
    input = make('input'),
    actions = make('div', 'cf-actions'),
    no = make('button', 'cf-cancel', t('cancel')),
    ok = make('button', 'cf-ok primary', t('confirmOk'));
  input.type = 'password';
  input.autocomplete = 'off';
  input.setAttribute('aria-label', t('packPassTitle'));
  ok.type = 'submit';
  actions.append(no, ok);
  form.append(text, input, ...(wrong ? [make('p', 'pp-wrong', t('packPassWrong'))] : []), actions);
  dialog.append(form);
  dialog.setAttribute('aria-label', t('packPassTitle'));
  parent.append(dialog);
  return new Promise((resolve) => {
    let value: string | null = null;
    const abort = (): void => dialog.close();
    form.onsubmit = (e) => {
      e.preventDefault();
      value = input.value;
      dialog.close();
    };
    no.onclick = () => dialog.close();
    dialog.addEventListener('close', () => {
      signal.removeEventListener('abort', abort);
      dialog.remove();
      resolve(value);
    });
    signal.addEventListener('abort', abort);
    dialog.showModal();
    input.focus();
  });
}
