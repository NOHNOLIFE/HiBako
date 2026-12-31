import type { Release } from '../types/news.ts';

export const RELEASES: readonly Release[] = [
  {
    v: '2.3.1',
    date: '2026-12-31',
    level: 'silent',
    body: {
      en: '- For people coming from MangaView: the notice about the move no longer covers the install button, and you can close it.',
      zh: '- 从旧版 MangaView 过来时，搬迁提示不再挡住安装按钮，并且可以手动关闭。',
      ja: '- 旧版 MangaView から移ってきたときのお知らせが、インストールボタンに重ならなくなり、閉じられるようになりました。',
      ko: '- 이전 MangaView에서 넘어왔을 때 나오는 안내가 설치 버튼을 가리지 않으며, 직접 닫을 수 있습니다.',
    },
  },
];
