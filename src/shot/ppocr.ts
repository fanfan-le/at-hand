import type { Line } from "./extract";

export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface PixelBox {
  x: number;
  y: number;
  w: number;
  h: number;
  score: number;
}

export interface DecodedBox {
  text: string;
  conf: number;
  box: PixelBox;
}

export interface DetPrepared {
  tensorData: Float32Array;
  padW: number;
  padH: number;
  validW: number;
  validH: number;
  padded: RgbaImage;
  pad: number;
}

// Parse ppocr_keys_v1.txt preserving every line index (CTC index 0 is blank, 1..N are dict lines).
export function parseDict(content: string): string[] {
  const lines = content.split(/\r?\n/);
  while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

// Bilinear RGBA resize usable inside Web Workers and Node tests without DOM canvases.
export function resizeRgba(
  src: RgbaImage,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  dstW: number,
  dstH: number,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(dstW * dstH * 4);
  const xRatio = sw / dstW;
  const yRatio = sh / dstH;
  const maxX = src.width - 1;
  const maxY = src.height - 1;
  for (let y = 0; y < dstH; y++) {
    const fy = sy + (y + 0.5) * yRatio - 0.5;
    const y0 = fy <= 0 ? 0 : fy >= maxY ? maxY : Math.floor(fy);
    const y1 = y0 < maxY ? y0 + 1 : maxY;
    const wy = fy <= 0 ? 0 : fy >= maxY ? 0 : fy - y0;
    const row0 = y0 * src.width;
    const row1 = y1 * src.width;
    for (let x = 0; x < dstW; x++) {
      const fx = sx + (x + 0.5) * xRatio - 0.5;
      const x0 = fx <= 0 ? 0 : fx >= maxX ? maxX : Math.floor(fx);
      const x1 = x0 < maxX ? x0 + 1 : maxX;
      const wx = fx <= 0 ? 0 : fx >= maxX ? 0 : fx - x0;
      const i00 = (row0 + x0) * 4;
      const i10 = (row0 + x1) * 4;
      const i01 = (row1 + x0) * 4;
      const i11 = (row1 + x1) * 4;
      const di = (y * dstW + x) * 4;
      const invWx = 1 - wx;
      const invWy = 1 - wy;
      for (let c = 0; c < 3; c++) {
        const top = src.data[i00 + c] * invWx + src.data[i10 + c] * wx;
        const bot = src.data[i01 + c] * invWx + src.data[i11 + c] * wx;
        out[di + c] = Math.round(top * invWy + bot * wy);
      }
      out[di + 3] = 255;
    }
  }
  return out;
}

// Sample the perimeter color to pad tight crops so DBNet does not clip leading/trailing strokes.
export function padRgba(img: RgbaImage, pad: number): RgbaImage {
  if (pad <= 0) return img;
  let sr = 0;
  let sg = 0;
  let sb = 0;
  let count = 0;
  const stepX = Math.max(1, Math.floor(img.width / 32));
  for (let x = 0; x < img.width; x += stepX) {
    for (const y of [0, img.height - 1]) {
      const i = (y * img.width + x) * 4;
      sr += img.data[i];
      sg += img.data[i + 1];
      sb += img.data[i + 2];
      count++;
    }
  }
  const stepY = Math.max(1, Math.floor(img.height / 32));
  for (let y = 0; y < img.height; y += stepY) {
    for (const x of [0, img.width - 1]) {
      const i = (y * img.width + x) * 4;
      sr += img.data[i];
      sg += img.data[i + 1];
      sb += img.data[i + 2];
      count++;
    }
  }
  const br = Math.round(sr / Math.max(1, count));
  const bg = Math.round(sg / Math.max(1, count));
  const bb = Math.round(sb / Math.max(1, count));
  const nw = img.width + pad * 2;
  const nh = img.height + pad * 2;
  const out = new Uint8ClampedArray(nw * nh * 4);
  for (let i = 0; i < out.length; i += 4) {
    out[i] = br;
    out[i + 1] = bg;
    out[i + 2] = bb;
    out[i + 3] = 255;
  }
  const rowBytes = img.width * 4;
  for (let y = 0; y < img.height; y++) {
    const srcOff = y * rowBytes;
    const dstOff = ((y + pad) * nw + pad) * 4;
    out.set(img.data.subarray(srcOff, srcOff + rowBytes), dstOff);
  }
  return { width: nw, height: nh, data: out };
}

// Prepare BGR ImageNet-normalized [1, 3, padH, padW] tensor for PP-OCRv4 DBNet detection.
export function prepareDetInput(img: RgbaImage, maxSide = 960): DetPrepared {
  const pad = Math.min(img.width, img.height) < 96 ? 16 : 8;
  const padded = padRgba(img, pad);
  // Modestly upscale tiny single-line crops so thin strokes remain separable in the probability map.
  const boost = Math.max(padded.width, padded.height) < 260 ? 1.5 : 1;
  const ratio = Math.min(boost, maxSide / Math.max(padded.width, padded.height));
  const validW = Math.max(32, Math.round(padded.width * ratio));
  const validH = Math.max(32, Math.round(padded.height * ratio));
  const padW = Math.ceil(validW / 32) * 32;
  const padH = Math.ceil(validH / 32) * 32;
  const resized =
    validW === padded.width && validH === padded.height
      ? padded.data
      : resizeRgba(padded, 0, 0, padded.width, padded.height, validW, validH);

  const tensorData = new Float32Array(3 * padH * padW);
  const plane = padH * padW;
  const mean0 = 0.485;
  const mean1 = 0.456;
  const mean2 = 0.406;
  const invStd0 = 1 / 0.229;
  const invStd1 = 1 / 0.224;
  const invStd2 = 1 / 0.225;
  for (let y = 0; y < validH; y++) {
    const rowOff = y * padW;
    const srcRow = y * validW;
    for (let x = 0; x < validW; x++) {
      const si = (srcRow + x) * 4;
      const di = rowOff + x;
      // RapidOCR / PaddleOCR det models expect BGR channel order.
      tensorData[di] = (resized[si + 2] / 255 - mean0) * invStd0;
      tensorData[plane + di] = (resized[si + 1] / 255 - mean1) * invStd1;
      tensorData[2 * plane + di] = (resized[si] / 255 - mean2) * invStd2;
    }
  }
  return { tensorData, padW, padH, validW, validH, padded, pad };
}

// Extract horizontal screenshot text regions from the DBNet probability map via 4-connected BFS.
export function extractDetBoxes(
  prob: Float32Array | number[],
  padW: number,
  padH: number,
  paddedW: number,
  paddedH: number,
  validW: number,
  validH: number,
): PixelBox[] {
  const thresh = 0.3;
  const visited = new Uint8Array(padW * padH);
  const queueX = new Int32Array(validW * validH);
  const queueY = new Int32Array(validW * validH);
  const boxes: PixelBox[] = [];
  const scaleX = paddedW / validW;
  const scaleY = paddedH / validH;

  for (let y = 0; y < validH; y++) {
    for (let x = 0; x < validW; x++) {
      const idx = y * padW + x;
      if (visited[idx] || prob[idx] <= thresh) continue;
      visited[idx] = 1;
      let head = 0;
      let tail = 0;
      queueX[tail] = x;
      queueY[tail] = y;
      tail++;
      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      let count = 0;

      while (head < tail) {
        const cx = queueX[head];
        const cy = queueY[head];
        head++;
        const ci = cy * padW + cx;
        count++;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;
        if (cx > 0 && !visited[ci - 1] && prob[ci - 1] > thresh) {
          visited[ci - 1] = 1;
          queueX[tail] = cx - 1;
          queueY[tail] = cy;
          tail++;
        }
        if (cx + 1 < validW && !visited[ci + 1] && prob[ci + 1] > thresh) {
          visited[ci + 1] = 1;
          queueX[tail] = cx + 1;
          queueY[tail] = cy;
          tail++;
        }
        if (cy > 0 && !visited[ci - padW] && prob[ci - padW] > thresh) {
          visited[ci - padW] = 1;
          queueX[tail] = cx;
          queueY[tail] = cy - 1;
          tail++;
        }
        if (cy + 1 < validH && !visited[ci + padW] && prob[ci + padW] > thresh) {
          visited[ci + padW] = 1;
          queueX[tail] = cx;
          queueY[tail] = cy + 1;
          tail++;
        }
      }

      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      if (bw < 3 || bh < 3 || count < 8) continue;

      let rectSum = 0;
      for (let ry = minY; ry <= maxY; ry++) {
        const rOff = ry * padW;
        for (let rx = minX; rx <= maxX; rx++) {
          rectSum += prob[rOff + rx];
        }
      }
      const score = rectSum / (bw * bh);
      if (score < 0.5) continue;

      // DBNet unclip expansion: d = area * unclip_ratio / perimeter.
      const unclip = 1.6;
      const d = (bw * bh * unclip) / (2 * (bw + bh));
      const ex0 = Math.max(0, minX - d * 1.12);
      const ey0 = Math.max(0, minY - d * 1.0);
      const ex1 = Math.min(validW, maxX + 1 + d * 1.12);
      const ey1 = Math.min(validH, maxY + 1 + d * 1.0);

      const ox = Math.max(0, Math.floor(ex0 * scaleX));
      const oy = Math.max(0, Math.floor(ey0 * scaleY));
      const ow = Math.min(paddedW - ox, Math.ceil((ex1 - ex0) * scaleX));
      const oh = Math.min(paddedH - oy, Math.ceil((ey1 - ey0) * scaleY));
      if (ow >= 4 && oh >= 4) boxes.push({ x: ox, y: oy, w: ow, h: oh, score });
    }
  }
  return boxes;
}

// Crop a detected text line from the crisp full-resolution padded image and normalize to [-1, 1].
export function prepareRecInput(
  padded: RgbaImage,
  box: PixelBox,
  recH = 48,
): { tensorData: Float32Array; recW: number; recH: number } {
  const recW = Math.max(16, Math.min(1600, Math.ceil((box.w * recH) / Math.max(1, box.h))));
  const crop = resizeRgba(padded, box.x, box.y, box.w, box.h, recW, recH);
  const tensorData = new Float32Array(3 * recH * recW);
  const plane = recH * recW;
  for (let y = 0; y < recH; y++) {
    const row = y * recW;
    for (let x = 0; x < recW; x++) {
      const si = (row + x) * 4;
      const di = row + x;
      // BGR order normalized to [-1, 1].
      tensorData[di] = crop[si + 2] / 127.5 - 1;
      tensorData[plane + di] = crop[si + 1] / 127.5 - 1;
      tensorData[2 * plane + di] = crop[si] / 127.5 - 1;
    }
  }
  return { tensorData, recW, recH };
}

// Greedy CTC decoder matching PP-OCRv4 output [1, T, numClasses] (0 = blank, 1..N = dict, N+1 = space).
export function decodeCtc(
  logits: Float32Array | number[],
  steps: number,
  classes: number,
  dict: readonly string[],
): { text: string; conf: number } {
  let prev = -1;
  const chars: string[] = [];
  let scoreSum = 0;
  for (let t = 0; t < steps; t++) {
    const base = t * classes;
    let maxIdx = 0;
    let maxVal = logits[base];
    for (let c = 1; c < classes; c++) {
      const v = logits[base + c];
      if (v > maxVal) {
        maxVal = v;
        maxIdx = c;
      }
    }
    if (maxIdx > 0 && maxIdx !== prev) {
      chars.push(maxIdx - 1 < dict.length ? dict[maxIdx - 1] : " ");
      scoreSum += maxVal;
    }
    prev = maxIdx;
  }
  const text = chars.join("").trim();
  const conf = chars.length > 0 ? scoreSum / chars.length : 0;
  return { text, conf };
}

// Filter noise, map padded coordinates back to normalized [0, 1] crop space, and sort in reading order.
export function assembleLines(
  decoded: readonly DecodedBox[],
  origW: number,
  origH: number,
  pad: number,
): Line[] {
  const valid = decoded.filter((item) => {
    if (!item.text || item.conf < 0.48) return false;
    // Drop isolated square icon false positives unless confidence is high or alphanumeric.
    if (
      item.text.length === 1 &&
      item.box.w / Math.max(1, item.box.h) < 1.35 &&
      item.conf < 0.72 &&
      !/^[A-Za-z0-9]$/.test(item.text)
    ) {
      return false;
    }
    return true;
  });

  // Group into visual rows using vertical overlap, then sort left-to-right within each row.
  const rows: DecodedBox[][] = [];
  for (const item of [...valid].sort((a, b) => a.box.y - b.box.y)) {
    const row = rows.find((group) => {
      const ref = group[0].box;
      const overlap = Math.min(ref.y + ref.h, item.box.y + item.box.h) - Math.max(ref.y, item.box.y);
      return overlap > Math.min(ref.h, item.box.h) * 0.45;
    });
    if (row) row.push(item);
    else rows.push([item]);
  }

  const ordered = rows.flatMap((row) => row.sort((a, b) => a.box.x - b.box.x));
  return ordered.map(({ text, box }) => {
    const x0 = Math.max(0, Math.min(1, (box.x - pad) / origW));
    const y0 = Math.max(0, Math.min(1, (box.y - pad) / origH));
    const x1 = Math.max(x0, Math.min(1, (box.x + box.w - pad) / origW));
    const y1 = Math.max(y0, Math.min(1, (box.y + box.h - pad) / origH));
    return { text, x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  });
}

// Mirror shot_ocr.rs::clean for in-process main-window recognition (e.g. ClipboardImages).
export function formatLinesText(lines: readonly Line[]): string {
  const raw = lines
    .map((l) => l.text.trim())
    .filter(Boolean)
    .join("\n")
    .trim();
  if (!raw) throw new Error("没有识别到文字，请放大后重新框选");
  if (!raw.includes("\n") && !raw.includes("\r")) {
    const compact = raw.replace(/[ \t]+/g, "");
    const lower = compact.toLowerCase();
    if (lower.startsWith("https://") || lower.startsWith("http://")) {
      const punct = ":/?&=.%#-_+";
      const parts = raw.split(/\s+/);
      let ok = true;
      for (let i = 0; i < parts.length - 1; i++) {
        const a = parts[i];
        const b = parts[i + 1];
        if (!punct.includes(a[a.length - 1]) && !punct.includes(b[0])) {
          ok = false;
          break;
        }
      }
      if (ok) return compact;
    }
  }
  return raw;
}
