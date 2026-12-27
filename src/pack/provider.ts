import type { Book, DirRef, FileRef, Page, Source } from '../types/model.ts';
import type {
  FileStat,
  HeadResource,
  ImageBlobResource,
  MediaResource,
  OpenOptions,
  PackIssue,
  PackMediaInfo,
  RawResource,
  RefPermission,
  ResourceInfo,
  ScanGroup,
  ScanOptions,
  SourceProvider,
  TextResource,
} from '../types/provider.ts';
import type { ByteSource, OpenPack, PackCache, PackEntry, StreamHost } from '../types/pack.ts';
import type { Sliced } from './slices.ts';
import { withTimeout } from '../core/async.ts';
import { blobMedia, mediaLease } from '../core/resource.ts';
import { fileOf, kindOf } from '../core/model.ts';
import { sourceOf } from '../core/sources.ts';
import { probeAll } from '../core/status.ts';
import { isDead, isStuck, timed } from '../core/handles.ts';
import type { PackScanner } from '../core/scan.ts';
import { inputParts, listDir, scan } from '../core/scan.ts';
import { aborted, errName, isBrokenPack, notFound, notReadable, passwordError } from './errors.ts';
import { createSessions } from './sessions.ts';
import type { Session } from './sessions.ts';
import type { CompareFiles } from './binding.ts';
import { mimeOf } from './mime.ts';
import { isPackDir, isPackRef, joinPath, packDriver } from './tree.ts';
import type { PackDir, PackFile } from './tree.ts';
import { verifiedPlans, volumeIssue } from './volumes.ts';

export interface PackDeps {
  getFile(ref: FileRef): Promise<File>;
  cache(): Promise<PackCache | null>;
  stream: StreamHost;
  password(src: Source, fingerprint: string): Promise<string[]>;
  open?: OpenPack;
  compare?: CompareFiles;
  sources?(): Iterable<Source>;
  changed?(src: Source, fingerprint: string, version: string, encrypted: boolean): void;
  broken?(src: Source): void;
  permission?(ref: FileRef, ask: boolean): Promise<RefPermission>;
}
export const PACK_LIMITS = {
  sessions: 4,
  read: 20000,
  recheck: 2000,
  bigMedia: 5 * 1024 ** 3,
  peek: 256 * 1024 ** 2,
};
export interface PackProvider extends SourceProvider, PackScanner {
  readonly kind: 'pack';
  unlock(src: Source, candidates: readonly string[]): Promise<string | null>;
  close(): void;
}

const toBuffer = (u8: Uint8Array): ArrayBuffer =>
  u8.buffer instanceof ArrayBuffer && u8.byteOffset === 0 && u8.byteLength === u8.buffer.byteLength
    ? u8.buffer
    : u8.slice().buffer;
export function createPackProvider(deps: PackDeps): PackProvider {
  const getFile = async (ref: FileRef) => {
    if (!ref.temporary) return deps.getFile(ref);
    const file = inputParts.get(ref);
    if (!file) throw notFound();
    return file;
  };
  const sessions = createSessions({ ...deps, getFile }, PACK_LIMITS),
    { sessionOf } = sessions;
  async function locate(book: Book, page: Page, name?: string): Promise<{ s: Session; src: Source; f: PackFile }> {
    const src = sourceOf(book, page);
    if (!src) throw notFound();
    const s = await sessionOf(src).catch(async (e) => {
        if (errName(e) === 'NotAllowedError' || errName(e) === 'SecurityError') await probeAll([book]);
        throw e;
      }),
      f = s.tree.file(joinPath(src.locator?.uri ?? '', name ?? fileOf(page)));
    if (!f) throw notFound();
    return { s, src, f };
  }
  async function byteSource(s: Session, src: Source, entry: PackEntry): Promise<ByteSource> {
    if (!entry.encrypted) return s.reader.open(entry);
    const tried = new Set<string>();
    const attempt = async (pw: string | undefined): Promise<ByteSource | null> => {
      if (pw == null || tried.has(pw)) return null;
      tried.add(pw);
      try {
        const b = await s.reader.open(entry, pw);
        s.pw = pw;
        return b;
      } catch (e) {
        if (errName(e) === 'PasswordError') return null;
        throw e;
      }
    };
    for (const pw of [s.pw, src.pass]) {
      const b = await attempt(pw);
      if (b) return b;
    }
    for (const pw of await deps.password(src, s.fp)) {
      const b = await attempt(pw);
      if (b) return b;
    }
    throw passwordError();
  }
  async function inMemory(bs: ByteSource, end: number, signal?: AbortSignal): Promise<Uint8Array> {
    const ac = new AbortController(),
      stop = (): void => ac.abort();
    if (signal?.aborted) throw aborted();
    signal?.addEventListener('abort', stop, { once: true });
    try {
      return await withTimeout(bs.read(0, end, ac.signal), PACK_LIMITS.read);
    } catch (e) {
      ac.abort();
      throw e;
    } finally {
      signal?.removeEventListener('abort', stop);
    }
  }
  function infoOf(s: Session, f: PackFile): ResourceInfo & { size: number; lastModified: number } {
    const lastModified = f.entry.lastModified ?? s.modified,
      mime = mimeOf(f.name);
    return {
      name: f.name,
      stamp: lastModified + ':' + f.entry.size,
      size: f.entry.size,
      lastModified,
      ...(mime ? { mime } : {}),
    };
  }
  const typed = (blob: Blob, mime: string | undefined): Blob => (mime ? blob.slice(0, blob.size, mime) : blob);
  const driver = packDriver(async (f) => {
    const s = sessions.forTree(f.tree);
    if (!s || s.closed) throw notFound('pack closed');
    if (f.entry.access !== 'direct') throw notReadable('pack entry is not stored');
    const bs = await s.reader.open(f.entry);
    return new File([bs.blob!], f.name, { lastModified: infoOf(s, f).lastModified, type: mimeOf(f.name) ?? '' });
  });
  async function* groups(s: Session, dir: PackDir, opts?: ScanOptions, refs = s.refs): AsyncGenerator<ScanGroup> {
    const cut = dir.path.lastIndexOf('/'),
      title = s.tree.root.name,
      base = dir === s.tree.root ? '' : cut < 0 ? title : title + '/' + dir.path.slice(0, cut);
    let held: ScanGroup | null = null;
    for await (const g of scan(dir, base, opts?.odd ?? null, driver)) {
      const { dir: d, ...rest } = g;
      if (isPackDir(d))
        for (const page of g.pages) {
          const f = s.tree.file(joinPath(d.path, page.name));
          if (f) page.lastModified = infoOf(s, f).lastModified;
        }
      if (held) yield held;
      held = {
        ...rest,
        locator: {
          provider: 'pack',
          uri: isPackDir(d) ? d.path : '',
          fingerprint: s.fp,
          ...s.binding,
          version: s.version,
        },
        file: refs,
        ...(s.reader.index.encrypted ? { encrypted: true as const } : {}),
      };
    }
    if (held) yield { ...held, packEnd: true };
  }
  const issue = (opts: ScanOptions | undefined, x: PackIssue): void => {
    opts?.packIssues?.push(x);
  };
  function mediaIssues(s: Session): { big: number; unsupported: number } {
    let big = 0,
      unsupported = 0;
    for (const e of s.reader.index.entries) {
      const kind = kindOf(e.path.slice(e.path.lastIndexOf('/') + 1));
      if (kind !== 'video' && kind !== 'audio') continue;
      if (e.unsupported) unsupported++;
      else if (kind === 'video' && e.access !== 'direct' && e.size > PACK_LIMITS.bigMedia) big++;
    }
    return { big, unsupported };
  }

  return {
    kind: 'pack',
    async *scanEntries(entries, opts) {
      const files = entries.filter((e): e is FileRef => e.kind === 'file'),
        plans = await verifiedPlans(files, getFile);
      for (const set of plans) {
        opts?.signal?.throwIfAborted();
        const problem = volumeIssue(set);
        if (problem) {
          issue(opts, problem);
          continue;
        }
        let s: Session;
        try {
          s = await sessions.scan(set, plans.length === 1, opts?.signal);
          opts?.signal?.throwIfAborted();
        } catch (e) {
          opts?.signal?.throwIfAborted();
          issue(opts, volumeIssue(set, e)!);
          continue;
        }
        if (opts?.packIssues) {
          const { big, unsupported } = mediaIssues(s);
          if (big || unsupported)
            issue(opts, { name: set.name, ...(big ? { big } : {}), ...(unsupported ? { unsupported } : {}) });
        }
        yield* groups(s, s.tree.root, opts, set.parts);
      }
    },
    async *scanDir(dir, opts) {
      const s = isPackDir(dir) ? sessions.forTree(dir.tree) : undefined;
      if (s && !s.closed && isPackDir(dir)) yield* groups(s, dir, opts);
    },
    scanLoose: async () => [],
    listDir: (dir, ask) => (isPackDir(dir) ? listDir(dir, ask, driver) : Promise.resolve('gone')),
    async listSource(src, force) {
      try {
        const s = await sessionOf(src, false, force),
          d = s.tree.dir(src.locator?.uri ?? '');
        if (!d) return 'gone';
        const result = await listDir(d, false, driver);
        if (typeof result !== 'string')
          result.times = new Map(
            result.names.map((name) => [name, infoOf(s, s.tree.file(joinPath(d.path, name))!).lastModified]),
          );
        return result;
      } catch (e) {
        const n = errName(e);
        if (n === 'NotAllowedError' || n === 'SecurityError') return 'denied';
        if (isBrokenPack(e)) return 'broken';
        if (n === 'NotReadableError' || n === 'TimeoutError' || n === 'AbortError') return 'retry';
        throw e;
      }
    },
    probe: async () => {},
    isDead: (ref) => !isPackRef(ref) && isDead(ref),
    isStuck: (ref) => !isPackRef(ref) && isStuck(ref),
    async sameEntry(a, b) {
      if (a === b) return true;
      return isPackRef(a) && isPackRef(b) && a.kind === b.kind && a.tree === b.tree && a.path === b.path;
    },
    async queryAccess(ref) {
      if (isPackRef(ref) || ref.kind !== 'file' || !deps.permission) return 'granted';
      const ask = deps.permission;
      return timed(ref, () => ask(ref, false)).catch(() => null);
    },
    async requestAccess(ref) {
      if (isPackRef(ref) || ref.kind !== 'file' || !deps.permission) return 'granted';
      return deps.permission(ref, true).catch((): RefPermission => 'denied');
    },
    async fileIn(dir: DirRef, name: string) {
      return driver.getFile(await driver.child(dir, name));
    },
    async fileNames(dir) {
      return isPackDir(dir) ? dir.kids.filter((k) => k.kind === 'file').map((k) => k.name) : [];
    },

    async openImage(book, page, opts): Promise<ImageBlobResource> {
      const { s, src, f } = await locate(book, page),
        info = infoOf(s, f);
      try {
        const bs = await byteSource(s, src, f.entry);
        const blob = bs.blob
          ? typed(bs.blob, info.mime)
          : new Blob([toBuffer(await inMemory(bs, bs.size, opts?.signal))], info.mime ? { type: info.mime } : {});
        return { ...info, kind: 'blob', blob };
      } catch (e) {
        if (errName(e) === 'NotReadableError' && e && typeof e === 'object')
          Object.assign(e, {
            pack: { size: f.entry.size, ...(f.entry.unsupported ? { unsupported: true as const } : {}) },
          });
        throw e;
      }
    },
    async openText(book, page, sidecar, opts): Promise<TextResource | null> {
      const name = sidecar.kind === 'pbf' ? page.pbf?.file : sidecar.file;
      if (!name) return null;
      const { s, src, f } = await locate(book, page, name),
        bs = await byteSource(s, src, f.entry);
      return {
        ...infoOf(s, f),
        bytes: async () => (bs.blob ? bs.blob.arrayBuffer() : toBuffer(await inMemory(bs, bs.size, opts?.signal))),
      };
    },
    async stat(book, page): Promise<FileStat> {
      const { s, f } = await locate(book, page),
        { size, lastModified } = infoOf(s, f);
      return { size, lastModified };
    },
    async openHead(book, page, bytes, opts): Promise<HeadResource> {
      const { s, src, f } = await locate(book, page),
        bs = await byteSource(s, src, f.entry),
        n = Math.min(bytes, bs.size);
      return {
        ...infoOf(s, f),
        bytes: async () =>
          bs.blob ? bs.blob.slice(0, n).arrayBuffer() : toBuffer(await inMemory(bs, n, opts?.signal)),
      };
    },
    async openRaw(book, page, opts?: OpenOptions): Promise<RawResource> {
      const { s, src, f } = await locate(book, page),
        bs = await byteSource(s, src, f.entry);
      if (opts?.signal?.aborted) throw aborted();
      return {
        name: f.name,
        size: f.entry.size,
        stream: () => bs.stream(0, opts?.signal),
        ...(bs.blob && { blob: bs.blob }),
      };
    },
    async openMedia(book, page, opts?: OpenOptions): Promise<MediaResource> {
      if (opts?.signal?.aborted) throw aborted();
      const { s, src, f } = await locate(book, page);
      const check = (): void => {
        if (opts?.signal?.aborted || s.closed) throw aborted();
      };
      check();
      const info = infoOf(s, f),
        cache = await deps.cache().catch(() => null);
      check();
      let sliced: Sliced | null = null;
      const pack: PackMediaInfo = {
        size: f.entry.size,
        cache: !!cache,
        ...(f.entry.unsupported ? { unsupported: true as const } : {}),
        unpacked: () => sliced?.reached() ?? 0,
        broken: () => !!sliced?.broken(),
      };
      const tagged = (e: unknown): unknown => (e && typeof e === 'object' ? Object.assign(e, { pack }) : e);
      let bs: ByteSource;
      try {
        bs = await byteSource(s, src, f.entry);
      } catch (e) {
        throw tagged(e);
      }
      check();
      if (bs.blob) return blobMedia(info, typed(bs.blob, info.mime));
      if (!opts?.play && f.entry.size > PACK_LIMITS.peek)
        throw tagged(notReadable('pack entry too big to unpack for a frame'));
      const meta = { name: info.name, ...(info.mime ? { mime: info.mime } : {}) };
      try {
        sliced = bs.access === 'stream' ? s.slices.open(s.cacheKey, f.entry.path, bs, cache, !!opts?.play) : null;
        const st = deps.stream.url(sliced?.source ?? bs, meta);
        if (!st) throw notReadable('pack entry needs streaming playback');
        s.pins++;
        return mediaLease({
          ...info,
          pack,
          url: () => st.url,
          release() {
            try {
              st.release();
            } finally {
              try {
                sliced?.release();
              } finally {
                sessions.unpin(s);
              }
            }
          },
        });
      } catch (e) {
        sliced?.release();
        throw tagged(e);
      }
    },
    async unlock(src, candidates) {
      const s = await sessionOf(src);
      if (!s.reader.index.encrypted) return '';
      if (s.pw != null) return s.pw;
      for (const pw of new Set(candidates))
        if (pw && (await s.reader.checkPassword(pw).catch(() => false))) return (s.pw = pw);
      return null;
    },
    close() {
      sessions.close();
    },
  };
}
