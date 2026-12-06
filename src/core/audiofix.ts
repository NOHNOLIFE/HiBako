export const FALLBACK_CODECS = ['ac3', 'eac3', 'dts'] as const;
export type FallbackCodec = (typeof FALLBACK_CODECS)[number];
export const NO_AUDIO = 'none';
export const UNKNOWN = 'unknown';

const SNIFF = /\.(?:mkv|mp4|m4v|mov)$/i;
export const sniffable = (name: string, mime?: string): boolean => SNIFF.test(name) && !/webm/i.test(mime ?? '');

const TOKEN = /^[a-z0-9-]+$/;
export const acRecord = (stamp: string, codec: string): string => stamp + '=' + codec;
export function recordedCodec(ac: unknown, stamp: string | null | undefined): string | null {
  if (typeof ac !== 'string' || !stamp) return null;
  const at = ac.lastIndexOf('=');
  if (at < 1 || ac.slice(0, at) !== stamp) return null;
  const codec = ac.slice(at + 1);
  return TOKEN.test(codec) ? codec : null;
}
export const isFallbackCodec = (codec: string | null | undefined): codec is FallbackCodec =>
  !!codec && (FALLBACK_CODECS as readonly string[]).includes(codec);

export function firstStep(codec: string | null): 'skip' | 'probe' | 'prepare' {
  if (codec === null) return 'probe';
  return isFallbackCodec(codec) ? 'prepare' : 'skip';
}
export const needsFallback = (codec: string | null, decodable: boolean): boolean =>
  isFallbackCodec(codec) && !decodable;
