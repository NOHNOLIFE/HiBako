import { digest, packIdentity, samePack } from '../core/match.ts';

export { packIdentity, samePack };
export const joinParts = (parts: readonly Blob[]): Blob => (parts.length === 1 ? parts[0] : new Blob([...parts]));
export const packFingerprint = async (name: string, data: Blob): Promise<string> => (await digest(data)) + ':' + name;
export const packSize = (fp: string): number | null => {
  const m = /^[^:]*:(\d+)(?::|$)/.exec(fp);
  return m ? +m[1] : null;
};
export const packName = (fp: string): string | null => /^[^:]*:\d+:(.+)$/.exec(fp)?.[1] ?? null;
export function pickPack<T>(fp: string, list: readonly T[], fpOf: (x: T) => string): T | undefined {
  const hits = list.filter((x) => samePack(fpOf(x), fp));
  return hits.find((x) => fpOf(x) === fp) ?? hits[0];
}
