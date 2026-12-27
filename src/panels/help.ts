import { extend } from '../core/lang.ts';
import type { Ctx } from '../types/ctx.ts';
extend({
  hkTipPages: [
    'Switch pages left to right: shelf, reading, player, text reader\nShift: right to left',
    '从左往右轮换书架、阅读、播放器、文本阅读器\nShift 从右往左',
    '本棚・閲覧・プレーヤー・テキストリーダーを左から右へ切替\nShift で右から左へ',
    '책장·읽기·플레이어·텍스트 리더를 왼쪽부터 전환\nShift: 반대로',
  ],
  hkTipViews: [
    'Switch full-screen views left to right: shelf, bookmarks, preview\nShift: right to left',
    '从左往右轮换书架、全屏书签、全屏预览\nShift 从右往左',
    '本棚・全画面しおり・全画面プレビューを左から右へ切替\nShift で右から左へ',
    '책장·전체 화면 책갈피·미리보기를 왼쪽부터 전환\nShift: 반대로',
  ],
  hkLeft: ['Left hand', '左手', '左手', '왼손'],
  hkRight: ['Right hand', '右手', '右手', '오른손'],
  hkMouse: ['Mouse', '鼠标', 'マウス', '마우스'],
  hkHint: ['Hover a key to see what it does', '悬停按键查看功能', 'キーに重ねると説明を表示', '키에 올리면 설명 표시'],
  hkCatNav: ['Scroll & books', '滚动与切书', 'スクロール・本', '스크롤·책'],
  hkCatMedia: ['Media', '媒体', 'メディア', '미디어'],
  hkCatView: ['Panels', '界面', 'パネル', '패널'],
  hkCatDel: ['Delete', '删除', '削除', '삭제'],
  hkClick: ['Click', '点击', 'クリック', '클릭'],
  hkRightClick: ['Right-click', '右键', '右クリック', '우클릭'],
  hkSpace: ['Space', '空格', 'スペース', '스페이스'],
  hkTipEsc: [
    'Hide bars & floating panels\nTap 4× for Quick Hide',
    '收起顶栏、底栏、浮动侧栏\n连按 4 次快速隐藏',
    'バーや浮いたパネルを隠す\n4回連続押しでクイック非表示',
    '도구·패널 숨기기\n4번 연속 누르면 빠른 숨기기',
  ],
  hkTipUp: [
    'Up\nShift: previous screen\n*Hold* at start: previous book',
    '向上\nShift 上一屏\n书首*长按*上一本',
    '上へ\nShift で前の画面\n先頭で*長押し*して前の本',
    '위로\nShift: 이전 화면\n처음에서 *길게*: 이전 책',
  ],
  hkTipDown: [
    'Down\nShift: next screen\n*Hold* at end: next book',
    '向下\nShift 下一屏\n书尾*长按*下一本',
    '下へ\nShift で次の画面\n末尾で*長押し*して次の本',
    '아래로\nShift: 다음 화면\n끝에서 *길게*: 다음 책',
  ],
  hkTipSpace: [
    'Media: play / pause\nImages: auto-scroll\nDocuments: open\nShift: auto-scroll',
    '媒体：播放 / 暂停\n图片：自动滚动\n文档：打开阅读\nShift 自动滚动',
    'メディア：再生 / 一時停止\n画像：自動スクロール\n文書：開く\nShift で自動スクロール',
    '미디어: 재생 / 일시 정지\n이미지: 자동 스크롤\n문서: 열기\nShift: 자동 스크롤',
  ],
  hkTipBack: [
    'Back\n*Hold*: repeat / rewind media\nShift: within image',
    '向左或后退\n*长按*连翻 / 快退媒体\nShift 图内向前翻',
    '左・戻る\n*長押し*で連続／メディアは巻き戻し\nShift で画像内',
    '이전\n*길게*: 연속 / 미디어 되감기\nShift: 이미지 내',
  ],
  hkTipFwd: [
    'Next\n*Hold*: repeat / fast-forward media\nShift: within image',
    '向右或前进\n*长按*连翻 / 快进媒体\nShift 图内向后翻',
    '右・進む\n*長押し*で連続／メディアは早送り\nShift で画像内',
    '다음\n*길게*: 연속 / 미디어 빨리 감기\nShift: 이미지 내',
  ],
  hkTipVolDown: ['Volume down', '音量减', '音量を下げる', '볼륨 낮추기'],
  hkTipVolUp: ['Volume up', '音量加', '音量を上げる', '볼륨 높이기'],
  hkTipMark: [
    'Next bookmark\n*Hold*: add\nShift: reverse / add a range',
    '跳转书签\n*长按*添加书签\nShift 反向 / 范围收藏',
    '次のしおり\n*長押し*で追加\nShift で逆方向／範囲を追加',
    '다음 책갈피\n*길게*: 추가\nShift: 반대로 / 범위 추가',
  ],
  hkTipShift: [
    'W / S: whole screens\nA / D: within image (hold to repeat)\nF, \\: reverse\nSpace, Enter: auto-scroll',
    'W / S 整屏\nA / D 图内（可连翻）\nF、\\ 反向\n空格、Enter 自动滚动',
    'W / S：画面\nA / D：画像内（連続可）\nF・\\：逆方向\nSpace・Enter：自動スクロール',
    'W / S: 화면\nA / D: 이미지 내 (연속 가능)\nF·\\: 반대로\nSpace·Enter: 자동 스크롤',
  ],
  hkTipStart: [
    'Start of book\nAgain: previous book',
    '书首\n再按上一本',
    '先頭へ\nもう一度で前の本',
    '처음으로\n한 번 더: 이전 책',
  ],
  hkTipEnd: [
    'End of book\nAgain: next book',
    '书尾\n再按下一本',
    '末尾へ\nもう一度で次の本',
    '끝으로\n한 번 더: 다음 책',
  ],
  hkTipDelete: [
    "Delete this book's record (files kept)",
    '删除本书记录（不删原文件）',
    'この本の記録を削除（元のファイルは残す）',
    '이 책 기록 삭제 (원본 파일 유지)',
  ],
  hkMouseL: [
    'Turn screens (left / right half), cover or video: play / pause, drag: scroll (in player: seek), hold while playing or auto-scrolling: speed up',
    '翻屏（左 / 右半屏），点封面、视频播放 / 暂停，拖动滚动（播放器中横向拖动定位），播放或自动滚动时按住加速',
    '画面送り（左／右半分）、カバー・動画は再生／一時停止、ドラッグでスクロール（プレーヤーの横ドラッグで再生位置を移動）、再生中・自動スクロール中の長押しで加速',
    '화면 넘기기 (왼쪽 / 오른쪽 절반), 표지·동영상: 재생 / 일시 정지, 드래그: 스크롤 (플레이어에서 가로 드래그: 위치 이동), 재생·자동 스크롤 중 길게 누르기: 가속',
  ],
  hkMouseW: [
    'Turn screens or scroll, middle click: auto-scroll (media / books / shelves: new window)',
    '翻屏或滚动，中键自动滚动（媒体 / 书 / 书架：新窗口打开）',
    '画面送り・スクロール、中クリックで自動スクロール（メディア・本・本棚：新しいウィンドウ）',
    '화면 넘기기·스크롤, 가운데 클릭: 자동 스크롤 (미디어·책·책장: 새 창)',
  ],
  hkMouseR: [
    'Bookmark and collect panel; drag in player: previous / next subtitle',
    '书签与收藏面板，播放器中横向拖动跳到上 / 下一条字幕',
    'しおりとコレクションのパネル、プレーヤーの横ドラッグで前／次の字幕へ',
    '책갈피 및 컬렉션 패널, 플레이어에서 가로 드래그: 이전 / 다음 자막',
  ],
  hkThumbBar: ['Content preview', '内容预览', '内容プレビュー', '콘텐츠 미리보기'],
  hkHalfL: ['Previous screen', '上一屏', '前の画面', '이전 화면'],
  hkHalfR: ['Next screen', '下一屏', '次の画面', '다음 화면'],
  hkTipTop: [
    'Hover the top edge for tools\nTouch, or with edge gestures on: click for tools, drag sideways to switch pages',
    '顶缘悬停开顶栏\n触屏，或开启边缘手势后：点按开顶栏，横拖切页面',
    '上端にホバーでツール\nタッチ、または端のジェスチャーがオンのとき：クリックでツール、横ドラッグでページ切替',
    '위쪽 가장자리에 마우스를 올리면 도구 표시\n터치 또는 가장자리 제스처를 켠 경우: 클릭으로 도구 표시, 좌우로 끌어 페이지 전환',
  ],
  hkTipBottom: [
    'Hover the bottom edge for controls\nTouch, or with edge gestures on: click for controls, drag left / right for later / earlier books',
    '底缘悬停开底栏\n触屏，或开启边缘手势后：点按开底栏，左 / 右拖选后 / 前面的书',
    '下端にホバーで操作バー\nタッチ、または端のジェスチャーがオンのとき：クリックで操作バー、左／右ドラッグで次／前の本を選択',
    '아래쪽 가장자리에 마우스를 올리면 조작 바 표시\n터치 또는 가장자리 제스처를 켠 경우: 클릭으로 조작 바 표시, 왼쪽 / 오른쪽으로 끌어 다음 / 이전 책 선택',
  ],
  hkTipLeft: [
    'Hover the left edge for bookmarks\nDrag right for full screen\nTouch, or with edge gestures on: click for bookmarks, drag up or down to choose one',
    '左缘悬停开书签栏\n右拖进全屏\n触屏，或开启边缘手势后：点按开书签栏，上下拖选书签',
    '左端にホバーでしおり\n右ドラッグで全画面\nタッチ、または端のジェスチャーがオンのとき：クリックでしおり、上下ドラッグで選択',
    '왼쪽 가장자리에 마우스를 올리면 책갈피 표시\n오른쪽으로 끌어 전체 화면\n터치 또는 가장자리 제스처를 켠 경우: 클릭으로 책갈피 표시, 위아래로 끌어 선택',
  ],
  hkTipRight: [
    'Hover the right edge for content preview\nDrag left for full screen\nTouch, or with edge gestures on: click for content preview, drag up or down to choose a file',
    '右缘悬停开内容预览\n左拖进全屏\n触屏，或开启边缘手势后：点按开内容预览，上下拖选文件',
    '右端にホバーで内容プレビュー\n左ドラッグで全画面\nタッチ、または端のジェスチャーがオンのとき：クリックで内容プレビュー、上下ドラッグでファイルを選択',
    '오른쪽 가장자리에 마우스를 올리면 콘텐츠 미리보기 표시\n왼쪽으로 끌어 전체 화면\n터치 또는 가장자리 제스처를 켠 경우: 클릭으로 콘텐츠 미리보기 표시, 위아래로 끌어 파일 선택',
  ],
  hkMoreOverview: [
    'In full-screen views: choose, Space / Enter: jump',
    '全屏界面内：选择，空格 / Enter 跳转',
    '全画面内：選択、Space / Enter で移動',
    '전체 화면에서: 선택, Space / Enter: 이동',
  ],
  hkMoreSearch: [
    'Shelf, full-screen views: search',
    '书库、全屏界面：搜索',
    '本棚・全画面：検索',
    '책장, 전체 화면: 검색',
  ],
  hkMoreShelf: [
    'Shelf: choose a book, Enter: read, Delete: delete record',
    '书库：选书，Enter 阅读，Delete 删除记录',
    '本棚：本を選ぶ、Enter で読む、Delete で記録を削除',
    '책장: 책 선택, Enter: 읽기, Delete: 기록 삭제',
  ],
  hkMorePick: [
    'Lists: start selecting (then just click) / select a run; hold an item and drag to reorder',
    '各列表：进入多选（之后点按即可勾选）/ 连选；按住一项拖动可排序',
    '各リスト：複数選択を開始（以後はクリックで選択）/ 範囲選択、長押ししてドラッグで並べ替え',
    '목록: 다중 선택 시작(이후 클릭으로 선택) / 범위 선택, 길게 눌러 끌면 순서 변경',
  ],
  hkMoreNav: [
    'Back / forward (mouse side buttons too)',
    '后退 / 前进（鼠标侧键同）',
    '戻る / 進む（マウスのサイドボタンも同じ）',
    '뒤로 / 앞으로 (마우스 측면 버튼도 동일)',
  ],
  hkTipRate: [
    'Rate the book\nA / D: by 1\nW / S: by 0.5\n1–0: set directly',
    '给作品评分\nA / D 每次 1 分\nW / S 每次 0.5 分\n数字键直接评',
    '本を評価\nA / D で 1 点\nW / S で 0.5 点\n数字キーで直接',
    '책 평점\nA / D: 1점\nW / S: 0.5점\n숫자 키: 바로 지정',
  ],
  hkMoreNewWin: [
    'Open in a new window (middle click too); Ctrl+middle: clone window',
    '在新窗口打开（中键同）；Ctrl+中键复制当前窗口',
    '新しいウィンドウで開く（中クリック同）；Ctrl+中クリックで複製',
    '새 창에서 열기 (가운데 클릭 동일); Ctrl+가운데 클릭: 창 복제',
  ],
  hkDrEsc: [
    'Hide bars & floating panels, stop auto-scroll\nTap 4× for Quick Hide',
    '收起顶栏、底栏、浮动侧栏，停止自动滚动\n连按 4 次快速隐藏',
    'バーや浮いたパネルを隠し、自動スクロールを停止\n4回連続押しでクイック非表示',
    '도구·패널 숨기기, 자동 스크롤 정지\n4번 연속 누르면 빠른 숨기기',
  ],
  hkDrBack: [
    'Previous screen\n*Hold* to repeat',
    '上一屏\n*长按*连翻',
    '前の画面\n*長押し*で連続送り',
    '이전 화면\n*길게*: 연속 넘기기',
  ],
  hkDrFwd: [
    'Next screen\n*Hold* to repeat',
    '下一屏\n*长按*连翻',
    '次の画面\n*長押し*で連続送り',
    '다음 화면\n*길게*: 연속 넘기기',
  ],
  hkDrUp: [
    'Scroll up\n*Hold* at start: previous document\nShift: previous document',
    '向上滚动\n文首*长按*上个文档\nShift 上个文档',
    '上へスクロール\n先頭で*長押し*して前の文書\nShift で前の文書',
    '위로 스크롤\n처음에서 *길게*: 이전 문서\nShift: 이전 문서',
  ],
  hkDrDown: [
    'Scroll down\n*Hold* at end: next document\nShift: next document',
    '向下滚动\n文末*长按*下个文档\nShift 下个文档',
    '下へスクロール\n末尾で*長押し*して次の文書\nShift で次の文書',
    '아래로 스크롤\n끝에서 *길게*: 다음 문서\nShift: 다음 문서',
  ],
  hkDrSpace: [
    'Start / stop auto-scroll',
    '开始 / 停止自动滚动',
    '自動スクロールの開始 / 停止',
    '자동 스크롤 시작 / 정지',
  ],
  hkDrHome: ['Start of the document', '文档开头', '文書の先頭', '문서 처음'],
  hkDrEnd: ['End of the document', '文档结尾', '文書の末尾', '문서 끝'],
  hkDrMark: [
    'Next bookmark\n*Hold*: add\nShift: previous',
    '跳转书签\n*长按*添加书签\nShift 反向',
    '次のしおり\n*長押し*で追加\nShift で逆方向',
    '다음 책갈피\n*길게*: 추가\nShift: 반대로',
  ],
  hkDrViews: [
    'PDF only: switch shelf, bookmarks, page preview left to right\nShift: right to left',
    '仅 PDF：从左往右轮换书架、全屏书签、全屏预览\nShift 从右往左',
    'PDF のみ：本棚・全画面しおり・全画面プレビューを左から右へ切替\nShift で右から左へ',
    'PDF만: 책장·전체 화면 책갈피·미리보기를 왼쪽부터 전환\nShift: 반대로',
  ],
  hkDrShift: [
    'W S ↑ ↓: switch documents\nF, \\: reverse',
    '配合 W S ↑ ↓ 切换文档\nF、\\ 反向',
    'W S ↑ ↓ で文書の切替\nF・\\ で逆方向',
    'W S ↑ ↓: 문서 전환\nF·\\: 반대로',
  ],
  hkDrCopy: [
    'Copy the selected text (turn on "Select text" in the right-click menu first)',
    '复制选中的文字（先在右键菜单开启「选择文字」）',
    '選択した文字をコピー（右クリックメニューで「文字を選択」をオンに）',
    '선택한 글자 복사 (오른쪽 클릭 메뉴에서 「텍스트 선택」을 먼저 켜기)',
  ],
  hkDrMouseL: [
    'Turn screens (left / right half), drag: scroll',
    '翻屏（左 / 右半屏），拖动滚动',
    '画面送り（左／右半分）、ドラッグでスクロール',
    '화면 넘기기 (왼쪽 / 오른쪽 절반), 드래그: 스크롤',
  ],
  hkDrMouseW: ['Scroll', '滚动', 'スクロール', '스크롤'],
  hkDrMouseR: [
    'Bookmark, collect and text selection panel',
    '书签、收藏与选择文字面板',
    'しおり・コレクション・文字選択のパネル',
    '책갈피, 컬렉션, 텍스트 선택 패널',
  ],
  hkDrSideBar: ['File list', '文件列表', 'ファイル一覧', '파일 목록'],
  hkDrTipRight: [
    'Hover the right edge for files and content preview\nDrag left for full-screen PDF preview\nTouch, or with edge gestures on: click for files, drag up or down to choose one',
    '右缘悬停开文件列表与内容预览\n左拖进 PDF 全屏预览\n触屏，或开启边缘手势后：点按开文件列表，上下拖选文件',
    '右端にホバーでファイル一覧と内容プレビュー\n左ドラッグで PDF の全画面プレビュー\nタッチ、または端のジェスチャーがオンのとき：クリックで一覧、上下ドラッグでファイルを選択',
    '오른쪽 가장자리에 마우스를 올리면 파일 목록과 콘텐츠 미리보기\n왼쪽으로 끌면 PDF 전체 화면 미리보기\n터치 또는 가장자리 제스처를 켠 경우: 클릭으로 목록 표시, 위아래로 끌어 파일 선택',
  ],
  hkTouch: [
    'Edge drags: move away from the edge before letting go to cancel. Touch: hold a button or list item to see its tip, menu or buttons, and nothing runs when you let go; tap to run it. A two-finger tap is a right-click: it selects in lists and opens the bookmark and collect panel in the page, even during playback. When controlling this PC from a phone or tablet, choose touch mode in the remote app, not mouse mode. If everything looks too small, zoom in from the ⋮ menu of the window (… in Edge); on a virtual display, you can raise its scale in Windows display settings instead.',
    '沿边拖动时，拖离边缘再松手即取消。触屏按住按钮或列表项可看说明、菜单与操作键，松手不执行，点一下才执行。双指点一下等于右键：列表里是多选，画面上打开书签与收藏面板，播放中也可以。用手机、平板远程操作本机时，请在远程软件里选触摸模式，不要用鼠标模式。界面太小时，用窗口右上角 ⋮ 菜单（Edge 为 …）里的缩放放大；虚拟屏也可以在 Windows 显示设置里调高那块屏的缩放。',
    '端のドラッグは、端から離してから指を上げると取り消せます。タッチではボタンやリスト項目を押し続けると説明・メニュー・操作ボタンを表示し、指を離しても実行しません。実行はタップで行います。2 本指のタップは右クリックと同じで、リストでは選択、画面では再生中でもしおりとコレクションのパネルを開きます。スマホやタブレットからリモート操作するときは、リモートアプリでマウスモードではなくタッチモードを選んでください。画面が小さすぎるときは、ウィンドウの ⋮ メニュー（Edge は …）のズームで拡大できます。仮想ディスプレイなら、Windows のディスプレイ設定でその画面の拡大率を上げる方法もあります。',
    '가장자리에서 끌 때는 가장자리에서 멀어진 뒤 놓으면 취소됩니다. 터치에서는 버튼이나 목록 항목을 누르고 있으면 설명, 메뉴, 조작 버튼이 표시되고 손을 떼도 실행되지 않습니다. 실행하려면 탭하세요. 두 손가락 탭은 오른쪽 클릭과 같아 목록에서는 선택하고, 화면에서는 재생 중에도 책갈피 및 컬렉션 패널을 엽니다. 휴대폰이나 태블릿으로 원격 조작할 때는 원격 앱에서 마우스 모드가 아닌 터치 모드를 선택하세요. 화면이 너무 작으면 창의 ⋮ 메뉴(Edge는 …)에 있는 확대/축소로 키우세요. 가상 디스플레이라면 Windows 디스플레이 설정에서 해당 화면의 배율을 높여도 됩니다.',
  ],
  hkDocs: [
    'PDF, text and Markdown open in the text reader. Its file list sets the previous and next documents. Add books to it from the shelf.',
    'PDF、纯文本和 Markdown 在文本阅读器中打开；右栏的文件列表决定上一个和下一个文档，可从书架添加。',
    'PDF・テキスト・Markdown はテキストリーダーで開きます。ファイル一覧が前後の文書を決め、本棚から追加できます。',
    'PDF, 텍스트, Markdown은 텍스트 리더에서 열립니다. 파일 목록이 이전과 다음 문서를 정하며 책장에서 추가할 수 있습니다.',
  ],
});

type CatId = 'nav' | 'media' | 'mark' | 'view' | 'del';
type RowId = 'fn' | 'num' | 'tab' | 'caps' | 'shift' | 'ctrl';
type KeyCell = [id: string | null, width: number];
interface KeyDef {
  tip: string;
  cat?: CatId;
  hold?: boolean;
  shift?: boolean;
  mod?: boolean;
}
interface Zone {
  id: string;
  title: string;
  rows: Array<RowId | null>;
  from: number;
  to: number;
}
const row = (s: string): KeyCell[] => s.split(' ').map((k): KeyCell => [k, 1]);
export const ROWS: Record<RowId, KeyCell[]> = {
  fn: [['Esc', 1], [null, 1], ...row('F1 F2 F3 F4'), [null, 0.5], ...row('F5 F6 F7 F8')],
  num: [...row('` 1 2 3 4 5 6 7 8 9 0 - ='), ['Backspace', 2], [null, 0.25], ...row('Insert Home PageUp')],
  tab: [['Tab', 1.5], ...row('Q W E R T Y U I O P [ ]'), ['\\', 1.5], [null, 0.25], ...row('Delete End PageDown')],
  caps: [['CapsLock', 1.75], ...row("A S D F G H J K L ; '"), ['Enter', 2.25]],
  shift: [['ShiftLeft', 2.25], ...row('Z X C V B N M , . /'), ['ShiftRight', 2.75], [null, 1.25], ['ArrowUp', 1]],
  ctrl: [
    ['ControlLeft', 1.25],
    ['MetaLeft', 1.25],
    ['AltLeft', 1.25],
    ['Space', 6.25],
    ['AltRight', 1.25],
    ['Fn', 1.25],
    ['ContextMenu', 1.25],
    ['ControlRight', 1.25],
    [null, 0.25],
    ...row('ArrowLeft ArrowDown ArrowRight'),
  ],
};
export const ZONES: Zone[] = [
  { id: 'left', title: 'hkLeft', rows: ['fn', null, 'tab', 'caps', 'shift', 'ctrl'], from: 0, to: 8 },
  { id: 'right', title: 'hkRight', rows: ['num', 'tab', 'caps', 'shift', 'ctrl'], from: 10.5, to: 18.25 },
];
export const CATS: Array<{ id: CatId; name: string }> = [
  { id: 'nav', name: 'hkCatNav' },
  { id: 'media', name: 'hkCatMedia' },
  { id: 'mark', name: 'bookmarks' },
  { id: 'view', name: 'hkCatView' },
  { id: 'del', name: 'hkCatDel' },
];
const up: KeyDef = { tip: 'hkTipUp', cat: 'nav', hold: true, shift: true },
  down: KeyDef = { tip: 'hkTipDown', cat: 'nav', hold: true, shift: true },
  back: KeyDef = { tip: 'hkTipBack', cat: 'nav', hold: true, shift: true },
  fwd: KeyDef = { tip: 'hkTipFwd', cat: 'nav', hold: true, shift: true },
  mark: KeyDef = { tip: 'hkTipMark', cat: 'mark', hold: true, shift: true },
  rev: KeyDef = { tip: 'hkTipShift', mod: true },
  volDown: KeyDef = { tip: 'hkTipVolDown', cat: 'media' },
  volUp: KeyDef = { tip: 'hkTipVolUp', cat: 'media' },
  space: KeyDef = { tip: 'hkTipSpace', cat: 'media', shift: true };
const pages: KeyDef = { tip: 'hkTipPages', cat: 'view', shift: true },
  views: KeyDef = { tip: 'hkTipViews', cat: 'view', shift: true };
export const KEYS: Record<string, KeyDef> = {
  Esc: { tip: 'hkTipEsc', cat: 'view' },
  W: up,
  S: down,
  A: back,
  D: fwd,
  F: mark,
  Z: pages,
  X: views,
  V: { tip: 'hkTipRate', cat: 'view' },
  Q: volDown,
  E: volUp,
  ShiftLeft: rev,
  Space: space,
  ';': volDown,
  "'": volUp,
  '\\': mark,
  Enter: space,
  ShiftRight: rev,
  '[': pages,
  ']': views,
  Home: { tip: 'hkTipStart', cat: 'nav' },
  End: { tip: 'hkTipEnd', cat: 'nav' },
  PageUp: { tip: 'hkHalfL', cat: 'nav' },
  PageDown: { tip: 'hkHalfR', cat: 'nav' },
  Delete: { tip: 'hkTipDelete', cat: 'del' },
  ArrowUp: up,
  ArrowDown: down,
  ArrowLeft: back,
  ArrowRight: fwd,
};
const drUp: KeyDef = { tip: 'hkDrUp', cat: 'nav', hold: true, shift: true },
  drDown: KeyDef = { tip: 'hkDrDown', cat: 'nav', hold: true, shift: true },
  drSpace: KeyDef = { tip: 'hkDrSpace', cat: 'nav' },
  drBack: KeyDef = { tip: 'hkDrBack', cat: 'nav', hold: true },
  drFwd: KeyDef = { tip: 'hkDrFwd', cat: 'nav', hold: true },
  drMark: KeyDef = { tip: 'hkDrMark', cat: 'mark', hold: true, shift: true },
  drViews: KeyDef = { tip: 'hkDrViews', cat: 'view', shift: true },
  drRev: KeyDef = { tip: 'hkDrShift', mod: true };
export const READER_KEYS: Record<string, KeyDef> = {
  Esc: { tip: 'hkDrEsc', cat: 'view' },
  W: drUp,
  S: drDown,
  A: drBack,
  D: drFwd,
  F: drMark,
  Z: pages,
  X: drViews,
  Space: drSpace,
  ShiftLeft: drRev,
  ShiftRight: drRev,
  '\\': drMark,
  Enter: drSpace,
  '[': pages,
  ']': drViews,
  Home: { tip: 'hkDrHome', cat: 'nav' },
  End: { tip: 'hkDrEnd', cat: 'nav' },
  PageUp: { tip: 'hkHalfL', cat: 'nav' },
  PageDown: { tip: 'hkHalfR', cat: 'nav' },
  ArrowUp: drUp,
  ArrowDown: drDown,
  ArrowLeft: drBack,
  ArrowRight: drFwd,
};
export const twins = (id: string, map: Record<string, KeyDef> = KEYS): string[] =>
  Object.keys(map).filter((k) => k !== id && map[id] && map[k] === map[id]);
const NAMES: Record<string, string> = {
  Insert: 'Ins',
  PageUp: 'PgUp',
  PageDown: 'PgDn',
  Delete: 'Del',
  CapsLock: 'Caps',
  ShiftLeft: 'Shift',
  ShiftRight: 'Shift',
  ControlLeft: 'Ctrl',
  ControlRight: 'Ctrl',
  MetaLeft: 'Win',
  AltLeft: 'Alt',
  AltRight: 'Alt',
  ContextMenu: 'Menu',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
};
export const MOUSE: {
  buttons: Array<{ part: string; label: string }>;
  areas: Array<{ id: string; label: string; tip?: string }>;
} = {
  buttons: [
    { part: 'l', label: 'hkMouseL' },
    { part: 'w', label: 'hkMouseW' },
    { part: 'r', label: 'hkMouseR' },
  ],
  areas: [
    { id: 'top', label: 'setToolbar', tip: 'hkTipTop' },
    { id: 'left', label: 'shelfmarks', tip: 'hkTipLeft' },
    { id: 'half-l', label: 'hkHalfL' },
    { id: 'half-r', label: 'hkHalfR' },
    { id: 'right', label: 'hkThumbBar', tip: 'hkTipRight' },
    { id: 'bottom', label: 'controlBar', tip: 'hkTipBottom' },
  ],
};
export const READER_MOUSE: typeof MOUSE = {
  buttons: [
    { part: 'l', label: 'hkDrMouseL' },
    { part: 'w', label: 'hkDrMouseW' },
    { part: 'r', label: 'hkDrMouseR' },
  ],
  areas: [
    { id: 'top', label: 'setToolbar', tip: 'hkTipTop' },
    { id: 'left', label: 'bookmarks', tip: 'hkTipLeft' },
    { id: 'half-l', label: 'hkHalfL' },
    { id: 'half-r', label: 'hkHalfR' },
    { id: 'right', label: 'hkDrSideBar', tip: 'hkDrTipRight' },
    { id: 'bottom', label: 'controlBar', tip: 'hkTipBottom' },
  ],
};
export const MORE: Array<[keys: string[], text: string]> = [
  [['W A S D', '↑ ↓ ← →'], 'hkMoreOverview'],
  [['/', 'Ctrl+F'], 'hkMoreSearch'],
  [['↑ ↓ ← →'], 'hkMoreShelf'],
  [['Right-click', 'Shift+Right-click'], 'hkMorePick'],
  [['Alt+←', 'Alt+→'], 'hkMoreNav'],
  [['Ctrl+Click'], 'hkMoreNewWin'],
];
export const READER_MORE: Array<[keys: string[], text: string]> = [[['Ctrl+C'], 'hkDrCopy']];
export const plain = (text: string): string => text.replace(/\*/g, '');
type Piece = [kind: 'hold' | 'shift' | '', text: string];
export function pieces(text: string): Piece[] {
  return text
    .split(/(\*[^*]+\*|\bShift\b)/)
    .filter(Boolean)
    .map((s): Piece => (s[0] === '*' ? ['hold', s.slice(1, -1)] : s === 'Shift' ? ['shift', s] : ['', s]));
}

const byId = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
export function install(ctx: Ctx): void {
  const { t, make } = ctx,
    dialog = byId<HTMLDialogElement>('help'),
    body = byId('helpBody'),
    tip = make('div', 'hk-tip');
  tip.hidden = true;
  tip.setAttribute('aria-hidden', 'true');
  dialog.append(tip);
  const name = (id: string): string => (id === 'Space' ? t('hkSpace') : (NAMES[id] ?? id));
  const rich = (text: string): Array<string | HTMLElement> =>
    pieces(text).map(([kind, s]) => (kind ? make('span', 'em-' + kind, s) : s));
  const richEl = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    cls: string,
    text: string,
  ): HTMLElementTagNameMap[K] => {
    const el = make(tag, cls);
    el.append(...rich(text));
    return el;
  };
  function item(el: HTMLElement, text: string, key?: string, cat?: string): HTMLElement {
    el.setAttribute('role', 'listitem');
    el.dataset.hint = text;
    if (key) el.dataset.name = key;
    if (cat) el.dataset.cat = cat;
    el.setAttribute('aria-label', [key, cat && catName(cat), plain(text)].filter(Boolean).join(' '));
    return el;
  }
  const catName = (id: string): string => t(CATS.find((c) => c.id === id)!.name);
  let keys = KEYS,
    reader = false;
  function key(id: string): HTMLElement {
    const f = keys[id],
      el = make('div', 'hk-key');
    el.dataset.key = id;
    if (!f) {
      el.dataset.cap = name(id);
      el.setAttribute('aria-hidden', 'true');
      return el;
    }
    el.classList.add('on');
    if (f.mod) el.classList.add('mod');
    if (f.shift) el.classList.add('has-shift');
    if (f.hold) el.classList.add('has-hold');
    el.append(make('span', 'hk-cap', name(id)));
    return item(el, t(f.tip), name(id), f.cat);
  }
  function zone(z: Zone): HTMLElement {
    const sec = make('section', 'hk-zone hk-' + z.id),
      grid = make('div', 'hk-keys');
    let cutL = false,
      cutR = false;
    grid.setAttribute('role', 'list');
    grid.setAttribute('aria-label', t(z.title));
    grid.style.gridTemplateColumns = 'repeat(' + Math.round((z.to - z.from) * 4) + ',1fr)';
    grid.style.gridTemplateRows = z.rows
      .map((r) => (!r ? '2px' : r === 'fn' || r === 'num' ? 'var(--hk-row1)' : 'var(--hk-row)'))
      .join(' ');
    z.rows.forEach((r, i) => {
      if (!r) return;
      let x = 0;
      for (const [id, w] of ROWS[r]) {
        const a = Math.max(x, z.from),
          b = Math.min(x + w, z.to);
        if (id && b - a >= 0.25) {
          const el = key(id);
          if (keys[id] && w <= 1 && name(id).length > 3) el.classList.add('long');
          el.style.gridArea =
            i + 1 + ' / ' + (Math.round((a - z.from) * 4) + 1) + ' / auto / span ' + Math.round((b - a) * 4);
          if (x < z.from) {
            el.classList.add('cut-l');
            cutL = true;
          }
          if (x + w > z.to) {
            el.classList.add('cut-r');
            cutR = true;
          }
          grid.append(el);
        }
        x += w;
      }
    });
    grid.classList.toggle('fade-l', cutL);
    grid.classList.toggle('fade-r', cutR);
    sec.append(make('h3', '', t(z.title)), grid);
    return sec;
  }
  function mouse(): HTMLElement {
    const map = reader ? READER_MOUSE : MOUSE;
    const sec = make('section', 'hk-zone hk-mouse'),
      wrap = make('div', 'hk-mouse-body'),
      btns = make('div', 'hk-buttons'),
      screen = make('div', 'hk-screen');
    btns.setAttribute('role', 'list');
    btns.setAttribute('aria-label', t('hkMouse'));
    for (const b of map.buttons) {
      const el = make('div', 'hk-btn'),
        ico = make('span', 'hk-mouse-ico');
      ico.dataset.part = b.part;
      ico.setAttribute('aria-hidden', 'true');
      ico.append(make('i', 'l'), make('i', 'r'), make('i', 'w'));
      el.dataset.mouse = b.part;
      el.setAttribute('role', 'listitem');
      el.append(ico, richEl('span', '', t(b.label)));
      btns.append(el);
    }
    screen.setAttribute('role', 'list');
    screen.setAttribute('aria-label', t('hkMouse'));
    for (const a of map.areas) {
      const el = make('div', 'hk-area hk-a-' + a.id);
      el.dataset.area = a.id;
      el.append(make('span', '', t(a.label)));
      if (a.tip) item(el, t(a.tip));
      else el.setAttribute('role', 'listitem');
      screen.append(el);
    }
    wrap.append(btns, screen);
    sec.append(make('h3', '', t('hkMouse')), wrap);
    return sec;
  }
  function more(): HTMLElement {
    const list = make('dl', 'hk-more');
    for (const [alternatives, text] of reader ? READER_MORE : MORE) {
      const line = make('div'),
        combos = make('dt');
      alternatives.forEach((combo, i) => {
        if (i) combos.append(make('span', 'or', '/'));
        combo.split('+').forEach((k, j) => {
          if (j) combos.append('+');
          combos.append(make('kbd', '', k === 'Click' ? t('hkClick') : k === 'Right-click' ? t('hkRightClick') : k));
        });
      });
      line.append(combos, richEl('dd', '', t(text)));
      list.append(line);
    }
    return list;
  }
  function legend(): HTMLElement {
    const p = make('p', 'hk-legend');
    p.append(
      make('span', 'lg-hold em-hold', t('hkHold')),
      make('span', 'lg-shift em-shift', 'Shift'),
      ...CATS.filter((c) => Object.values(keys).some((k) => k.cat === c.id)).map((c) => {
        const s = make('span', 'lg-cat hk-cat', t(c.name));
        s.dataset.cat = c.id;
        return s;
      }),
      make('span', 'lg-hint', t('hkHint')),
    );
    return p;
  }
  function render(): void {
    stale = false;
    reader = !!ctx.doc?.on;
    keys = reader ? READER_KEYS : KEYS;
    hide();
    dialog.querySelector('.hk-legend')?.remove();
    dialog.querySelector('header>[data-close]')!.before(legend());
    body.replaceChildren(
      ...ZONES.map(zone),
      mouse(),
      more(),
      ...(reader ? ['hkTouch', 'hkDocs'] : ['hkTouch']).map((k) => make('p', 'hk-note', t(k))),
    );
  }

  let pointed: HTMLElement | null = null;
  function pair(el: HTMLElement | null): void {
    for (const k of body.querySelectorAll('.hk-key.twin')) k.classList.remove('twin');
    const id = el?.dataset.key;
    if (id)
      for (const k of body.querySelectorAll<HTMLElement>('.hk-key.on'))
        if (twins(id, keys).includes(k.dataset.key as string)) k.classList.add('twin');
  }
  function show(el: HTMLElement | null): void {
    if (!el?.dataset.hint || !dialog.open) {
      tip.hidden = true;
      pair(null);
      return;
    }
    pair(el);
    const cat = el.dataset.cat,
      chip = cat ? make('span', 'hk-cat', catName(cat)) : null;
    if (chip && cat) chip.dataset.cat = cat;
    tip.replaceChildren(
      ...(el.dataset.name ? [make('kbd', '', el.dataset.name), ' '] : []),
      ...(chip ? [chip, '\n'] : []),
      ...rich(el.dataset.hint),
    );
    tip.hidden = false;
    tip.style.left = '0px';
    const d = dialog.getBoundingClientRect(),
      r = el.getBoundingClientRect(),
      w = tip.offsetWidth,
      h = tip.offsetHeight;
    const x = Math.max(8, Math.min(d.width - w - 8, r.left + r.width / 2 - w / 2 - d.left));
    const below = r.bottom + 6 - d.top,
      above = r.top - 6 - h - d.top;
    tip.style.left = x + 'px';
    tip.style.top = (above >= 8 ? above : Math.min(below, d.height - 8 - h)) + 'px';
  }
  function hide(): void {
    pointed = null;
    tip.hidden = true;
    pair(null);
  }
  const point = (e: Event): void => {
    const el = (e.target as Element).closest<HTMLElement>('[data-hint]');
    if (el === pointed) return;
    pointed = el;
    show(el);
  };
  body.addEventListener('pointerover', point);
  body.addEventListener('click', point);
  body.addEventListener('pointerleave', hide);
  body.addEventListener('scroll', hide, { passive: true });
  dialog.addEventListener('close', hide);
  let stale = true;
  new MutationObserver(() => {
    if (dialog.open && (stale || reader !== !!ctx.doc?.on)) render();
  }).observe(dialog, { attributes: true, attributeFilter: ['open'] });
  ctx.on('lang', () => {
    stale = true;
    if (dialog.open) render();
  });
}
