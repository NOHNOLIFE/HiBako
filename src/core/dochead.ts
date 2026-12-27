export const HEAD_BYTES = 4096;

export function wholeHead(bytes: Uint8Array, complete: boolean): Uint8Array {
  if (complete) return bytes;
  if (
    (bytes[0] === 0xff && bytes[1] === 0xfe) ||
    (bytes[0] === 0xfe && bytes[1] === 0xff) ||
    bytes.subarray(0, 64).includes(0)
  )
    return bytes.subarray(0, bytes.length & ~1);
  const nl = bytes.lastIndexOf(10);
  if (nl >= bytes.length / 2) return bytes.subarray(0, nl + 1);
  let end = bytes.length;
  while (end > 0 && (bytes[end - 1] & 0xc0) === 0x80) end--;
  if (end > 0 && bytes[end - 1] >= 0xc0) end--;
  return bytes.subarray(0, end);
}
export function extentCache() {
  function slot(version: string) {
    let value: number | undefined;
    return {
      version,
      get value() {
        return value;
      },
      async measure(read: () => Promise<number | undefined>, current: () => boolean) {
        const result = await read();
        if (!result || !current()) return;
        return (value ??= result);
      },
    };
  }
  let entries = new WeakMap<object, ReturnType<typeof slot>>();
  return {
    get(key: object, version: string) {
      let hit = entries.get(key);
      if (hit?.version !== version) entries.set(key, (hit = slot(version)));
      return hit;
    },
    clear() {
      entries = new WeakMap();
    },
  };
}
