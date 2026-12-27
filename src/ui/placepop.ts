const GAP = 8,
  EDGE = 8,
  ROOM = 300;

export function placePop(btn: HTMLElement, pop: HTMLElement): void {
  const { innerWidth, innerHeight } = window,
    { style, classList } = pop,
    bar = btn.closest('.bar-body > *')?.getBoundingClientRect(),
    r = btn.getBoundingClientRect(),
    above = r.top - GAP - EDGE,
    under = innerHeight - r.bottom - GAP - EDGE,
    before = r.left - GAP - EDGE,
    after = innerWidth - r.right - GAP - EDGE,
    room = Math.floor(Math.max(above, under)),
    tall = innerHeight - 2 * EDGE;
  classList.remove('tight');
  style.setProperty('--pop-space', tall + 'px');
  style.left = '0px';
  const h = pop.offsetHeight,
    beside = !bar && h > room && room < ROOM && pop.offsetWidth <= Math.max(before, after),
    below = !beside && under > above,
    space = beside ? tall : room;
  style.setProperty('--pop-space', space + 'px');
  classList.toggle('tight', h > space);
  classList.toggle('beside', beside);
  classList.toggle('below', below);
  const w = pop.offsetWidth;
  style.left =
    Math.round(
      beside
        ? before >= after
          ? r.left - GAP - w
          : r.right + GAP
        : Math.max(
            bar?.left ?? EDGE,
            Math.min((bar?.right ?? innerWidth - EDGE) - w, r.left + (pop.dataset.align ? 0 : (r.width - w) / 2)),
          ),
    ) + 'px';
  style.top = below ? Math.round(r.bottom + GAP) + 'px' : 'auto';
  style.bottom = below ? 'auto' : (beside ? EDGE : Math.round(innerHeight - r.top + GAP)) + 'px';
}
export function popTitle(btn: HTMLElement, pop: HTMLElement, title?: () => string): void {
  pop.addEventListener('beforetoggle', (e) => {
    const on = e.newState === 'open';
    btn.toggleAttribute('data-popped', on);
    if (on && title) pop.dataset.heading = title();
  });
}
export function anchorPop(btn: HTMLElement, pop: HTMLElement, title?: () => string): void {
  popTitle(btn, pop, title);
  pop.addEventListener('toggle', (e) => e.newState === 'open' && placePop(btn, pop));
}
