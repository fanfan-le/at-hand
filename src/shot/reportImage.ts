import { type Report, reportText, figureLabel } from "../report";
import { png, surface } from "./drawing";
import { fromImage } from "./source";

const width = 1280,
  margin = 56,
  inner = width - 2 * margin;
const font = 'system-ui, "Microsoft YaHei", sans-serif';

// Wrap even unbroken URLs. Measure and draw the same lines so the last caption is never clipped.
function lines(ctx: CanvasRenderingContext2D, value: string) {
  const result: string[] = [];
  for (const paragraph of value.split(/\r?\n/)) {
    let line = "";
    for (const char of paragraph) {
      if (ctx.measureText(line + char).width > inner) {
        result.push(line);
        line = "";
      }
      line += char;
    }
    result.push(line);
  }
  return result;
}

// Read only PNG dimensions during layout and decode one flattened image at a time during export.
export async function reportImage(draft: Report) {
  const measure = surface(1, 1).getContext("2d")!;
  const [title, ...details] = reportText(draft, false).split("\n\n");
  measure.font = "bold 40px " + font;
  const heading = lines(measure, title);
  measure.font = "26px " + font;
  const body = details.length ? lines(measure, details.join("\n\n")) : [];
  const layout = await Promise.all(
    draft.figures.map(async (figure, i) => {
      const header = new DataView(await figure.blob.slice(0, 24).arrayBuffer());
      const w = header.getUint32(16),
        h = header.getUint32(20);
      if (!w || !h || w * h > 40000000) throw Error("截图尺寸无效，请重新截图");
      const scale = Math.min(inner / w, 2);
      return {
        blob: figure.blob,
        caption: lines(measure, figureLabel(figure, i)),
        w: Math.max(1, Math.round(w * scale)),
        h: Math.max(1, Math.round(h * scale)),
      };
    }),
  );
  const height =
    144 +
    heading.length * 56 +
    body.length * 39 +
    layout.reduce((sum, item) => sum + 50 + item.caption.length * 39 + item.h, 0);
  if (height > 12500) throw Error("图文报告过长，请减少截图或分段复制");
  const canvas = surface(width, height);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "#5146a8";
  ctx.fillRect(margin, 44, 66, 8);
  ctx.textBaseline = "top";
  let y = 78;
  const draw = (rows: string[], style: string, color: string, step: number) => {
    ctx.font = style + font;
    ctx.fillStyle = color;
    for (const line of rows) {
      ctx.fillText(line, margin, y);
      y += step;
    }
  };
  draw(heading, "bold 40px ", "#151e33", 56);
  y += 18;
  draw(body, "26px ", "#263652", 39);
  for (const item of layout) {
    y += 36;
    draw(item.caption, "26px ", "#5146a8", 39);
    y += 14;
    // Older macOS webviews can still decode the PNG using the screenshot editor's image path.
    const image = typeof createImageBitmap === "function"
      ? await createImageBitmap(item.blob) : await fromImage(item.blob);
    try {
      ctx.drawImage(image, margin, y, item.w, item.h);
    } finally {
      if ("close" in image) image.close();
    }
    y += item.h;
  }
  return png(canvas);
}
