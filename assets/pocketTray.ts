export type Edge = "top" | "bottom" | "left" | "right";
type Rect = { left: number; top: number; width: number; height: number };

// Screen corners and fractional DPI can shift the anchor after the native resize.
export function pocketTray(pet: Rect, stage: Rect, count: number) {
  const x = pet.left - stage.left, y = pet.top - stage.top;
  const right = stage.width - x - pet.width;
  const room = Math.max(x, right);
  const below = stage.height - y - pet.height;
  const verticalRoom = Math.max(y, below);
  const stacked = room < 213 && verticalRoom >= 88 && (room < 158 || verticalRoom >= 180);
  const width = Math.min(274, (stacked ? stage.width : room) - 8);
  const height = Math.min((stacked ? verticalRoom : stage.height) - 8, 46 + 42 * Math.min(3, count));
  if (width < 150 || height < 80) return;
  const clamp = (value: number, max: number) => Math.max(4, Math.min(value, max - 4));
  return {
    width, height,
    left: stacked ? clamp(x + (pet.width - width) / 2, stage.width - width) - x
      : x > right ? -width : pet.width,
    top: stacked ? (y > below ? -height : pet.height)
      : clamp(y + (pet.height - height) / 2, stage.height - height) - y,
  };
}
