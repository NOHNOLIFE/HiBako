export interface KeyLike {
  key: string;
  code?: string;
}

export function volumeKey(e: KeyLike): -1 | 0 | 1 {
  const k = e.key.toLowerCase();
  if (k === 'q' || k === ';' || e.code === 'Semicolon') return -1;
  if (k === 'e' || k === "'" || e.code === 'Quote') return 1;
  return 0;
}
