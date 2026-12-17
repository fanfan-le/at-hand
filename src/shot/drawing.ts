export type Point = { x: number; y: number };
export type Box = Point & { width: number; height: number };
export type Mark = {
  tool: "arrow" | "pen" | "rect" | "ellipse" | "text" | "mask" | "highlight";
  points: Point[];
  color: string;
  weight: number;
  text?: string;
};

// Keep the editable selection and the exported PNG in the same source-pixel space.
export function bounds(a: Point, b: Point): Box {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  };
}

export function surface(width: number, height: number) {
  return Object.assign(document.createElement("canvas"), { width, height });
}

// Every export is redrawn from the original crop. No handles or editor chrome are included.
export function compose(out: HTMLCanvasElement, source: HTMLCanvasElement, box: Box, marks: Mark[]) {
  const { x, y, width, height } = box;
  if (out.width !== width || out.height !== height) {
    out.width = width;
    out.height = height;
  }
  const ctx = out.getContext("2d")!;
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(source, x, y, width, height, 0, 0, width, height);
  for (const mark of marks) {
    ctx.save();
    ctx.translate(-x, -y);
    drawMark(ctx, mark);
    ctx.restore();
  }
}

// Opaque masking replaces the covered pixels even on a transparent source image.
function drawMark(ctx: CanvasRenderingContext2D, mark: Mark) {
  const { points, color, weight, tool } = mark;
  const a = points[0],
    b = points[points.length - 1];
  const { x, y, width, height } = bounds(a, b);
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.lineWidth = weight;
  ctx.fillStyle = ctx.strokeStyle = color;
  ctx.beginPath();
  switch (tool) {
    case "rect":
      ctx.strokeRect(x, y, width, height);
      return;
    case "ellipse":
      ctx.ellipse(x + width / 2, y + height / 2, width / 2, height / 2, 0, 0, 2 * Math.PI);
      break;
    case "highlight":
    case "mask":
      ctx.globalAlpha = tool === "mask" ? 1 : 0.37;
      ctx.fillStyle = tool === "mask" ? "#182031" : color;
      ctx.fillRect(x, y, width, height);
      return;
    case "text":
      ctx.font = "600 " + weight * 6 + "px system-ui, sans-serif";
      ctx.textBaseline = "top";
      ctx.strokeStyle = "#ffffffdf";
      ctx.lineWidth = weight * 0.8;
      ctx.strokeText(mark.text || "", a.x, a.y);
      ctx.fillText(mark.text || "", a.x, a.y);
      return;
    case "arrow": {
      const angle = Math.atan2(b.y - a.y, b.x - a.x);
      const length = Math.min(Math.hypot(width, height) * 0.5, weight * 5);
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      for (const turn of [-0.48, 0.48]) {
        ctx.moveTo(b.x, b.y);
        ctx.lineTo(b.x - length * Math.cos(angle + turn), b.y - length * Math.sin(angle + turn));
      }
      break;
    }
    case "pen":
      ctx.moveTo(a.x, a.y);
      for (const p of points) ctx.lineTo(p.x, p.y);
      break;
  }
  ctx.stroke();
}

export function png(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("无法生成 PNG"))), "image/png"),
  );
}
