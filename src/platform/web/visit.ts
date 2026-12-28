import { parseVisit, visitOf } from '../../core/visit.ts';

declare const __MV_VERSION__: string;
const KEY = 'mv-visit',
  OFF = 'mv-visit-off';

export function reportVisits(hours: (week: string) => Promise<number | null>) {
  const host = document.referrer && new URL(document.referrer).hostname;
  const next = () => {
    const today = new Date().toISOString().slice(0, 10);
    return { today, visit: localStorage.getItem(OFF) ? null : visitOf(parseVisit(localStorage.getItem(KEY)), today) };
  };
  const send = async (): Promise<void> => {
    if (document.hidden || !navigator.onLine || !next().visit) return;
    await navigator.locks.request(KEY, async () => {
      const { today, visit } = next();
      if (!visit) return;
      const total = visit.used && (await hours(visit.used).catch(() => null));
      const body = JSON.stringify({
        ...visit,
        used: typeof total === 'number' ? [visit.used, total] : null,
        version: __MV_VERSION__,
        test: location.host !== 'web.hibako.app' || undefined,
        lang: navigator.language,
        app: !matchMedia('(display-mode: browser)').matches,
        touch: matchMedia('(any-pointer: coarse)').matches,
        ref: visit.first && host !== location.hostname ? host : '',
      });
      if ((await fetch('visit', { method: 'POST', body })).ok) localStorage.setItem(KEY, visit.since + ' ' + today);
    });
  };
  const run = (): void => void send().catch(() => {});
  setTimeout(run, 3000);
  addEventListener('online', run);
  document.addEventListener('visibilitychange', run);
  return {
    get: () => !localStorage.getItem(OFF),
    set(on: unknown) {
      if (!on) return localStorage.setItem(OFF, '1');
      localStorage.removeItem(OFF);
      run();
    },
  };
}
