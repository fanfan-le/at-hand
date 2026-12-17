import type { Box, Mark } from "./drawing";
export type Line = { text: string; x: number; y: number; w: number; h: number };

// Group OCR blocks by vertical overlap and preserve the visual reading order of simple tables.
export function table(lines: Line[]) {
  const rows: Line[][] = [];
  for (const line of [...lines].sort((a, b) => a.y - b.y)) {
    const prev = rows[rows.length - 1]?.[0];
    if (prev && line.y - prev.y < Math.min(line.h, prev.h) * 0.55) rows[rows.length - 1].push(line);
    else rows.push([line]);
  }
  return rows
    .map((row) =>
      row
        .sort((a, b) => a.x - b.x)
        .map((cell) => {
          // Keep copied cells as text in spreadsheets.
          return cell.text
            .trim()
            .split(/\s{2,}|\t|\s*\|\s*/)
            .map((v) => (/^[=+@-]/.test(v) ? "'" + v : v))
            .join("\t");
        })
        .join("\t"),
    )
    .join("\n");
}

// Redact whole matching OCR regions, with padding. Users can undo individual masks before export.
export function masks(lines: Line[], box: Box): Mark[] {
  return lines
    .filter(
      (l) =>
        l.w > 0 &&
        l.h > 0 &&
        /(?:\d{3,}|\d{1,3}(?:\.\d{1,3}){3}|@|密码|口令|密钥|token|password|bearer|https?:\/\/)/i.test(
          l.text.replace(/\s/g, ""),
        ),
    )
    .map((l) => ({
      tool: "mask",
      color: "#172437",
      weight: 2,
      points: [
        { x: Math.floor(box.x + l.x * box.width) - 5, y: Math.floor(box.y + l.y * box.height) - 4 },
        {
          x: Math.ceil(box.x + (l.x + l.w) * box.width) + 5,
          y: Math.ceil(box.y + (l.y + l.h) * box.height) + 4,
        },
      ],
    }));
}

// Seek an unambiguous overlap of at least 15%. Flat or repetitive captures are unsafe to stitch.
export function overlap(a: Uint8ClampedArray, b: Uint8ClampedArray, width: number, height: number) {
  const minimum = Math.max(20, Math.floor(height * 0.15));
  const matches: number[] = [];
  for (let n = height; n >= minimum; n--) {
    let delta = 0,
      samples = 0,
      contrast = 0;
    for (let y = 0; y < n; y += Math.max(1, Math.floor(n / 64))) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4,
          j = i + (height - n) * width * 4;
        delta += Math.abs(a[j] - b[i]) + Math.abs(a[j + 1] - b[i + 1]) + Math.abs(a[j + 2] - b[i + 2]);
        if (x > 0) contrast += Math.abs(b[i] - b[i - 4]);
        samples++;
      }
      if (delta > samples * 15 + width * 15) break;
    }
    if (contrast > samples && delta <= samples * 3) matches.push(n);
  }
  if (!matches.length || matches[0] === height || matches[0] - matches[matches.length - 1] > 2)
    throw Error("未找到唯一重叠处。请排除固定栏，向下滚动约半屏再试");
  return matches[0];
}
