import type { Ctx } from '../types/ctx.ts';
import { extend } from '../core/lang.ts';
import { t } from '../core/locale.ts';
import { TASK_LOCK } from '../core/tasklock.ts';
import { alertBox, busyBox, plainBody } from '../ui/alertbox.ts';

extend({
  dbUpgradedTitle: ['Reload needed', '需要重新载入', '再読み込みが必要です', '다시 불러오기가 필요합니다'],
  updateRun: ['Updating…', '正在更新…', '更新しています…', '업데이트하는 중…'],
  updateWait: [
    'The update applies as soon as the current import, export or backup finishes.',
    '正在导入、导出或备份，完成后自动更新。',
    '読み込み・エクスポート・バックアップが終わり次第、自動で更新します。',
    '가져오기, 내보내기 또는 백업이 끝나면 자동으로 업데이트합니다.',
  ],
});
export const LOCAL = location.host === '127.0.0.1:4173';
const CHECK = LOCAL ? 3e3 : 3600e3,
  START = 10_000;

let cover: ReturnType<typeof busyBox> | null = null;
export const updating = (): boolean => !!cover;

export async function reloadFresh(): Promise<void> {
  const reg = await navigator.serviceWorker?.getRegistration().catch(() => undefined);
  if (reg?.active) {
    const swapped = new Promise((done) => navigator.serviceWorker.addEventListener('controllerchange', done)),
      swap = async () => {
        await reg.update().catch(() => {});
        const next = reg.waiting ?? reg.installing;
        if (!next) return;
        busyBox('startUpdate', t('updateRun'));
        next.postMessage('skipWaiting');
        await swapped;
      };
    await Promise.race([swap(), new Promise((done) => setTimeout(done, START))]);
  }
  location.reload();
}

export function install(ctx: Ctx, cold: boolean): void {
  ctx.on('dbUpgraded', () =>
    alertBox({
      id: 'dbUpgraded',
      icon: 'alert',
      title: t('dbUpgradedTitle'),
      body: plainBody(t('dbUpgraded')),
      blocking: true,
      actions: [{ text: t('dbReload'), primary: true, run: () => void reloadFresh() }],
    }),
  );
  const sw = navigator.serviceWorker;
  if (!sw || import.meta.env.DEV) return;
  let controlled = !!sw.controller,
    reg: ServiceWorkerRegistration | null = null,
    reloading = false,
    applying = false,
    checked = performance.now();
  function reload() {
    if (reloading) return;
    reloading = true;
    location.reload();
  }
  let fresh = cold && controlled;
  const used = () => void (fresh = false);
  if (fresh) {
    setTimeout(used, START);
    addEventListener('wheel', used, { once: true, passive: true, capture: true });
  }
  function uncover() {
    cover?.close();
    cover = null;
  }
  function hold() {
    if (!fresh || navigator.userActivation.hasBeenActive) return;
    fresh = false;
    cover = busyBox('startUpdate', t('updateRun'));
    setTimeout(uncover, START);
  }
  async function apply(tries = 0, start = updating()): Promise<void> {
    const { locks } = ctx.host.windows,
      release = !locks ? () => {} : (await locks.holders('mv-autobackup')) ? null : await locks.tryRequest(TASK_LOCK);
    if (start && !updating()) {
      release?.();
      applying = false;
      ctx.emit('swReady', true);
      return;
    }
    if (!release) {
      if (tries === 1 && !start) ctx.sayKey('updateWait', 8000);
      setTimeout(() => void apply(tries + 1, start), start ? 500 : 2000);
      return;
    }
    setTimeout(release, 5000);
    const w = reg?.waiting;
    if (w) w.postMessage('skipWaiting');
    else reload();
  }
  ctx.on('swApply', () => {
    if (applying) return;
    applying = true;
    void apply();
  });
  sw.addEventListener('controllerchange', () => {
    if (controlled) reload();
    controlled = true;
  });
  function ready() {
    hold();
    if (updating()) ctx.emit('swApply');
    ctx.emit('swReady', true);
  }
  function track(w: ServiceWorker | null) {
    if (!w || !controlled) return;
    hold();
    w.addEventListener('statechange', () => {
      if (w.state === 'installed') ready();
      else if (w.state === 'redundant') uncover();
    });
  }
  const check = () => {
    checked = performance.now();
    return reg?.update().catch(() => {});
  };
  function watch(r: ServiceWorkerRegistration | undefined) {
    if (!r || r === reg) return;
    reg = r;
    if (r.active?.state === 'activated') controlled = true;
    if (r.waiting && controlled) ready();
    else ctx.emit('swReady', false);
    track(r.installing);
    r.addEventListener('updatefound', () => track(r.installing));
  }
  sw.getRegistration()
    .then(watch)
    .then(() => sw.register('./sw.js', { updateViaCache: 'none' }))
    .then((r) => {
      watch(r);
      if (r.active) check();
    })
    .catch(() => {});
  const back = () => {
    if (!document.hidden && performance.now() - checked >= CHECK) check();
  };
  document.addEventListener('visibilitychange', back);
  window.addEventListener('focus', back);
}
