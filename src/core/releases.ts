import type { Release } from '../types/news.ts';

export const RELEASES: readonly Release[] = [
  {
    v: '2.3.3',
    date: '2027-01-02',
    level: 'toast',
    body: {
      en: '- Masonry view no longer keeps jumping while many images and videos are loading.\n- Portrait videos now show in their own shape in Masonry view instead of being cropped to landscape.\n- Buttons in the bottom bars line up, and narrow windows are laid out more neatly.\n- In the library filters, rating now comes before page count.',
      zh: '- 瀑布流下大量图片、视频陆续加载时，画面不再一直跳动。\n- 瀑布流里的竖屏视频按原比例显示，不再被裁成横屏。\n- 底栏两行按键上下对齐，窄窗口下的排布更整齐。\n- 书库筛选里，评分移到页数前面。',
      ja: '- メイソンリー表示で、大量の画像や動画の読み込み中に画面が動き続けなくなりました。\n- メイソンリー表示の縦長動画が、横長に切り取られず元の比率で表示されます。\n- 下部バーのボタンが上下でそろい、狭いウィンドウでの配置も整いました。\n- ライブラリの絞り込みで、評価がページ数の前に来ました。',
      ko: '- 메이슨리 보기에서 많은 이미지와 동영상을 불러오는 동안 화면이 계속 움직이지 않습니다.\n- 메이슨리 보기의 세로 동영상이 가로로 잘리지 않고 원래 비율로 표시됩니다.\n- 하단 바의 버튼이 위아래로 정렬되고, 좁은 창에서의 배치도 정돈되었습니다.\n- 서재 필터에서 평점이 페이지 수보다 앞에 옵니다.',
    },
  },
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
