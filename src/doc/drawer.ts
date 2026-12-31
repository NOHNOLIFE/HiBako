import type { Ctx } from '../types/ctx.ts';
import type { DocLeading } from '../types/prefs.ts';
import type { DocView } from './types.ts';
import type { KeyRow } from '../ui/keyrow.ts';
import type { Dropdown } from '../ui/dropdown.ts';
import { LEADING_KEYS, leadingOf } from '../core/docreader.ts';
import { docLabel } from '../core/model.ts';
import { ENCODINGS } from '../core/textdecode.ts';
import { t } from '../core/locale.ts';
import { cycle } from '../ui/cycle.ts';
import { iconAct, picker } from '../ui/form.ts';
import { fileCard } from '../reader/filecard.ts';
import { collectFile, collectPop } from '../marks/collect.ts';
import { docPick } from './menu.ts';

export interface DrawerCommands {
  encoding(value: string): void;
  leading(value: DocLeading): void;
  select(on: boolean): void;
}
export interface DrawerHost {
  doc: DocView;
  selecting(): boolean;
}

const LEAD: Record<DocLeading, { icon: string; label: string }> = {
  tight: { icon: 'lead-tight', label: 'drLeadTight' },
  normal: { icon: 'lead-normal', label: 'drLeadNormal' },
  loose: { icon: 'lead-loose', label: 'drLeadLoose' },
};

export function drawer(ctx: Ctx, { doc, selecting }: DrawerHost, cmd: DrawerCommands, keys: KeyRow): Dropdown {
  const noDoc = (): string | null => (doc.usable ? null : t('drNoOpen')),
    spaced = (): boolean => !!doc.page && docLabel(doc.page) === 'TXT';
  const { locate } = fileCard(
    ctx,
    {
      file: () => (doc.book && doc.page ? { book: doc.book, page: doc.page, kind: 'doc' } : null),
      extra() {
        const { count, size } = doc.facts;
        return count
          ? { key: 'fdPages', value: ctx.fmt('drPageCount', { n: count }) }
          : size != null
            ? { key: 'fdChars', value: size.toLocaleString() }
            : null;
      },
    },
    keys,
  );
  const pick = docPick(doc),
    collect = iconAct({
      icon: 'heart',
      label: () => t('collectFile'),
      click: () => void collectFile(ctx, pick),
      why: noDoc,
    });
  collectPop(ctx, collect.el, pick);
  const copy = iconAct({
    icon: 'text-select',
    label: () => t('drCopyText'),
    pressed: selecting,
    click: () => cmd.select(!selecting()),
    why: noDoc,
  });
  const leading = cycle<DocLeading>({
    id: 'leading',
    states: LEADING_KEYS.map((value) => ({ value, icon: LEAD[value].icon })),
    get: () => (spaced() ? leadingOf(ctx.get('docLeading')) : 'normal'),
    set: (v) => cmd.leading(v),
    label: (v) => t(LEAD[v].label),
    title: () => t('drLeading'),
    why: () => noDoc() ?? (spaced() ? null : t('drLeadingOff')),
    cls: 'cb-btn',
    popCls: 'cb-pop',
  });
  const encoding = picker(
    {
      label: () => t('drEncoding'),
      cls: 'dr-encoding',
      options: () => (doc.format === 'pdf' ? [] : ENCODINGS.map((v) => ({ value: v, label: v.toUpperCase() }))),
      get: () => doc.facts.encoding ?? '—',
      set: (v) => cmd.encoding(v),
      why: () => noDoc() ?? (doc.format === 'pdf' ? t('drEncodingOff') : null),
    },
    'cb-btn more-text',
  );
  keys.add({ id: 'collect', ...collect, mid: true });
  keys.add({ id: 'copyText', ...copy, tier: 2 });
  keys.add({ id: 'locate', ...locate, tier: 2 });
  keys.add({ id: 'leading', el: leading.button, pop: leading.pop, sync: leading.sync, tier: 2 });
  keys.add({ id: 'encoding', el: encoding.el, sync: encoding.sync, tier: 2 });
  return encoding.dropdown;
}
