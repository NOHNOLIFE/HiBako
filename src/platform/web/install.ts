import type { InstallHost } from '../../types/platform.ts';

interface InstallEvent extends Event {
  prompt(): Promise<unknown>;
}
interface InstallNavigator {
  getInstalledRelatedApps?(): Promise<unknown[]>;
  userAgentData?: { brands?: Array<{ brand: string }> };
}

export function createInstall(): InstallHost {
  const nav = navigator as Navigator & InstallNavigator,
    app = matchMedia('(display-mode: standalone), (display-mode: window-controls-overlay), (display-mode: minimal-ui)'),
    listeners = new Set<() => void>();
  let event: InstallEvent | null = null,
    offered = false,
    installed = false,
    offline = false;
  const brand = (name: string) => nav.userAgentData?.brands?.some((b) => b.brand === name);
  const changed = (): void => listeners.forEach((fn) => fn());
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    event = e as InstallEvent;
    offered = true;
    installed = false;
    changed();
  });
  addEventListener('appinstalled', () => {
    installed = true;
    changed();
  });
  app.addEventListener('change', changed);
  void nav
    .getInstalledRelatedApps?.()
    .then((apps) => {
      if (!apps.length || offered) return;
      installed = true;
      changed();
    })
    .catch(() => {});
  void nav.serviceWorker?.ready.then(() => {
    offline = true;
    changed();
  });
  return {
    state: () => (installed || app.matches ? 'installed' : offered ? 'ready' : 'none'),
    offline: () => offline,
    browser: brand('Microsoft Edge') ? 'edge' : brand('Google Chrome') ? 'chrome' : null,
    async prompt() {
      const e = event;
      event = null;
      if (!e) return false;
      return e.prompt().then(
        () => true,
        () => false,
      );
    },
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
