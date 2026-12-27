export function holdInput(): () => void {
  const events = new AbortController();
  function block(e: Event) {
    if (e instanceof KeyboardEvent && e.key === 'Escape') return;
    if (e.target instanceof Element && e.target.closest('dialog:modal,.load-book,[data-act="quickHide"]')) return;
    e.stopImmediatePropagation();
    if (e.cancelable) e.preventDefault();
  }
  for (const type of [
    'keydown',
    'keyup',
    'pointerdown',
    'pointermove',
    'pointerenter',
    'pointerover',
    'click',
    'auxclick',
    'contextmenu',
    'dragenter',
    'dragover',
    'drop',
  ])
    window.addEventListener(type, block, { capture: true, signal: events.signal });
  return () => events.abort();
}
