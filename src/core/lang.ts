import type { Lang } from '../types/prefs.ts';

export type LangEntry = readonly [string, string, string, string];
const languages: readonly Lang[] = ['en', 'zh', 'ja', 'ko'];
const strings = {
  welcome: ['Open a comic', '打开一本漫画', '漫画を開く', '만화 열기'],
  intro: [
    'Drop a folder into the window: each folder becomes a book, and so does each ZIP / CBZ. Images, videos, audio, PDF, TXT and MD all work. Move the mouse to a window edge for the bars.',
    '把文件夹拖进窗口：每个文件夹是一本书，每个 ZIP / CBZ 也是一本。图片、视频、音频、PDF、TXT、MD 都能看。鼠标移到窗口边缘呼出顶栏、底栏和侧栏。',
    'フォルダーをウィンドウにドロップしてください。フォルダーも ZIP / CBZ も 1 つで 1 冊の本になり、画像・動画・音声・PDF・TXT・MD を読めます。ウィンドウの端にマウスを寄せるとバーが出ます。',
    '폴더를 창에 끌어다 놓으세요. 폴더 하나, ZIP / CBZ 하나가 각각 한 권의 책이 되며 이미지, 동영상, 오디오, PDF, TXT, MD를 볼 수 있습니다. 창 가장자리로 마우스를 가져가면 바가 나타납니다.',
  ],
  needChrome: [
    'This browser can’t remember folders. Use Chrome or Edge on a computer.',
    '当前浏览器记不住文件夹，请用桌面版 Chrome 或 Edge',
    'このブラウザーはフォルダーを記憶できません。パソコン版の Chrome か Edge をお使いください',
    '이 브라우저는 폴더를 기억하지 못합니다. 데스크톱 Chrome 또는 Edge를 사용하세요',
  ],
  featLocal: [
    'Files are read on this device and never uploaded',
    '文件只在本机读取，不上传',
    'ファイルは端末内で読み取られ、アップロードされません',
    '파일은 기기에서만 읽으며 업로드되지 않습니다',
  ],
  featStrip: ['Built for long strips', '为长条漫画优化', '縦読みマンガに最適', '세로 스크롤 만화에 최적화'],
  dropHere: ['Separate into books', '分为多本', '複数の本に分ける', '여러 권으로 나누기'],
  dropMerge: ['Join into one book', '合为一本', '1 冊にまとめる', '한 권으로 합치기'],
  shelfTitles: ['Titles', '常显书名', '書名表示', '제목 표시'],
  shelfProgress: ['Progress', '显示进度', '進捗表示', '진행률 표시'],
  shelfFolder: ['Add folder', '添加文件夹', 'フォルダー追加', '폴더 추가'],
  dropLoose: ['Add images', '添加散图', '画像を追加', '이미지 추가'],
  dropLooseHint: [
    'Include files from subfolders',
    '收集散图，包含子文件夹',
    'サブフォルダー内のファイルも含める',
    '하위 폴더의 파일도 포함',
  ],
  github: ['GitHub project', 'GitHub 项目主页', 'GitHub プロジェクト', 'GitHub 프로젝트'],
  licenses: ['Open-source licenses', '开源许可', 'オープンソースライセンス', '오픈 소스 라이선스'],
  refresh: ['Refresh', '刷新书库', '更新', '새로고침'],
  upgraded: [
    'HiBako (formerly MangaView) has been upgraded and moved here. Install this version from the address bar, then uninstall the old app.',
    'HiBako（原 MangaView）已升级并迁移到此地址。可从地址栏安装新版，然后卸载旧版应用。',
    'HiBako（旧 MangaView）は新しいアドレスに移行しました。アドレスバーから新版をインストールし、旧版を削除してください。',
    'HiBako(구 MangaView)가 업그레이드되어 이 주소로 이동했습니다. 주소창에서 새 버전을 설치하고 이전 앱을 삭제하세요.',
  ],
  reading: ['Reading area', '阅读区', '閲覧エリア', '읽기 영역'],
  tools: ['Top bar', '顶栏', '上バー', '위쪽 바'],
  shelf: ['Bookshelf', '书架', '本棚', '책장'],
  prev: ['Previous book', '上一本', '前の本', '이전 책'],
  next: ['Next book', '下一本', '次の本', '다음 책'],
  shuffle: ['Shuffle', '打乱顺序', 'シャッフル', '순서 섞기'],
  sort: ['Sort', '排序', '並べ替え', '정렬'],
  sortScope: ['Apply sort to', '排序设置范围', '並べ替えの対象', '정렬 적용 범위'],
  folderSort: ['This book', '这本书', 'この本', '이 책'],
  globalSort: ['All books', '所有书', 'すべての本', '모든 책'],
  fit: ['Fit to width', '铺满宽度', '幅に合わせる', '너비에 맞춤'],
  preview: ['Content preview', '内容预览', '内容プレビュー', '콘텐츠 미리보기'],
  pvShort: ['Preview', '预览', 'プレビュー', '미리보기'],
  full: ['Toggle fullscreen', '切换全屏', '全画面切替', '전체 화면 전환'],
  tbClone: ['Open window copy', '打开窗口副本', 'ウィンドウのコピーを開く', '창 복사본 열기'],
  width: ['Preview width', '预览宽度', 'プレビュー幅', '미리보기 너비'],
  help: ['Keyboard & mouse', '键鼠操作', 'キーとマウス操作', '키보드와 마우스'],
  news: ["What's new", '更新与公告', '更新とお知らせ', '업데이트와 공지'],
  close: ['Close', '关闭', '閉じる', '닫기'],
  search: ['Title, path or #tag', '书名、路径或 #标签', '書名・パス・#タグ', '제목, 경로 또는 #태그'],
  min: ['Min pages', '最少页数', '最少ページ数', '최소 쪽수'],
  max: ['Max pages', '最多页数', '最大ページ数', '최대 쪽수'],
  rateMin: ['Min rating', '最低评分', '最低評価', '최저 평점'],
  rateMax: ['Max rating', '最高评分', '最高評価', '최고 평점'],
  copied: ['Copied', '已复制', 'コピーしました', '복사됨'],
  remove: ['Delete record', '删除记录', '記録を削除', '기록 삭제'],
  loose: ['Loose images', '散图图集', '個別の画像', '낱장 이미지'],
  pages: ['pages', '页', 'ページ', '쪽'],
  missing: [
    'Source unavailable. Reconnect the drive, grant access or locate the originals.',
    '暂时无法读取源文件。请连接磁盘、授权或重新指定原文件。',
    '元のファイルを読み取れません。ドライブを接続するか、許可または再指定してください。',
    '원본을 읽을 수 없습니다. 드라이브를 연결하거나 권한을 허용하거나 원본을 다시 지정하세요.',
  ],
  allow: ['Grant access', '重新授权', 'アクセスを許可', '권한 허용'],
  noImages: ['No supported files found', '没有找到支持的文件', '対応ファイルがありません', '지원하는 파일이 없습니다'],
  failed: [
    'Operation failed. Check access and try again.',
    '操作未完成，请检查权限后重试。',
    '操作できません。権限を確認して再試行してください。',
    '작업을 완료하지 못했습니다. 권한을 확인하고 다시 시도하세요.',
  ],
  storage: [
    'Cannot save history on this device.',
    '无法在此设备保存历史。',
    'この端末に履歴を保存できません。',
    '기기에 기록을 저장할 수 없습니다.',
  ],
  settings: ['Settings', '设置', '設定', '설정'],
  edgePrevMark: ['Previous bookmark', '上条书签', '前のしおり', '이전 책갈피'],
  edgeNextMark: ['Next bookmark', '下条书签', '次のしおり', '다음 책갈피'],
  edgePrevFile: ['Previous file', '上个文件', '前のファイル', '이전 파일'],
  edgeNextFile: ['Next file', '下个文件', '次のファイル', '다음 파일'],
  bookmarks: ['Bookmarks', '书签', 'しおり', '책갈피'],
  shelfmarks: ['Shelf bookmarks', '书架书签', '本棚のしおり', '책장 책갈피'],
  autoCheck: ['Check on startup', '启动检查', '起動時に確認', '시작 시 확인'],
  autoCheckHint: [
    'Look for changes in the folders each time the app starts.',
    '每次启动时检查文件夹有没有变动。',
    '起動するたびにフォルダーの変更を確認します。',
    '앱을 시작할 때마다 폴더의 변경 사항을 확인합니다.',
  ],
  views: ['Book lists', '书的列表', '本の一覧', '책 목록'],
  viewShelf: ['Shelf', '书架', '本棚', '책장'],
  viewLibrary: ['Library', '书库', 'ライブラリ', '서고'],
  scopeMenu: ['Library range', '书库范围', 'ライブラリの範囲', '서고 범위'],
  viewExpired: ['Missing', '失效书籍', '見つからない本', '찾을 수 없는 책'],
  expiredHint: [
    'Access may need to be granted again, or a drive may be disconnected. Select a book to restore it or restore several at once. Your records are kept.',
    '可能需要重新授权，或磁盘未连接。点击书可恢复，也可批量恢复。书的记录、标签和书签都还在。',
    '再許可が必要か、ドライブが接続されていない可能性があります。本を選んで復元するか、まとめて復元できます。記録・タグ・しおりは保持されます。',
    '다시 권한을 허용해야 하거나 드라이브가 연결되지 않았을 수 있습니다. 책을 눌러 복원하거나 한꺼번에 복원하세요. 기록, 태그, 책갈피는 유지됩니다.',
  ],
  editTags: ['Tags', '编辑标签', 'タグを編集', '태그 편집'],
  addTag: ['Add a tag', '添加标签', 'タグを追加', '태그 추가'],
  add: ['Add', '添加', '追加', '추가'],
  cancel: ['Cancel', '取消', 'キャンセル', '취소'],
  filters: ['Filters', '筛选', '絞り込み', '필터'],
  hasBookmarks: ['Has bookmarks', '包含书签', 'しおりあり', '책갈피 있음'],
  kindImage: ['Image', '图片', '画像', '이미지'],
  kindVideo: ['Video', '视频', '動画', '동영상'],
  kindAudio: ['Audio', '音频', '音声', '오디오'],
  kindDoc: ['Document', '文档', '文書', '문서'],
  fileTypes: ['File types', '文件类型', 'ファイルの種類', '파일 형식'],
  clearFilters: ['Clear filters', '清除筛选', '絞り込みを解除', '필터 지우기'],
  findTag: ['Find tag', '查找标签', 'タグを検索', '태그 찾기'],
  restore: ['Restore', '恢复', '復元', '복원'],
  restoreAll: ['Restore from folder', '批量恢复', 'フォルダーから復元', '폴더에서 복원'],
  rename: ['Edit title', '编辑书名', '書名を編集', '제목 편집'],
  renameSave: ['Save', '保存', '保存', '저장'],
  renameHint: ['Original name: {name}', '原名：{name}', '元の名前：{name}', '원래 이름: {name}'],
  controlBar: ['Control bar', '底栏', 'コントロールバー', '컨트롤 바'],
  shelfSort: ['Arrange', '整理顺序', '並び順を整理', '순서 정리'],
  restoreTitle: ['Restore book', '恢复书', '本を復元', '책 복원'],
  scanningN: ['Scanning folders… {n}', '正在扫描文件夹… {n}', 'フォルダーを走査中… {n}', '폴더 검색 중… {n}'],
  ready: ['Ready for offline reading', '已可离线阅读', 'オフラインで読めます', '오프라인 읽기 준비 완료'],
  hkHold: ['Hold', '长按', '長押し', '길게'],
  hkTipMarks: ['Full-screen bookmarks', '全屏书签', '全画面しおり', '전체 화면 책갈피'],
  hkTipThumbs: ['Full-screen preview', '全屏预览', '全画面プレビュー', '전체 화면 미리보기'],
  more: ['More', '更多', 'その他', '더 보기'],
  setToolbar: ['Toolbar', '顶栏', 'ツールバー', '도구 모음'],
  deckPanel: ['Player', '播放器', 'プレーヤー', '플레이어'],
};
export function detect(list: readonly string[]): Lang {
  for (const tag of list) {
    const base = tag.toLowerCase().split('-')[0];
    if ((languages as readonly string[]).includes(base)) return base as Lang;
  }
  return 'en';
}
export function extend(table: Record<string, LangEntry>): void {
  Object.assign(strings, table);
}
export const languageList: readonly Lang[] = languages;
export function translate(key: string, lang: Lang): string {
  return (
    (strings as Record<string, readonly string[]>)[key][languages.indexOf(lang)] ??
    (strings as Record<string, readonly string[]>)[key][0]
  );
}
