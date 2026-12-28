import type { DirRef, FileRef } from './model.ts';
import type { RefPermission } from './provider.ts';
import type { Unsubscribe } from './storage.ts';

export type Picked = { handles: Array<DirRef | FileRef> } | { files: File[] };
export interface FileTypeFilter {
  description: string;
  accept: Record<string, string[]>;
}
export interface PickOptions {
  id?: string;
  mode?: 'read';
}

export interface SaveTarget {
  write(blob: Blob): Promise<void>;
}

export interface FileHost {
  readonly canPickHandles: boolean;
  readonly canPickFiles: boolean;
  pickFolder(opts?: PickOptions): Promise<Picked | null>;
  pickFiles(opts: { multiple?: boolean; types?: FileTypeFilter[] }): Promise<Picked | null>;
  entriesOf(data: DataTransfer): Promise<Picked>;
  beginSave(suggestedName: string, types?: FileTypeFilter[]): Promise<SaveTarget | null>;
  saveFile(blob: Blob, suggestedName: string, types?: FileTypeFilter[]): Promise<boolean>;
  openFile(types?: FileTypeFilter[]): Promise<File | null>;
  pickWriteFolder(opts?: { id?: string }): Promise<WriteFolder | null>;
  writeAccess(dir: DirRef, ask: boolean): Promise<RefPermission>;
  writeFolderAt(dir: DirRef): WriteFolder;
}

export interface WriteFolder {
  readonly name: string;
  has(name: string): Promise<boolean>;
  folder(name: string): Promise<WriteFolder>;
  create(name: string): Promise<WriteSink>;
  remove(name: string): Promise<void>;
  ref?(): DirRef;
  fileRef?(name: string): Promise<FileRef>;
}
export interface WriteSink {
  write(chunk: Uint8Array): Promise<void>;
  writeAt?(position: number, data: Uint8Array): Promise<void>;
  close(): Promise<void>;
  abort(): Promise<void>;
}

export interface FrameRect {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface LockHost {
  request(name: string, opts?: { mode?: 'exclusive' | 'shared'; signal?: AbortSignal }): Promise<() => void>;
  holders(name: string): Promise<number>;
  tryRequest(name: string, opts?: { mode?: 'exclusive' | 'shared' }): Promise<(() => void) | null>;
  waiting(name: string): Promise<number>;
}
export interface MessageChannelHost {
  post(message: unknown): void;
  onMessage(fn: (message: unknown) => void): Unsubscribe;
}
export interface WindowHost {
  channel(name: string): MessageChannelHost | null;
  readonly locks: LockHost | null;
  reload(): void;
  isHidden(): boolean;
  onVisibility(fn: (hidden: boolean) => void): Unsubscribe;
  onPageHide(fn: () => void): Unsubscribe;
  readonly isAppWindow: boolean;
  frame: {
    can(): boolean;
    rect(): FrameRect;
    apply(rect: FrameRect): void;
    resizeBy(dw: number, dh: number): void;
    zoom(): number;
    chrome(): { width: number; height: number };
  };
  openCopy(opts?: { offset?: number; query?: Record<string, string>; size?: { width: number; height: number } }): void;
  fullscreen: { active(): boolean; toggle(): Promise<void>; onChange(fn: () => void): Unsubscribe };
}

export type HostPlatform = 'windows' | 'mac' | 'linux' | 'chromeos' | 'android' | 'unknown';

export interface QuotaInfo {
  usage?: number;
  quota?: number;
}
export interface SystemHost {
  clipboard: { writeText(text: string): Promise<void> };
  quota(): Promise<QuotaInfo | null>;
  persistStorage(): Promise<boolean>;
  languages(): readonly string[];
  browserVersion(): string | null;
  platform(): HostPlatform;
  keepAwake(on: boolean): void;
  onMediaStep(fn: (d: 1 | -1) => void): void;
}

export type DataDirState = 'none' | 'granted' | 'prompt' | 'opfs';
export interface DataDirHost {
  state(): Promise<DataDirState>;
  choose(): Promise<boolean>;
  restore(): Promise<boolean>;
  canChoose(): boolean;
  reset(): Promise<void>;
  label(): string | null;
  dir(path: readonly string[]): Promise<DirRef | null>;
  backupSession(write: boolean): Promise<BackupLocationSession | null>;
  images(): Promise<Pick<BackupFolder, 'read'> | null>;
  onChange(fn: () => void): Unsubscribe;
}
export interface BackupLocationSession {
  readonly root: DirRef;
  readonly readOnly: boolean;
  readonly auto: BackupFolder;
  readonly images: Pick<BackupFolder, 'read' | 'write'> | null;
  recorded(): Promise<string | null>;
  record(snapshot: string): Promise<void>;
}
export interface BackupFolder {
  list(): Promise<Array<{ name: string; size: number; modified: number }>>;
  read(name: string): Promise<File | null>;
  write(name: string, data: Blob): Promise<void>;
  remove(name: string): Promise<void>;
}

export type InstallState = 'none' | 'ready' | 'installed';
export interface InstallHost {
  state(): InstallState;
  offline(): boolean;
  readonly browser: 'chrome' | 'edge' | null;
  prompt(): Promise<boolean>;
  onChange(fn: () => void): Unsubscribe;
}

export interface PlatformHost {
  readonly kind: 'web' | 'tauri';
  readonly files: FileHost;
  readonly data: DataDirHost;
  readonly windows: WindowHost;
  readonly system: SystemHost;
  readonly install: InstallHost;
}
