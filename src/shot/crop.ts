import type { Box } from "./drawing";

export const edges = ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const;
export type Edge = (typeof edges)[number] | "move";
export type Size = Pick<Box, "width" | "height">;
const limit = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

// Use the initial drag rectangle, so reversing at an image boundary never accumulates drift.
export function adjust(box: Box, edge: Edge, dx: number, dy: number, image: Size): Box {
  if (edge === "move") {
    return {
      ...box,
      x: limit(box.x + dx, 0, image.width - box.width),
      y: limit(box.y + dy, 0, image.height - box.height),
    };
  }
  const right = box.x + box.width;
  const bottom = box.y + box.height;
  const x = edge.includes("w") ? limit(box.x + dx, 0, right - 3) : box.x;
  const y = edge.includes("n") ? limit(box.y + dy, 0, bottom - 3) : box.y;
  return {
    x, y,
    width: (edge.includes("e") ? limit(right + dx, x + 3, image.width) : right) - x,
    height: (edge.includes("s") ? limit(bottom + dy, y + 3, image.height) : bottom) - y,
  };
}
