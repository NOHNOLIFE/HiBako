import type { BackupFolder } from '../types/platform.ts';
import type { BackupStamp } from '../types/autobackup.ts';
import { APP as BACKUP_APP, FORMAT } from './backup.ts';
import { isVersion } from './news.ts';
import { SCHEMA_VERSION } from './normalize.ts';

export type EventKind = 'upgrade' | 'restore' | 'clear' | 'shrink';
export type AutoKind = 'latest' | 'day' | EventKind;
export const LATEST = 'latest.json',
  BROKEN = 'latest.broken.json',
  KEEP_DAYS = 14,
  KEEP_EVENTS = 5;
const APP = JSON.stringify({ app: BACKUP_APP }).slice(0, -1) + ',',
  HEAD = 2048;
const pad = (n: number) => String(n).padStart(2, '0');
export function snapshotId(at: number, unique = crypto.randomUUID().replaceAll('-', '')): string {
  const d = new Date(at);
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}${String(d.getMilliseconds()).padStart(3, '0')}-${unique}`;
}
const DAY = /^day-(\d{4})-(\d{2})-(\d{2})\.json$/;
const EVENT = /^(upgrade|shrink)-(\d{4})(\d{2})(\d{2})-(?:[01]\d|2[0-3])[0-5]\d[0-5]\d\d{3}-[a-f0-9]{32}\.json$/;
function validDay(y: string, m: string, d: string): boolean {
  const date = new Date(Date.UTC(+y, +m - 1, +d));
  return date.getUTCFullYear() === +y && date.getUTCMonth() === +m - 1 && date.getUTCDate() === +d;
}
export function kindOf(name: string): AutoKind | null {
  if (name === LATEST) return 'latest';
  const day = DAY.exec(name);
  if (day && validDay(day[1], day[2], day[3])) return 'day';
  const explicit = /^(restore|clear)-[0-9a-f]{32}\.json$/.exec(name);
  if (explicit) return explicit[1] as 'restore' | 'clear';
  const m = EVENT.exec(name);
  return m && validDay(m[2], m[3], m[4]) ? (m[1] as EventKind) : null;
}
export function fileName(kind: AutoKind, id: string): string {
  if (kind === 'latest') return LATEST;
  if (kind === 'day') return `day-${id.slice(0, 4)}-${id.slice(4, 6)}-${id.slice(6, 8)}.json`;
  return kind + '-' + (kind === 'restore' || kind === 'clear' ? id.slice(-32) : id) + '.json';
}
export const shrunk = (before: number, now: number): boolean => before >= 10 && now < before / 2;

interface Peek {
  schemaVersion: number;
  exported: number;
  count: number;
  version: string;
  snapshot: string;
  target: string;
  bytes: number;
  library: BackupStamp;
}
function prefix(snapshot: string, target: string, bytes: number): string {
  return APP + JSON.stringify({ snapshot, target, bytes }).slice(1, -1) + ',';
}
export function peek(head: string): Peek | null {
  const end = head.indexOf(',"storage":');
  if (!head.startsWith(APP) || end < 0) return null;
  try {
    const { format, schemaVersion, exported, count, version, snapshot, target, bytes, library } = JSON.parse(
      head.slice(0, end) + '}',
    );
    const kind = typeof target === 'string' && kindOf(target);
    if (
      format !== FORMAT ||
      !Number.isInteger(schemaVersion) ||
      schemaVersion < 1 ||
      schemaVersion > SCHEMA_VERSION ||
      !kind ||
      typeof snapshot !== 'string' ||
      !kindOf(fileName('shrink', snapshot)) ||
      typeof library?.instanceId !== 'string' ||
      !library.instanceId ||
      !Number.isSafeInteger(library.epoch) ||
      library.epoch < 0 ||
      !Number.isSafeInteger(library.backupRevision) ||
      library.backupRevision < 0 ||
      target !== fileName(kind, snapshot) ||
      !Number.isSafeInteger(bytes) ||
      bytes <= 0 ||
      !Number.isSafeInteger(count) ||
      count < 0 ||
      !isVersion(version) ||
      !Number.isFinite(Date.parse(exported)) ||
      !head.startsWith(prefix(snapshot, target, bytes))
    )
      return null;
    return { schemaVersion, exported: Date.parse(exported), count, version, snapshot, target, bytes, library };
  } catch {
    return null;
  }
}
export interface Publication {
  head: Peek;
  body: Blob;
}
export async function publication(file: File): Promise<Publication> {
  const head = peek(await file.slice(0, HEAD).text());
  if (
    !head ||
    head.target !== file.name ||
    prefix(head.snapshot, head.target, head.bytes).length + head.bytes !== file.size
  )
    throw new Error('Invalid backup: ' + file.name);
  return { head, body: file.slice(-head.bytes) };
}
export async function artifact(blob: Blob, id: string, target: string, count: number, version: string): Promise<Blob> {
  const body = blob.slice(APP.length);
  const head = peek(await packaged(body, id, target).slice(0, HEAD).text());
  if (!head || head.schemaVersion !== SCHEMA_VERSION || head.count !== count || head.version !== version)
    throw new Error('Invalid backup');
  return body;
}
export function packaged(body: Blob, snapshot: string, target: string): Blob {
  return new Blob([prefix(snapshot, target, body.size), body], { type: 'application/json' });
}
export async function existing(dir: BackupFolder, name: string): Promise<Publication | null> {
  const file = await dir.read(name);
  return file?.size ? publication(file) : null;
}

const above = (head: string, key: string, max: number): boolean =>
  Number(new RegExp(`"${key}":(\\d+)`).exec(head)?.[1]) > max;
export async function readLatest(dir: BackupFolder): Promise<Publication | 'newer' | null> {
  const file = await dir.read(LATEST);
  if (!file?.size) return null;
  const head = await file.slice(0, HEAD).text();
  if (head.startsWith(APP) && (above(head, 'format', FORMAT) || above(head, 'schemaVersion', SCHEMA_VERSION)))
    return 'newer';
  return publication(file).catch(async () => {
    await dir.write(BROKEN, file);
    return null;
  });
}

type Entry = { name: string; modified: number };
export function prune(entries: readonly Entry[], keep: ReadonlySet<string>): string[] {
  const groups = new Map<AutoKind, Entry[]>();
  for (const entry of entries) {
    const kind = kindOf(entry.name);
    if (!kind || kind === 'latest') continue;
    const group = groups.get(kind) ?? [];
    group.push(entry);
    groups.set(kind, group);
  }
  return [...groups].flatMap(([kind, group]) =>
    group
      .sort(
        (a, b) =>
          Number(keep.has(b.name)) - Number(keep.has(a.name)) ||
          (kind === 'day' ? 0 : b.modified - a.modified) ||
          b.name.localeCompare(a.name),
      )
      .slice(kind === 'day' ? KEEP_DAYS : KEEP_EVENTS)
      .map((e) => e.name),
  );
}
export async function rotate(dir: BackupFolder, keep: ReadonlySet<string>): Promise<void> {
  const entries = await dir.list(),
    kinds = new Set(prune(entries, keep).map(kindOf));
  if (!kinds.size) return;
  const listed = new Set(entries.map((e) => e.name));
  for (const name of keep) if (!listed.has(name)) throw new Error('Incomplete backup list');
  const readable: Entry[] = [];
  for (const e of entries)
    if (kinds.has(kindOf(e.name)) && (await existing(dir, e.name).catch(() => null))) readable.push(e);
  for (const name of prune(readable, keep)) await dir.remove(name);
}
