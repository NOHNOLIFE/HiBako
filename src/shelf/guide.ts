import type { Ctx } from '../types/ctx.ts';
import { extend } from '../core/lang.ts';
import { t } from '../core/locale.ts';
import { $, icon, localizeTree, make, safe } from '../ui/dom.ts';

extend({
  gdHow: [
    'Drag a folder into this window and let go to start reading',
    '把文件夹拖拽到窗口内然后松手，即可开始阅读',
    'フォルダーをこのウィンドウにドラッグして離すと、すぐに読めます',
    '폴더를 이 창으로 끌어와 놓으면 바로 읽을 수 있습니다',
  ],
  gdFolder: ['Folder', '文件夹', 'フォルダー', '폴더'],
  gdFolderSub: ['One folder, one book', '一个就是一本', '1 つで 1 冊', '하나가 한 권'],
  gdFilesSub: ['Media · PDF · TXT', '图片 视频 音频 PDF TXT', '画像 動画 音声 PDF', '이미지 영상 음악 PDF'],
  installApp: ['Install HiBako', '安装 HiBako', 'HiBako をインストール', 'HiBako 설치'],
  installSub: ['Opens even offline', '安装后即可离线打开', 'オフラインでも開けます', '오프라인에서도 열립니다'],
  offlineWait: ['Getting ready for offline…', '正在准备离线使用…', 'オフラインの準備中…', '오프라인 준비 중…'],
  installHint: [
    'Click this icon in the address bar',
    '点地址栏右侧的这个图标安装',
    'アドレスバーのこのアイコンを押してください',
    '주소창의 이 아이콘을 누르세요',
  ],
});

const svg = (name: string, cls = '') => `<svg class="i ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const svgs = (names: string[]) => names.map((n) => svg(n)).join('');
const slot = (idle: string, art: string, kinds: string[], load: string, name: string, sub: string) =>
  `<div class="g-slot"><span class="g-box">${svg(idle)}</span><span class="g-cover"><svg viewBox="0 0 104 139" preserveAspectRatio="none" aria-hidden="true">${art}</svg><em>${svgs(kinds)}</em></span><span class="g-drag"><span class="g-load">${load}</span><svg class="g-hand" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 2l15 12.5-6.6.8L16 22l-3 1.4-3.4-6.8L4 21z"/></svg></span><span class="g-name"><b data-t="${name}"></b>${sub}</span></div>`;
const folder = (more = '') =>
  `<svg viewBox="0 0 58 48" aria-hidden="true"><path d="M4 9q0-5 5-5h12l6 6h22q5 0 5 5v24q0 5-5 5H9q-5 0-5-5z"/><path d="M4 18h50v21q0 5-5 5H9q-5 0-5-5z"/>${more}</svg>`;
const SLOTS = [
  slot(
    'folder-plus',
    '<circle cx="70" cy="38" r="15"/><path d="M0 96Q26 66 54 92T104 80V139H0Z"/><path d="M0 118Q34 98 62 116T104 108V139H0Z"/>',
    ['photo'],
    folder(),
    'gdFolder',
    '<small data-t="gdFolderSub"></small>',
  ),
  slot(
    'archive',
    '<circle cx="34" cy="46" r="20"/><path d="M0 88Q26 104 54 84T104 98V139H0Z"/><path d="M0 118Q34 112 62 116T104 108V139H0Z"/>',
    ['photo', 'doc'],
    folder(
      '<path d="M38 18h4v4h-4zm4 4h4v4h-4zm-4 4h4v4h-4zm4 4h4v4h-4zM38 36q0-2 2-2h4q2 0 2 2v3q0 2-2 2h-4q-2 0-2-2z"/>',
    ),
    'packTypes',
    '<small>ZIP · CBZ</small>',
  ),
  slot(
    'image-plus',
    '<circle cx="52" cy="34" r="13"/><path d="M0 100Q26 74 54 96T104 82V139H0Z"/><path d="M0 118Q34 104 62 116T104 108V139H0Z"/>',
    ['film', 'music'],
    svgs(['photo', 'film', 'music']),
    'addTypeFile',
    '<small data-t="gdFilesSub"></small>',
  ),
].join('');
const HTML = `<div class="g-body"><div class="g-zone"><p class="g-how" data-t="gdHow"></p><div class="g-slots">${SLOTS}</div></div><div class="g-side"><p class="g-say">${svg('lock')}<span data-t="featLocal"></span></p><p id="needChrome" data-t="needChrome" hidden></p><div id="install" hidden><p class="g-ready" role="status">${svg('check')}<span></span></p></div></div></div>`;
const FOX = '<img src="./icons/icon.svg" alt="">';
const CTA = `<span class="g-fox" aria-hidden="true">${FOX}${FOX}</span><button type="button" class="g-install"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 14.5V18q0 2 2 2h12q2 0 2-2v-3.5"/><path class="g-arrow" d="M12 3.5v11M7.5 10l4.5 4.5 4.5-4.5"/></svg><span><b data-t="installApp"></b><small data-t="installSub"></small></span></button>`;

export function guide(ctx: Ctx): (on: boolean) => void {
  const app = ctx.host.install,
    root = $('empty') as HTMLElement;
  function point(): void {
    const tip = make('div', 'install-hint');
    tip.popover = 'manual';
    tip.append(
      icon('arrow-up'),
      icon(app.browser === 'edge' ? 'install-edge' : 'install-chrome'),
      make('span', '', t('installHint')),
    );
    document.body.append(tip);
    tip.showPopover();
    const off = () => tip.remove();
    setTimeout(off, 8000);
    tip.onclick = off;
  }
  function cta(): HTMLElement {
    const el = make('div', 'g-cta');
    el.innerHTML = CTA;
    localizeTree(el);
    el.querySelector('button')!.onclick = safe(async () => {
      if (!(await app.prompt())) point();
    });
    return el;
  }
  root.innerHTML = HTML;
  localizeTree(root);
  const box = $('install') as HTMLElement,
    ready = box.querySelector<HTMLElement>('.g-ready')!;
  box.prepend(cta());
  function draw(): void {
    const state = app.state();
    box.hidden = state === 'none';
    box.classList.toggle('done', state === 'installed');
    ready.lastElementChild!.textContent = t(app.offline() ? 'ready' : 'offlineWait');
  }
  $('needChrome')!.hidden = !!app.browser && ctx.host.files.canPickHandles;
  app.onChange(draw);
  ctx.on('lang', draw);
  draw();
  ctx.settings.push({
    id: 'install',
    group: 'install',
    type: 'custom',
    render(_, row) {
      row.append(cta());
      const sync = () => (row.closest<HTMLElement>('.set-group')!.hidden = app.state() !== 'ready');
      return { sync, activate: () => app.onChange(sync) };
    },
  });
  return (on) => (root.hidden = !on);
}
