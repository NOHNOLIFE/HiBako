export function tabMenu(tab: HTMLElement, pop: HTMLElement): () => void {
  let wasOpen = false;
  tab.addEventListener('pointerdown', () => (wasOpen = pop.matches(':popover-open')), true);
  tab.addEventListener('click', () => setTimeout(() => (wasOpen = false)));
  return () => {
    const shown = pop.matches(':popover-open') || wasOpen;
    wasOpen = false;
    if (!shown) pop.showPopover();
    else if (pop.matches(':popover-open')) pop.hidePopover();
  };
}
