// Pure TypeScript animated GIF89a encoder with adaptive 256-color RGB555 palette and LZW compression.

export interface GifFrame {
  rgba: Uint8Array;
  delayMs: number;
}

// Build a 256-color global palette by sampling frames into a 15-bit RGB555 histogram,
// then map every RGB555 bucket to its nearest palette entry for O(1) pixel quantization.
function buildPalette(frames: GifFrame[]): { palette: Uint8Array; lookup: Uint8Array } {
  const counts = new Uint32Array(32768);
  const sampleStep = Math.max(1, Math.floor(frames.length / 24));
  for (let f = 0; f < frames.length; f += sampleStep) {
    const rgba = frames[f].rgba;
    for (let i = 0; i < rgba.length; i += 16) {
      const idx = ((rgba[i] >> 3) << 10) | ((rgba[i + 1] >> 3) << 5) | (rgba[i + 2] >> 3);
      counts[idx]++;
    }
  }

  const buckets: { idx: number; count: number }[] = [];
  for (let i = 0; i < 32768; i++) {
    if (counts[i] > 0) buckets.push({ idx: i, count: counts[i] });
  }
  buckets.sort((a, b) => b.count - a.count);

  const palette = new Uint8Array(256 * 3);
  const chosen: [number, number, number][] = [];

  // Prefer distinct frequent colors first, then fill any remaining slots with the top buckets.
  const minDistSq = 18 * 18;
  for (const b of buckets) {
    if (chosen.length >= 256) break;
    const r = ((b.idx >> 10) & 31) * 8 + 4;
    const g = ((b.idx >> 5) & 31) * 8 + 4;
    const bl = (b.idx & 31) * 8 + 4;
    let close = false;
    for (let j = 0; j < chosen.length; j++) {
      const dr = r - chosen[j][0];
      const dg = g - chosen[j][1];
      const db = bl - chosen[j][2];
      if (dr * dr + dg * dg + db * db < minDistSq) {
        close = true;
        break;
      }
    }
    if (!close) chosen.push([r, g, bl]);
  }
  for (const b of buckets) {
    if (chosen.length >= 256) break;
    const r = ((b.idx >> 10) & 31) * 8 + 4;
    const g = ((b.idx >> 5) & 31) * 8 + 4;
    const bl = (b.idx & 31) * 8 + 4;
    chosen.push([r, g, bl]);
  }
  if (!chosen.length) chosen.push([0, 0, 0]);
  for (let i = 0; i < chosen.length; i++) {
    palette[i * 3] = chosen[i][0];
    palette[i * 3 + 1] = chosen[i][1];
    palette[i * 3 + 2] = chosen[i][2];
  }

  const lookup = new Uint8Array(32768);
  const usedCount = chosen.length;
  for (let idx = 0; idx < 32768; idx++) {
    if (counts[idx] === 0) continue;
    const r = ((idx >> 10) & 31) * 8 + 4;
    const g = ((idx >> 5) & 31) * 8 + 4;
    const bl = (idx & 31) * 8 + 4;
    let best = 0;
    let bestDist = Infinity;
    for (let j = 0; j < usedCount; j++) {
      const dr = r - chosen[j][0];
      const dg = g - chosen[j][1];
      const db = bl - chosen[j][2];
      const d = dr * dr + dg * dg + db * db;
      if (d < bestDist) {
        bestDist = d;
        best = j;
        if (d === 0) break;
      }
    }
    lookup[idx] = best;
  }

  // Fallback mapping for unsampled RGB555 values that appear on non-sampled frames.
  const mapPixel = (r: number, g: number, bl: number) => {
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (bl >> 3);
    if (counts[key] > 0) return lookup[key];
    let best = 0;
    let bestDist = Infinity;
    for (let j = 0; j < usedCount; j++) {
      const dr = r - chosen[j][0];
      const dg = g - chosen[j][1];
      const db = bl - chosen[j][2];
      const d = dr * dr + dg * dg + db * db;
      if (d < bestDist) {
        bestDist = d;
        best = j;
      }
    }
    lookup[key] = best;
    counts[key] = 1;
    return best;
  };
  // Pre-warm mapPixel closure only indirectly via lookup on demand; populate remaining lazily below.
  void mapPixel;
  return { palette, lookup };
}

// Fill nearest palette color on-demand for colors not seen during initial sampling.
function quantizeFrame(
  rgba: Uint8Array,
  pixelCount: number,
  palette: Uint8Array,
  lookup: Uint8Array,
  seen: Uint8Array,
  out: Uint8Array,
) {
  for (let p = 0; p < pixelCount; p++) {
    const i = p * 4;
    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    if (seen[key]) {
      out[p] = lookup[key];
      continue;
    }
    let best = 0;
    let bestDist = Infinity;
    for (let j = 0; j < 256; j++) {
      const dr = r - palette[j * 3];
      const dg = g - palette[j * 3 + 1];
      const db = b - palette[j * 3 + 2];
      const d = dr * dr + dg * dg + db * db;
      if (d < bestDist) {
        bestDist = d;
        best = j;
        if (d <= 24) break;
      }
    }
    lookup[key] = best;
    seen[key] = 1;
    out[p] = best;
  }
}

// GIF variable-width LZW encoder writing 255-byte sub-blocks directly into `out`.
function writeLzwData(indices: Uint8Array, out: number[]) {
  const minCodeSize = 8;
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  out.push(minCodeSize);

  const subBlock = new Uint8Array(255);
  let blockLen = 0;
  let bitBuf = 0;
  let bitCount = 0;

  const flushBlock = () => {
    if (blockLen > 0) {
      out.push(blockLen);
      for (let i = 0; i < blockLen; i++) out.push(subBlock[i]);
      blockLen = 0;
    }
  };

  const emitCode = (code: number, width: number) => {
    bitBuf |= code << bitCount;
    bitCount += width;
    while (bitCount >= 8) {
      subBlock[blockLen++] = bitBuf & 0xff;
      if (blockLen === 255) flushBlock();
      bitBuf >>>= 8;
      bitCount -= 8;
    }
  };

  // Open-addressing hash table for (prefix << 8 | suffix) -> code, fast and GC-free.
  const tableSize = 8192;
  const keys = new Int32Array(tableSize);
  const vals = new Uint16Array(tableSize);
  const resetTable = () => {
    keys.fill(-1);
  };

  let codeSize = minCodeSize + 1;
  let nextCode = eoiCode + 1;
  resetTable();
  emitCode(clearCode, codeSize);

  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = (prefix << 8) | k;
    let slot = ((key * 2654435761) >>> 19) & (tableSize - 1);
    let found = -1;
    while (keys[slot] !== -1) {
      if (keys[slot] === key) {
        found = vals[slot];
        break;
      }
      slot = (slot + 1) & (tableSize - 1);
    }
    if (found !== -1) {
      prefix = found;
    } else {
      emitCode(prefix, codeSize);
      if (nextCode < 4096) {
        keys[slot] = key;
        vals[slot] = nextCode++;
        if (nextCode > (1 << codeSize) && codeSize < 12) {
          codeSize++;
        }
      } else {
        emitCode(clearCode, codeSize);
        resetTable();
        codeSize = minCodeSize + 1;
        nextCode = eoiCode + 1;
      }
      prefix = k;
    }
  }

  emitCode(prefix, codeSize);
  emitCode(eoiCode, codeSize);
  if (bitCount > 0) {
    subBlock[blockLen++] = bitBuf & 0xff;
  }
  flushBlock();
  out.push(0); // Block terminator
}

// Encode a sequence of RGBA frames into a looping GIF89a Uint8Array.
export function encodeGif(frames: GifFrame[], width: number, height: number): Uint8Array {
  if (!frames.length || width <= 0 || height <= 0) {
    throw new Error("没有可编码的 GIF 帧");
  }
  const pixelCount = width * height;
  const { palette, lookup } = buildPalette(frames);
  const seen = new Uint8Array(32768);
  const indices = new Uint8Array(pixelCount);
  const out: number[] = [];

  // Header: GIF89a
  out.push(0x47, 0x49, 0x46, 0x38, 0x39, 0x61);
  // Logical Screen Descriptor
  out.push(width & 0xff, (width >> 8) & 0xff, height & 0xff, (height >> 8) & 0xff);
  out.push(0xf7, 0x00, 0x00); // Global color table: 256 colors (2^(7+1))
  for (let i = 0; i < palette.length; i++) out.push(palette[i]);

  // NETSCAPE2.0 application extension for infinite looping
  out.push(
    0x21, 0xff, 0x0b,
    0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2e, 0x30,
    0x03, 0x01, 0x00, 0x00, 0x00,
  );

  for (const frame of frames) {
    const delayCs = Math.max(2, Math.min(65535, Math.round(frame.delayMs / 10)));
    // Graphic Control Extension
    out.push(0x21, 0xf9, 0x04, 0x00, delayCs & 0xff, (delayCs >> 8) & 0xff, 0x00, 0x00);
    // Image Descriptor
    out.push(0x2c, 0x00, 0x00, 0x00, 0x00, width & 0xff, (width >> 8) & 0xff, height & 0xff, (height >> 8) & 0xff, 0x00);
    quantizeFrame(frame.rgba, pixelCount, palette, lookup, seen, indices);
    writeLzwData(indices, out);
  }

  out.push(0x3b); // Trailer
  return new Uint8Array(out);
}
