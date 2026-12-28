import type { Release } from '../types/news.ts';

export const RELEASES: readonly Release[] = [
  {
    v: '2.2.41',
    date: '2026-12-28',
    level: 'silent',
    body: {
      en: '- Fixed an "Updated" message that could appear the second time you opened HiBako, even though nothing had changed.',
      zh: '- 修复第二次打开时可能误弹「已更新到」的提示。',
      ja: '- 2 回目に開いたとき、更新していないのに「更新しました」と表示されることがある問題を修正しました。',
      ko: '- 두 번째로 열 때 바뀐 것이 없는데도 업데이트되었다는 알림이 나올 수 있던 문제를 고쳤습니다.',
    },
  },
  {
    v: '2.2.40',
    date: '2026-12-28',
    level: 'toast',
    body: {
      en: '- New guide: the button in Settings that listed keyboard and mouse controls now opens an animated guide on the web, showing how to do things with a mouse, touch or keyboard.\n- The library now shows whether each book is never opened, opened, in progress or finished, and you can filter by it.\n- Short items and ones you have finished now start from the beginning when you open them again.\n- An empty library now shows how to drop files in and offers an install button, replacing the welcome page.\n- The bottom bar now stays visible by default. You can still unpin it.\n- Dragging on audio that is not playing now scrolls the page instead of moving its position.\n- Anonymous statistics can now be turned off in Settings, where the info button lists exactly what is sent.\n- Once a week they now also include your total hours of use, rounded to half an hour. What you viewed is never sent.',
      zh: '- 全新的操作指南：设置里的「键鼠操作」换成了网页版动画指南，演示鼠标、触屏、键盘各怎么操作。\n- 书库会显示每本书没看过、看过、在看还是看完过，也可以按状态筛选。\n- 短内容和已经看完的内容，再次打开时从头开始。\n- 取消欢迎页：书库为空时直接演示怎么拖入文件，并提供安装按钮。\n- 底栏默认固定显示，仍可取消固定。\n- 没在播放的音频，在进度条上拖动改为滚动页面，避免误触。\n- 设置里新增「匿名统计」开关，可以随时关闭；旁边的提示写明了发送哪些内容。\n- 匿名统计新增每周一次的总使用时长（取整到半小时），不会发送你看了什么。',
      ja: '- 操作ガイドを一新しました。設定の「キーとマウス操作」の代わりに、マウス・タッチ・キーボードの操作をアニメーションで紹介する Web ページが開きます。\n- ライブラリに、未開封・開いただけ・途中・読了の状態を表示するようにしました。状態での絞り込みもできます。\n- 短いものと読み終えたものは、次に開くと最初から始まります。\n- ようこそ画面を廃止し、ライブラリが空のときはファイルの入れ方とインストールボタンを表示します。\n- 下のバーは初期設定で常に表示されます。固定は解除できます。\n- 再生していない音声の進捗バーをドラッグすると、位置の移動ではなくページのスクロールになります。\n- 設定に「匿名の統計」のスイッチを追加しました。いつでもオフにでき、送信する内容は横の説明で確認できます。\n- 匿名の統計に、週 1 回の合計利用時間（30 分単位）を追加しました。何を見たかは送信しません。',
      ko: '- 조작 안내를 새로 만들었습니다. 설정의 ‘키보드와 마우스’ 대신 마우스, 터치, 키보드 조작을 애니메이션으로 보여 주는 웹 페이지가 열립니다.\n- 서재에 안 봄, 열어 봄, 보는 중, 다 봄 상태가 표시되고 상태별로 필터링할 수 있습니다.\n- 짧은 항목과 다 본 항목은 다시 열면 처음부터 시작합니다.\n- 환영 화면을 없애고, 서재가 비어 있을 때 파일을 넣는 방법과 설치 버튼을 보여 줍니다.\n- 아래쪽 바가 기본으로 항상 표시됩니다. 고정은 해제할 수 있습니다.\n- 재생 중이 아닌 오디오의 진행 막대를 끌면 위치 이동 대신 페이지가 스크롤됩니다.\n- 설정에 ‘익명 통계’ 스위치를 추가했습니다. 언제든 끌 수 있고, 보내는 내용은 옆의 설명에서 확인할 수 있습니다.\n- 익명 통계에 주 1회 총 사용 시간(30분 단위)을 추가했습니다. 무엇을 봤는지는 보내지 않습니다.',
    },
  },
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
