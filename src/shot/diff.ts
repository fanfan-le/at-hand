// Compute a pixel-level visual diff between two pinned screenshots without external libraries.
export interface DiffResult {
  width: number;
  height: number;
  data: Uint8ClampedArray<ArrayBuffer>;
  changed: number;
  total: number;
  ratio: number;
}

export function computePixelDiff(
  a: Uint8ClampedArray,
  aw: number,
  ah: number,
  b: Uint8ClampedArray,
  bw: number,
  bh: number,
  threshold = 24,
): DiffResult {
  const width = Math.max(aw, bw);
  const height = Math.max(ah, bh);
  const total = width * height;
  const out = new Uint8ClampedArray(total * 4);
  let changed = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const oi = (y * width + x) * 4;
      const inA = x < aw && y < ah;
      const inB = x < bw && y < bh;
      if (!inA || !inB) {
        changed++;
        out[oi] = 255;
        out[oi + 1] = 45;
        out[oi + 2] = 120;
        out[oi + 3] = 255;
        continue;
      }
      const ai = (y * aw + x) * 4;
      const bi = (y * bw + x) * 4;
      const delta =
        Math.abs(a[ai] - b[bi]) +
        Math.abs(a[ai + 1] - b[bi + 1]) +
        Math.abs(a[ai + 2] - b[bi + 2]);
      if (delta > threshold) {
        changed++;
        out[oi] = 255;
        out[oi + 1] = 45;
        out[oi + 2] = 120;
        out[oi + 3] = 255;
      } else {
        const lum = Math.round((b[bi] * 0.299 + b[bi + 1] * 0.587 + b[bi + 2] * 0.114) * 0.42);
        out[oi] = lum;
        out[oi + 1] = lum;
        out[oi + 2] = Math.min(255, lum + 10);
        out[oi + 3] = 255;
      }
    }
  }

  return {
    width,
    height,
    data: out,
    changed,
    total,
    ratio: total > 0 ? changed / total : 0,
  };
}
