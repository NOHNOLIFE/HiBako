import type { Lang } from './prefs.ts';

export type NewsLevel = 'silent' | 'toast' | 'modal';
export type Words = Partial<Record<Lang, string>>;

export interface Release {
  v: string;
  date: string;
  level?: NewsLevel;
  body: Words & { en: string; zh: string };
}

export interface NoticeShow {
  at: 'start' | 'shelf' | 'idle';
  rest?: number;
  max: number;
  gap: number;
}

export interface Notice {
  id: string;
  type: 'notice' | 'promo';
  level: NewsLevel;
  from: number;
  until: number | null;
  min: string | null;
  max: string | null;
  title: Words;
  body: Words;
  show: NoticeShow;
}

export interface Feed {
  min: string | null;
  items: Notice[];
}

export interface NewsState {
  seen: string | null;
  read: string | null;
  shown: Record<string, { n: number; t: number }>;
  done: string[];
  wait: number | null;
  guide: boolean;
  build: string | null;
  at: number;
  feed: Feed;
}
