import type { Release } from '../types/news.ts';

export const RELEASES: readonly Release[] = [
  {
    v: '2.3.2',
    date: '2027-01-01',
    level: 'toast',
    body: {
      en: '- HiBako is now open source under the AGPL-3.0 license. The full code is on [GitHub](https://github.com/NOHNOLIFE/HiBako).',
      zh: '- HiBako 正式开源，采用 AGPL-3.0 协议，完整代码见 [GitHub](https://github.com/NOHNOLIFE/HiBako)。',
      ja: '- HiBako をオープンソース化しました。ライセンスは AGPL-3.0 で、コードはすべて [GitHub](https://github.com/NOHNOLIFE/HiBako) で公開しています。',
      ko: '- HiBako가 오픈 소스가 되었습니다. 라이선스는 AGPL-3.0이며 전체 코드는 [GitHub](https://github.com/NOHNOLIFE/HiBako)에 있습니다.',
    },
  },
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
