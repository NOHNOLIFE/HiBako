import { parseVisit, visitOf } from '../../core/visit.ts';

declare const __MV_VERSION__: string;
const KEY = 'mv-visit';

export function reportVisits(): void {
  if (location.host !== 'web.hibako.app') return;
  const host = document.referrer && new URL(document.referrer).host;
  const next = () => {
    const today = new Date().toISOString().slice(0, 10);
    return { today, visit: visitOf(parseVisit(localStorage.getItem(KEY)), today) };
  };
  const send = async (): Promise<void> => {
    if (document.hidden || !navigator.onLine || !next().visit) return;
    await navigator.locks.request(KEY, async () => {
      const { today, visit } = next();
      if (!visit) return;
      const body = JSON.stringify({
        ...visit,
        version: __MV_VERSION__,
        lang: navigator.language,
        app: !matchMedia('(display-mode: browser)').matches,
        touch: matchMedia('(any-pointer: coarse)').matches,
        ref: host === location.host ? '' : host,
      });
      if ((await fetch('visit', { method: 'POST', body })).ok) localStorage.setItem(KEY, visit.since + ' ' + today);
    });
  };
  const run = (): void => void send().catch(() => {});
  run();
  addEventListener('online', run);
  document.addEventListener('visibilitychange', run);
}
