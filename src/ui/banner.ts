import { t } from '../core/locale.ts';
import { make, icon, setLabel } from './dom.ts';
import { raiseNotices, topNoticeHost } from './noticelayer.ts';

export interface BannerAction {
  key: string;
  tip?: string;
  icon?: string;
  iconOnly?: boolean;
  primary?: boolean;
  act?: string;
  run?: (btn: HTMLButtonElement) => void;
}
export interface BannerOptions {
  id: string;
  icon: string;
  text: string;
  tone?: string;
  float?: boolean;
  hidden?: boolean;
  role?: string | null;
  actions?: BannerAction[];
}
export interface BannerHandle {
  el: HTMLDivElement;
  text: HTMLSpanElement;
  buttons: Record<string, HTMLButtonElement>;
  show(): void;
  hide(): void;
}

export function banner({
  id,
  icon: name,
  text,
  tone = '',
  float = false,
  hidden = false,
  role = 'status',
  actions = [],
}: BannerOptions): BannerHandle {
  const el = make('div', 'banner surf' + (float ? ' fx' : '') + (tone ? ' ' + tone : '')),
    label = make('span'),
    box = make('div', 'actions'),
    buttons: Record<string, HTMLButtonElement> = {};
  el.id = id;
  if (role) el.setAttribute('role', role);
  el.hidden = hidden || float;
  label.dataset.t = text;
  label.textContent = t(text);
  for (const a of actions) {
    const b = make('button', a.primary ? 'primary' : a.iconOnly ? 'icon-btn' : '');
    if (a.act) b.dataset.act = a.act;
    if (a.iconOnly) {
      b.dataset.label = a.key;
      setLabel(b, t(a.key));
      if (a.icon) b.append(icon(a.icon));
    } else {
      if (a.tip) {
        b.dataset.title = a.tip;
        b.dataset.tip = t(a.tip);
      }
      if (a.icon) b.append(icon(a.icon));
      const s = make('span', '', t(a.key));
      s.dataset.t = a.key;
      b.append(s);
    }
    const run = a.run;
    if (run) b.onclick = () => run(b);
    buttons[a.act ?? a.key] = b;
    box.append(b);
  }
  el.append(icon(name), label, box);
  (float ? topNoticeHost() : document.body).append(el);
  const show = (): void => {
    el.hidden = false;
    if (float) raiseNotices();
  };
  const hide = (): void => void (el.hidden = true);
  return { el, text: label, buttons, show, hide };
}
