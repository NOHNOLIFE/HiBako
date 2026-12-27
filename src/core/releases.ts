import type { Release } from '../types/news.ts';

export const RELEASES: readonly Release[] = [
  {
    v: '2.2.39',
    date: '2026-12-28',
    level: 'silent',
    body: {
      en: '- Switching away from a book that starts with a video no longer grabs its picture in the background during playback.\n- HiBako now counts anonymous visits (such as country, browser and app version) to learn how many people use it. Your files, titles and reading history are never sent.',
      zh: '- 播放时切走以视频开头的书，不再在后台继续截取它的画面。\n- 新增匿名访问统计（如国家、浏览器、应用版本），用来了解有多少人在用。不会发送你的文件、书名和阅读记录。',
      ja: '- 動画で始まる本から切り替えたあと、再生中に裏で画面を取り込み続けることがなくなりました。\n- 利用者数を把握するため、匿名のアクセス統計（国、ブラウザ、アプリのバージョンなど）を追加しました。ファイル、書名、閲覧履歴は送信しません。',
      ko: '- 동영상으로 시작하는 책에서 다른 책으로 옮긴 뒤 재생 중에 뒤에서 화면을 계속 가져오지 않습니다.\n- 이용자 수를 파악하기 위해 익명 방문 통계(국가, 브라우저, 앱 버전 등)를 추가했습니다. 파일, 책 제목, 읽은 기록은 보내지 않습니다.',
    },
  },
];
