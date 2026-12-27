import type { ToggleCtx, ToggleOptions } from './types.ts';

export function toggle(ctx: ToggleCtx, { id, group, label, more, panel, def = true, apply }: ToggleOptions): void {
  ctx.prefs.sync(id, apply ? (v) => apply(!!(v ?? def)) : null, def);
  ctx.settings.push({
    id,
    group,
    panel,
    label,
    more,
    type: 'toggle',
    get: () => !!ctx.get(id),
    set(v) {
      ctx.put(id, !!v);
      apply?.(!!v);
    },
  });
}
