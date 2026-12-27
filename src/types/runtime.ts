export interface KeyHandler {
  down?(e: KeyboardEvent): boolean | void;
  up?(e: KeyboardEvent): void;
  blur?(): void;
}

export interface SettingOption {
  value: string | number | boolean | null;
  label?: string;
  text?: string;
}
interface SettingBase {
  id: string;
  group: string;
  panel?: 'storage';
}
interface SettingRow extends SettingBase {
  label: string;
  more?: string;
}
export interface SettingToggle extends SettingRow {
  type: 'toggle';
  get(): unknown;
  set(value: unknown): void | Promise<void>;
}
export interface SettingChoice extends SettingRow {
  type: 'choice';
  options: SettingOption[];
  get(): unknown;
  set(value: unknown): void | Promise<void>;
}
export interface SettingButton extends SettingRow {
  type: 'button' | 'navigate';
  action?: string;
  icon?: string;
  danger?: boolean;
  run(): void | Promise<void>;
}
export interface SettingContent {
  sync(): void;
  activate?(): () => void;
}
export interface SettingCustom<C = unknown> extends SettingBase {
  type: 'custom';
  render(ctx: C, row: HTMLElement): SettingContent;
}
export type SettingItem<C = unknown> = SettingToggle | SettingChoice | SettingButton | SettingCustom<C>;
