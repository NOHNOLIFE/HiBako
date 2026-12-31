import type { FocusLook, ListLook, ListView, LookKey, RowView, TileMode } from '../types/prefs.ts';

export interface ViewLook {
  icon: string;
  label: string;
}

export const MODES: readonly TileMode[] = ['fit', 'fill', 'masonry'];
export const VIEWS: readonly ListView[] = [...MODES, 'mix', 'text'];
export const rowView = (v: ListView): RowView | null => (v === 'mix' || v === 'text' ? v : null);
export const VIEW_LOOK: Record<ListView, ViewLook> = {
  fit: { icon: 'view-fit', label: 'viewFit' },
  fill: { icon: 'view-fill', label: 'viewFill' },
  masonry: { icon: 'view-masonry', label: 'viewMasonry' },
  mix: { icon: 'view-mix', label: 'viewMix' },
  text: { icon: 'view-text', label: 'viewText' },
};
export const LOOKS: Record<LookKey, ListLook> = {
  lookReaderL: { view: 'fit', size: 'normal', one: false },
  lookReaderR: { view: 'fit', size: 'normal' },
  lookPlayerL: { view: 'fit', size: 'normal', one: false },
  lookPlayerR: { view: 'mix', size: 'normal' },
  lookTextL: { view: 'text', size: 'normal', one: true },
  lookTextR: { view: 'mix', size: 'normal', one: false },
  lookPdf: { view: 'masonry', size: 'normal' },
  lookLibrary: { view: 'fit', size: 'normal' },
};
export const FOCUS: { readonly [K in keyof FocusLook]: readonly FocusLook[K][] } = {
  edge: ['scale', 'crop'],
  bend: ['s', 'm', 'l'],
  dim: [0, 35, 55],
};
export const focusOf = ({ edge = 'scale', bend = 's', dim = 35 }: Partial<FocusLook>): FocusLook => ({
  edge,
  bend,
  dim,
});
export function lookOf(key: LookKey, v: unknown, views: readonly ListView[] = VIEWS): ListLook {
  const def = LOOKS[key],
    o = (v && typeof v === 'object' ? v : {}) as Partial<ListLook>;
  return {
    view: views.includes(o.view as ListView) ? o.view! : def.view,
    size: o.size === 'compact' ? 'compact' : 'normal',
    ...(o.focus === true && { focus: true }),
    ...Object.fromEntries(
      Object.entries(FOCUS).flatMap(([k, all]) => {
        const v = o[k as keyof FocusLook];
        return (all as readonly unknown[]).includes(v) ? [[k, v]] : [];
      }),
    ),
    ...(def.one === undefined ? {} : { one: typeof o.one === 'boolean' ? o.one : def.one }),
  };
}
