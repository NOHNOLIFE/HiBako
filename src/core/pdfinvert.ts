export type Quad = [number, number, number, number, number, number, number, number];

export function imageQuads(coords: ArrayLike<number>): Quad[] {
  const quads: Quad[] = [];
  for (let i = 0; i + 5 < coords.length; i += 6) {
    const [x1, y1, x2, y2, x3, y3] = [0, 1, 2, 3, 4, 5].map((k) => coords[i + k]),
      x4 = x2 + x3 - x1,
      y4 = y2 + y3 - y1,
      turn = (x3 - x1) * (y2 - y1) - (y3 - y1) * (x2 - x1);
    if (!turn) continue;
    quads.push(turn > 0 ? [x1, y1, x3, y3, x4, y4, x2, y2] : [x1, y1, x2, y2, x4, y4, x3, y3]);
  }
  return quads;
}

export interface ImageOps {
  save: number;
  restore: number;
  transform: number;
  paintFormXObjectBegin: number;
  paintFormXObjectEnd: number;
  beginGroup: number;
  endGroup: number;
  beginAnnotation: number;
  endAnnotation: number;
  paintImageXObject: number;
  paintInlineImageXObject: number;
}
type Matrix = ArrayLike<number>;
const mul = (a: Matrix, b: Matrix): number[] => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
];

export function groupedImageCoords(
  list: { fnArray: ArrayLike<number>; argsArray: ArrayLike<unknown> },
  ops: ImageOps,
  page: Matrix,
): number[] | null {
  const coords: number[] = [],
    stack: Matrix[] = [];
  let ctm = page,
    group = 0,
    grouped = false;
  for (let i = 0; i < list.fnArray.length; i++) {
    const op = list.fnArray[i],
      args = list.argsArray[i] as unknown[];
    if (op === ops.save) stack.push(ctm);
    else if (op === ops.restore || op === ops.paintFormXObjectEnd || op === ops.endAnnotation)
      ctm = stack.pop() ?? page;
    else if (op === ops.transform) ctm = mul(ctm, args as number[]);
    else if (op === ops.paintFormXObjectBegin) {
      stack.push(ctm);
      if (args[0]) ctm = mul(ctm, args[0] as Matrix);
    } else if (op === ops.beginAnnotation) {
      stack.push(ctm);
      ctm = mul(mul(page, args[2] as Matrix), args[3] as Matrix);
    } else if (op === ops.beginGroup) group++;
    else if (op === ops.endGroup) group--;
    else if (op === ops.paintImageXObject || op === ops.paintInlineImageXObject) {
      grouped ||= group > 0;
      coords.push(ctm[2] + ctm[4], ctm[3] + ctm[5], ctm[4], ctm[5]);
      coords.push(ctm[0] + ctm[2] + ctm[4], ctm[1] + ctm[3] + ctm[5]);
    }
  }
  return grouped ? coords : null;
}

function inside(q: Quad, x: number, y: number): boolean {
  for (let i = 0; i < 8; i += 2) {
    const ax = q[i],
      ay = q[i + 1],
      bx = q[(i + 2) % 8],
      by = q[(i + 3) % 8];
    if ((bx - ax) * (y - ay) - (by - ay) * (x - ax) < 0) return false;
  }
  return true;
}

const KEEP_AREA = 0.04;

function rasterize(width: number, height: number, quads: readonly Quad[]) {
  const dist = new Uint8Array(width * height).fill(255),
    first = quads.map((q) => {
      const xs = [q[0], q[2], q[4], q[6]],
        ys = [q[1], q[3], q[5], q[7]],
        right = Math.min(width, Math.ceil(Math.max(...xs) * width)),
        bottom = Math.min(height, Math.ceil(Math.max(...ys) * height));
      let hit = -1;
      for (let y = Math.max(0, Math.floor(Math.min(...ys) * height)); y < bottom; y++)
        for (let x = Math.max(0, Math.floor(Math.min(...xs) * width)); x < right; x++)
          if (inside(q, (x + 0.5) / width, (y + 0.5) / height)) {
            dist[y * width + x] = 0;
            if (hit < 0) hit = y * width + x;
          }
      if (hit >= 0) return hit;
      const x = Math.floor(((xs[0] + xs[2]) / 2) * width),
        y = Math.floor(((ys[0] + ys[2]) / 2) * height);
      if (x < 0 || y < 0 || x >= width || y >= height) return -1;
      dist[y * width + x] = 0;
      return y * width + x;
    });
  return { dist, first };
}

function neighbors(p: number, width: number, height: number, visit: (n: number) => void): void {
  const x = p % width,
    y = (p - x) / width;
  for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny++)
    for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx++) visit(ny * width + nx);
}

export function keepPictures(width: number, height: number, quads: readonly Quad[]): Quad[] {
  if (!quads.length) return [];
  const total = width * height,
    { dist, first } = rasterize(width, height, quads),
    label = new Int32Array(total),
    area: number[] = [];
  for (let seed = 0; seed < total; seed++) {
    if (dist[seed] || label[seed]) continue;
    const id = area.push(0),
      queue = [seed];
    label[seed] = id;
    for (let i = 0; i < queue.length; i++) {
      area[id - 1]++;
      neighbors(queue[i], width, height, (n) => {
        if (dist[n] || label[n]) return;
        label[n] = id;
        queue.push(n);
      });
    }
  }
  return quads.filter((_, i) => first[i] >= 0 && area[label[first[i]] - 1] >= total * KEEP_AREA);
}
