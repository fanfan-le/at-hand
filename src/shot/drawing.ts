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
      // A filled head stays legible after the screenshot is downsampled in chat.
      const distance = Math.hypot(width, height);
      const length = Math.min(distance * 0.6, weight * 5);
      const half = Math.min(weight / 2, length * 0.2);
      ctx.translate(a.x, a.y);
      ctx.rotate(angle);
      ctx.moveTo(0, -half * 0.45);
      ctx.lineTo(distance - length, -half);
      ctx.lineTo(distance - length * 1.12, -length * 0.38);
      ctx.lineTo(distance, 0);
      ctx.lineTo(distance - length * 1.12, length * 0.38);
      ctx.lineTo(distance - length, half);
      ctx.lineTo(0, half * 0.45);
      ctx.closePath();
      ctx.fill();
      return;
    }
    case "pen":
      // Connect midpoints to suppress jitter without changing the stroke endpoints.
      ctx.moveTo(a.x, a.y);
      for (let i = 1; i < points.length - 1; i++) {
        const p = points[i], next = points[i + 1];
        ctx.quadraticCurveTo(p.x, p.y, (p.x + next.x) / 2, (p.y + next.y) / 2);
      }
      ctx.lineTo(b.x, b.y);
      break;
  }
  ctx.stroke();
}

export function png(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("无法生成 PNG"))), "image/png"),
  );
}
