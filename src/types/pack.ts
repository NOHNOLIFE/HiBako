import type { EpochMs } from './model.ts';

export type PackFormat = 'zip' | 'rar' | '7z';

export type PackAccess = 'direct' | 'seekable' | 'stream';

export interface PackEntry {
  readonly path: string;
  readonly size: number;
  readonly packed: number;
  readonly lastModified?: EpochMs;
  readonly encrypted: boolean;
  readonly access: PackAccess;
  readonly unsupported?: true;
}

export interface PackIndex {
  readonly format: PackFormat;
  readonly directoryHash?: string;
  readonly volumes?: number;
  readonly entries: readonly PackEntry[];
  readonly encrypted: boolean;
  readonly encryptedNames: boolean;
}

export interface ByteSource {
  readonly size: number;
  readonly access: PackAccess;
  readonly blob?: Blob;
  read(start: number, end: number, signal?: AbortSignal): Promise<Uint8Array>;
  stream(start?: number, signal?: AbortSignal): ReadableStream<Uint8Array>;
  reached?(): number;
}

export interface PasswordError extends Error {
  name: 'PasswordError';
}

export interface PackReader {
  readonly index: PackIndex;
  open(entry: PackEntry, password?: string): Promise<ByteSource>;
  checkPassword(password: string): Promise<boolean>;
  close(): void;
}

export type OpenPack = (
  parts: readonly Blob[],
  opts?: { password?: string; signal?: AbortSignal },
) => Promise<PackReader>;

export interface PackCache {
  get(pack: string, entry: string, offset: number): Promise<File | null>;
  put(pack: string, entry: string, offset: number, data: Blob, signal?: AbortSignal): Promise<boolean>;
  guard(pack: string, entry: string, near: () => readonly [number, number]): () => void;
  hold(pack: string): () => void;
  drop(pack: string): Promise<void>;
  packs(): Promise<string[]>;
  usage(): Promise<number>;
  clear(): Promise<void>;
}

export interface StreamHost {
  url(src: ByteSource, info: { name: string; mime?: string }): StreamUrl | null;
}
export interface StreamUrl {
  readonly url: string;
  release(): void;
}
