export function visibleRead<T>(
  read: () => Promise<T>,
  paint: (value: T | undefined, failed: boolean) => void,
  subscribe?: (refresh: () => void) => () => void,
) {
  let active: object | null = null,
    request = 0,
    queued = false;
  let value: T | undefined,
    failed = false;
  function sync() {
    paint(value, failed);
  }
  function refresh() {
    if (!active) return;
    ++request;
    if (queued) return;
    queued = true;
    const life = active;
    queueMicrotask(async () => {
      if (life !== active) return;
      queued = false;
      const id = request;
      let next: T | undefined,
        error = false;
      try {
        next = await read();
      } catch {
        error = true;
      }
      if (life !== active || id !== request) return;
      value = next;
      failed = error;
      sync();
    });
  }
  function activate() {
    const life = (active = {});
    const off = subscribe?.(refresh);
    refresh();
    return () => {
      if (life !== active) return;
      active = null;
      queued = false;
      value = undefined;
      failed = false;
      off?.();
    };
  }
  return { activate, sync, refresh };
}
