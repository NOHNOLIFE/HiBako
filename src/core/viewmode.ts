import type { ListLook, ListView, LookKey, RowView, TileMode } from '../types/prefs.ts';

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
  lookReaderL: { view: 'fit', one: false },
  lookReaderR: { view: 'fit' },
  lookPlayerL: { view: 'mix', one: false },
  lookPlayerR: { view: 'mix' },
  lookTextL: { view: 'text', one: true },
  lookTextR: { view: 'text', one: false },
  lookPdf: { view: 'masonry' },
  lookLibrary: { view: 'fill', size: 'normal' },
};
export function lookOf(key: LookKey, v: unknown, views: readonly ListView[] = VIEWS): ListLook {
  const def = LOOKS[key],
    o = (v && typeof v === 'object' ? v : {}) as Partial<ListLook>;
  return {
    view: views.includes(o.view as ListView) ? o.view! : def.view,
    ...(def.size === undefined ? {} : { size: o.size === 'compact' || o.size === 'normal' ? o.size : def.size }),
    ...(def.one === undefined ? {} : { one: typeof o.one === 'boolean' ? o.one : def.one }),
  };
}
