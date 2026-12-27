import type { DirRef } from '../../types/model.ts';
import type { BackupFolder, DataDirHost, DataDirState, MessageChannelHost } from '../../types/platform.ts';
import type { Unsubscribe } from '../../types/storage.ts';
import { withTimeout } from '../../core/async.ts';
import { createIdbStore } from './idbStore.ts';
import type { MetaStore } from './idbStore.ts';

export const LAYOUT = 1;
const KEY = 'dataDir',
  PUBLICATION = 'autoBackupPublication',
  ROOT = 'HiBako',
  MANIFEST = 'hibako.json',
  WAIT = 3000;

type Mode = { mode: 'readwrite' };
interface PermHandle {
  queryPermission?(desc: Mode): Promise<PermissionState>;
  requestPermission?(desc: Mode): Promise<PermissionState>;
}
type Picker = (opts: { id?: string; mode?: 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
type Saved = { kind: 'dir'; handle: FileSystemDirectoryHandle; label: string } | { kind: 'opfs' };
interface Manifest {
  app: 'HiBako';
  layout: number;
  created: number;
}

export const dirHandle = (ref: DirRef): FileSystemDirectoryHandle => ref as unknown as FileSystemDirectoryHandle;
const refOf = (h: FileSystemDirectoryHandle): DirRef => h as unknown as DirRef;
const perm = (h: FileSystemDirectoryHandle): PermHandle => h as unknown as PermHandle;
const named = (name: string, message = name) => Object.assign(new Error(message), { name });

const notFound = (e: unknown) => (e as { name?: string } | null)?.name === 'NotFoundError';
async function readManifest(dir: FileSystemDirectoryHandle): Promise<Manifest | null> {
  const file = await folder(dir).read(MANIFEST);
  if (!file?.size) return null;
  const m = JSON.parse(await file.text()) as Manifest;
  if (!m || m.app !== 'HiBako' || !Number.isInteger(m.layout) || m.layout < 1) throw named('DataDirInvalidError');
  return m;
}
async function writeManifest(dir: FileSystemDirectoryHandle): Promise<void> {
  const manifest: Manifest = { app: 'HiBako', layout: LAYOUT, created: Date.now() };
  await folder(dir).write(MANIFEST, new Blob([JSON.stringify(manifest, null, 2)]));
}
async function adopt(dir: FileSystemDirectoryHandle): Promise<FileSystemDirectoryHandle> {
  let root = dir,
    m = await readManifest(dir);
  if (!m) {
    root = await dir.getDirectoryHandle(ROOT, { create: true });
    m = await readManifest(root);
    if (!m) await writeManifest(root);
  }
  if (m && m.layout > LAYOUT) throw named('DataDirNewerError', 'data folder layout ' + m.layout);
  return root;
}
const OPFS: Saved = { kind: 'opfs' };
const hasOpfs = () =>
  typeof navigator.storage?.getDirectory === 'function' &&
  typeof FileSystemFileHandle !== 'undefined' &&
  'createWritable' in FileSystemFileHandle.prototype;
const picker = () => (window as unknown as { showDirectoryPicker?: Picker }).showDirectoryPicker;
const opfsRoot = async () => (await navigator.storage.getDirectory()).getDirectoryHandle(ROOT, { create: true });
async function granted(h: FileSystemDirectoryHandle): Promise<boolean> {
  const q = perm(h).queryPermission;
  if (!q) return true;
  return (await withTimeout(q.call(h, { mode: 'readwrite' }), WAIT)) === 'granted';
}

function folder(dir: FileSystemDirectoryHandle, writable = true): BackupFolder {
  return {
    async list() {
      const out: Array<{ name: string; size: number; modified: number }> = [];
      for await (const h of (dir as unknown as { values(): AsyncIterable<FileSystemHandle> }).values()) {
        if (h.kind !== 'file') continue;
        const f = await withTimeout((h as FileSystemFileHandle).getFile(), WAIT);
        out.push({ name: h.name, size: f.size, modified: f.lastModified });
      }
      return out;
    },
    async read(name) {
      const handle = await withTimeout(dir.getFileHandle(name), WAIT).catch((e) => {
        if (notFound(e)) return null;
        throw e;
      });
      return handle && withTimeout(handle.getFile(), WAIT);
    },
    async write(name, data) {
      if (!writable) throw named('NoModificationAllowedError');
      const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
      try {
        await w.write(data);
        await w.close();
      } catch (e) {
        await w.abort().catch(() => {});
        throw e;
      }
    },
    async remove(name) {
      if (!writable) throw named('NoModificationAllowedError');
      await dir.removeEntry(name).catch((e) => {
        if (!notFound(e)) throw e;
      });
    },
  };
}

export interface DataDirDeps {
  meta?: MetaStore;
  channel: () => MessageChannelHost | null;
}

export function createDataDir({ meta, channel: open }: DataDirDeps): DataDirHost {
  let store = meta,
    channel: MessageChannelHost | null | undefined;
  const db = () => (store ??= createIdbStore().meta);
  let saved: Saved | null | undefined,
    loading: Promise<Saved | null> | null = null,
    root: Promise<FileSystemDirectoryHandle | null> | null = null;
  const fns = new Set<() => void>();
  const fire = () => {
    for (const fn of [...fns]) fn();
  };
  const forget = () => {
    saved = undefined;
    loading = root = null;
  };
  const listen = () => {
    if (channel !== undefined) return;
    channel = open();
    channel?.onMessage((m) => {
      if (m === 'changed') {
        forget();
        fire();
      }
    });
  };
  function load(): Promise<Saved | null> {
    listen();
    if (saved !== undefined) return Promise.resolve(saved);
    return (loading ??= withTimeout(db().get(KEY), WAIT)
      .then((v) => (saved = (v as Saved | undefined) ?? null))
      .catch(() => {
        loading = null;
        return null;
      }));
  }
  const effective = async (): Promise<Saved | null> => (await load()) ?? (hasOpfs() ? OPFS : null);
  async function located(s: Saved | null): Promise<FileSystemDirectoryHandle | null> {
    if (!s) return null;
    return s.kind === 'opfs' ? opfsRoot() : s.handle;
  }
  async function same(a: Saved | null, b: Saved): Promise<boolean> {
    if (!a || a.kind !== b.kind) return false;
    if (a.kind === 'opfs' || b.kind === 'opfs') return true;
    return a.handle.isSameEntry(b.handle).catch(() => false);
  }
  async function switchTo(next: Saved | null): Promise<void> {
    const prev = await effective(),
      to = next ?? (hasOpfs() ? OPFS : null);
    if (prev && !(to && (await same(prev, to))))
      try {
        const old = await located(prev);
        if (old && (await granted(old)) && (await readManifest(old))?.layout === LAYOUT)
          await old.removeEntry('cache', { recursive: true });
      } catch {
      }
    await (next ? db().put(KEY, next) : db().delete(KEY));
    saved = next;
    loading = root = null;
    channel?.post('changed');
    fire();
  }
  async function rootDir(): Promise<FileSystemDirectoryHandle | null> {
    const s = await effective();
    const h = await located(s).catch(() => null);
    if (!h || !(await granted(h).catch(() => false))) return null;
    root ??= (s?.kind === 'opfs' ? navigator.storage.getDirectory().then(adopt) : adopt(h)).catch(() => null);
    const r = await root;
    if (!r) root = null;
    return r;
  }

  async function openBackups(write: boolean) {
    const s = (await withTimeout(db().get(KEY), WAIT)) as Saved | undefined;
    const child = async (parent: FileSystemDirectoryHandle, name: string) => {
      try {
        const open = parent.getDirectoryHandle(name, { create: write });
        return await (write ? open : withTimeout(open, WAIT));
      } catch (e) {
        if (!write && notFound(e)) return null;
        throw e;
      }
    };
    const local = !s || s.kind === 'opfs';
    const root = local ? hasOpfs() && (await child(await navigator.storage.getDirectory(), ROOT)) : s.handle;
    if (!root) return null;
    if (!(await granted(root))) {
      if (write) throw named('NotAllowedError');
      return null;
    }
    const manifest = await readManifest(root);
    if (!manifest) {
      if (!local || !write) return null;
      await writeManifest(root);
    }
    const newer = !!manifest && manifest.layout > LAYOUT;
    if (newer && write) throw named('DataDirNewerError');
    const backups = await child(root, 'backups');
    if (!backups) return null;
    return { root, open: (name: string) => child(backups, name) };
  }
  const backupSession: DataDirHost['backupSession'] = async (write) => {
    const location = await openBackups(write);
    if (!location) return null;
    const { root, open } = location,
      auto = await open('auto');
    if (!auto) return null;
    const images = await open('images').catch(() => null);
    return {
      root: refOf(root),
      readOnly: !write,
      auto: folder(auto, write),
      images: images && folder(images, write),
      async recorded() {
        const last = (await withTimeout(db().get(PUBLICATION), WAIT)) as
          { root: FileSystemDirectoryHandle; snapshot: string } | undefined;
        return last && (await withTimeout(root.isSameEntry(last.root), WAIT)) ? last.snapshot : null;
      },
      async record(snapshot) {
        if (!write) throw named('NoModificationAllowedError');
        await db().put(PUBLICATION, { root, snapshot });
      },
    };
  };

  const host: DataDirHost = {
    async state(): Promise<DataDirState> {
      const s = await effective();
      if (!s) return 'none';
      if (s.kind === 'opfs') return 'opfs';
      return (await granted(s.handle)) ? 'granted' : 'prompt';
    },
    async choose() {
      const pick = picker();
      if (!pick) return false;
      let dir: FileSystemDirectoryHandle;
      try {
        dir = await pick.call(window, { id: 'mv-datadir', mode: 'readwrite' });
      } catch (e) {
        if ((e as { name?: string } | null)?.name === 'AbortError') return false;
        throw e;
      }
      const handle = await adopt(dir);
      await switchTo({ kind: 'dir', handle, label: dir.name });
      return true;
    },
    async restore() {
      const s = await load();
      if (s?.kind !== 'dir') return !!(await effective());
      const req = perm(s.handle).requestPermission;
      const ok = !req || (await req.call(s.handle, { mode: 'readwrite' }).catch(() => 'denied')) === 'granted';
      if (ok) {
        root = null;
        channel?.post('changed');
        fire();
      }
      return ok;
    },
    canChoose: () => typeof picker() === 'function',
    async reset() {
      if ((await load())?.kind === 'dir') await switchTo(null);
    },
    label: () => (saved?.kind === 'dir' ? saved.label : null),
    async dir(path) {
      let h = await rootDir();
      try {
        for (const name of path) h = h && (await h.getDirectoryHandle(name, { create: true }));
      } catch {
        return null;
      }
      return h && refOf(h);
    },
    backupSession,
    async images() {
      const location = await openBackups(false);
      const images = await location?.open('images');
      return images ? folder(images, false) : null;
    },
    onChange(fn): Unsubscribe {
      fns.add(fn);
      return () => void fns.delete(fn);
    },
  };
  return host;
}
