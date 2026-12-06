import type { Page } from '../types/model.ts';

export const live = new WeakMap<Page, File>(),
  pbfLive = new WeakMap<Page, File>(),
  subLive = new WeakMap<Page, Map<string, File>>();
