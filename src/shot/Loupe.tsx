import { useLayoutEffect, useRef } from "react";
import type { Point } from "./drawing";
import type { Size } from "./crop";

interface Props {
  /** Sample the original frame without masks, handles or scaling artifacts. */
  image: HTMLCanvasElement;
  /** Current pixel in the original frame. */
  point: Point;
  /** Screen-space position used only to avoid covering the pointer. */
  cursor: Point;
  /** Keep the lens inside the current display. */
  view: Size;
}

// Only resample a 17 × 13 patch. Do not read back an entire high-DPI screen on pointer moves.
export function Loupe({ image, point, cursor, view }: Props) {
  const lens = useRef<HTMLCanvasElement>(null);
  const x = Math.min(image.width - 1, point.x);
  const y = Math.min(image.height - 1, point.y);
  useLayoutEffect(() => {
    const ctx = lens.current!.getContext("2d")!;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, 136, 104);
    ctx.drawImage(image, x - 8, y - 6, 17, 13, 0, 0, 136, 104);
    ctx.fillStyle = "#2387ff66";
    ctx.fillRect(64, 0, 8, 104);
    ctx.fillRect(0, 48, 136, 8);
    ctx.drawImage(image, x, y, 1, 1, 64, 48, 8, 8);
    ctx.strokeStyle = "white";
    ctx.strokeRect(63.5, 47.5, 9, 9);
  }, [image, x, y]);
  return (
    <div className="shot-loupe" aria-hidden style={{
      left: Math.max(4, cursor.x + (cursor.x + 170 > view.width ? -162 : 22)),
      top: Math.max(4, cursor.y + (cursor.y + 162 > view.height ? -156 : 22)),
    }}>
      <canvas width={136} height={104} ref={lens} />
      {x}, {y}　·　8×
    </div>
  );
}
