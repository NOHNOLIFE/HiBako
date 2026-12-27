import type { Ctx } from '../types/ctx.ts';
import type { MediaPlayer, MediaState, PageNode, StageWhere } from './types.ts';

interface MoveBeforeNode extends Node {
  moveBefore?(child: Node, before: Node | null): void;
}

export const faceOf = (p: MediaPlayer): HTMLElement => (p.screen?.contains(p.el) ? p.screen : p.node);

export function install(ctx: Ctx, S: MediaState): void {
  const { make } = ctx,
    { players } = S;
  const park = make('div');
  park.id = 'mv-park';
  park.setAttribute('aria-hidden', 'true');
  document.body.append(park);
  const stage: { where: StageWhere; out: HTMLElement | null } = { where: 'page', out: null };
  const hosted = (p: MediaPlayer | null | undefined): boolean => !!p && players.get(p.node) === p;
  const changed = (): void => ctx.emit('media', 'display');
  function choose(): void {
    stage.where = stage.out ? 'out' : 'page';
  }

  function move(child: Node, parent: Node, before: Node | null = null): void {
    if (child.parentNode === parent && child.nextSibling === before) return;
    const mb = (parent as MoveBeforeNode).moveBefore;
    if (mb && child.isConnected && parent.isConnected)
      try {
        mb.call(parent, child, before);
        return;
      } catch {
      }
    parent.insertBefore(child, before);
  }
  function home(p: MediaPlayer, withEl: boolean): void {
    for (const el of [p.note, p.spin]) if (el) move(el, p.node);
    if (p.kind === 'video') {
      move(p.subs!, p.node, p.big);
      if (withEl) move(p.el, p.node, p.subs);
    } else {
      move(p.subs!, p.card!, p.card!.lastElementChild);
      if (withEl && p.el.parentNode !== p.node) move(p.el, p.node);
    }
  }
  function seat(p: MediaPlayer): void {
    const out = p === S.track && stage.where === 'out' && stage.out;
    if (out) {
      const scr = (p.screen ??= make('div', 'mv-screen ' + p.kind));
      if (scr.parentNode !== out) out.append(scr);
      move(p.el, scr);
      move(p.subs!, scr);
      for (const el of [p.note, p.spin]) if (el) move(el, scr);
      p.node.classList.add('mv-out');
      return;
    }
    p.node.classList.remove('mv-out');
    if (hosted(p)) home(p, true);
    else {
      home(p, false);
      move(p.el, park);
    }
    p.screen?.remove();
  }
  function host(p: MediaPlayer, node: PageNode): void {
    const old = p.node;
    for (const c of old.classList) if (c !== 'mv-focus') node.classList.add(c);
    node.replaceChildren(...old.childNodes);
    p.node = node;
    players.set(node, p);
    node._dispose = () => letGo(p);
    seat(p);
    if (p.card) ctx.pic.refresh(p.card);
    S.render(p);
  }
  function unhost(p: MediaPlayer): void {
    const node = p.node,
      keep: PageNode = make('div');
    for (const c of node.classList) if (c !== 'mv-focus') keep.classList.add(c);
    players.delete(node);
    p.node = keep;
    p.visible = false;
    if (p.el.parentNode === node) move(p.el, park);
    keep.append(...node.childNodes);
  }
  function letGo(p: MediaPlayer): void {
    if (p === S.track && p.state !== 'failed') unhost(p);
    else S.dispose(p);
  }
  function unpark(p: MediaPlayer): void {
    if (p.el.parentNode === park) p.el.remove();
    p.screen?.remove();
  }

  S.stage = {
    where: () => stage.where,
    get container() {
      return stage.out;
    },
    take(container) {
      if (!container) return;
      stage.out = container;
      stage.where = 'out';
      if (S.track) seat(S.track);
      changed();
    },
    drop() {
      const was = stage.where === 'out' || !!stage.out;
      stage.where = 'page';
      if (S.track) seat(S.track);
      stage.out = null;
      if (was) changed();
    },
    screen: () => (stage.where === 'out' && S.track?.screen?.parentNode === stage.out ? S.track.screen : null),
  };

  const playerOf = (node: Element | null | undefined): MediaPlayer | null =>
    (node && (players.get(node) ?? (S.track?.node === node ? S.track : null))) || null;
  Object.assign(S, {
    hosted,
    host,
    playerOf,
    letGo,
    unpark,
    seat,
    chooseStage: choose,
    stageChanged: changed,
  });
}
