export type ArcSide = "left" | "right" | "top" | "bottom";

type Rect = Pick<DOMRect, "left" | "top" | "width" | "height">;

// Work in coordinates local to the pet. Keep labels upright and avoid moving the pet on resize.
export function pocketArc(side: ArcSide, count: number, pet: Rect, stage: Rect) {
  const horizontal = side === "top" || side === "bottom";
  const sign = side === "left" || side === "top" ? 1 : -1;
  const radius = [84, 84, 76, 84, 90, 94, 94][count];
  const span = [0, 0, 26, 46, 60, 68, 75][count] * Math.PI / 180;
  const clamp = (n: number, low: number, high: number) => Math.min(Math.max(n, low), high);
  const center = horizontal ? pet.width / 2 : pet.height / 2;
  const start = horizontal ? stage.left - pet.left : stage.top - pet.top;
  const end = start + (horizontal ? stage.width : stage.height);
  const margin = count === 1 ? 50 : Math.ceil(radius * Math.sin(span)) + 40;
  const across = clamp(center, start + margin, end - margin);
  // Shift the arc towards the desktop at a corner so its end cannot cover the pet or badge.
  const shift = Math.min(30, Math.abs(across - center) * 0.8);
  // Leave space for the count and full-list actions as the pet grows.
  const half = (horizontal ? pet.height : pet.width) / 2;
  const depth = half + sign * (shift + Math.max(0, half - 43) + (count === 1 ? 12 : 3));
  const cx = horizontal ? across : depth;
  const cy = horizontal ? depth : across;
  // Use the same polar coordinates for the glass, dividers and actual hit targets.
  function project(depth: number, along: number) {
    const inward = sign * depth;
    return { x: horizontal ? along : inward, y: horizontal ? inward : along };
  }
  const step = count > 1 ? 2 * span / (count - 1) : 0;
  const items = Array.from({ length: count }, (_, i) => {
    const angle = i * step - span;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const { x, y } = project(radius * cos, radius * sin);
    // Place both actions on the outer rim so neither covers the file or the count badge.
    const outward = project(26 * cos, 26 * sin);
    const tangent = project(-13 * sin, 13 * cos);
    const remove = count === 1 ? { x: 32, y: -28 }
      : { x: outward.x + tangent.x, y: outward.y + tangent.y };
    const copy = count === 1 ? { x: -32, y: -28 }
      : { x: outward.x - tangent.x, y: outward.y - tangent.y };
    return { x: cx + x, y: cy + y, remove, copy, outward };
  });

  // Keep a slow pointer on the route from the count to each file, even at a screen corner.
  const badgeX = side === "left" ? pet.width - 20 : 20;
  const badgeY = side === "bottom" ? 19 : pet.height - 19;
  const bridge = [{ x: badgeX, y: badgeY }, ...items]
    .map(({ x, y }) => (140 + x - cx) + "," + (140 + y - cy)).join(" ");

  // Broaden the middle and taper both ends. A single file only needs a small glass tile.
  function xy(depth: number, along: number) {
    const { x, y } = project(depth, along);
    return (140 + x).toFixed(2) + " " + (140 + y).toFixed(2);
  }
  const d = radius * Math.cos(span);
  const h = radius * Math.sin(span) + 27;
  const outer = radius + (count < 4 ? 31 : 39), inner = Math.max(52, radius - 38);
  const contour = count === 1
    ? [
      "M", xy(73, -41), "C", xy(115, -41), xy(132, -36), xy(132, 0),
      "C", xy(132, 36), xy(115, 41), xy(73, 41),
      "C", xy(24, 41), xy(40, 28), xy(40, 0),
      "C", xy(40, -28), xy(24, -41), xy(73, -41), "Z",
    ].join(" ")
    : [
      "M", xy(outer, 0),
      "C", xy(outer, -h * .62), xy(d + (outer - d) * .56, -h), xy(d, -h),
      "C", xy(d - 23, -h), xy(d - 32, -h + 18), xy(d - 23, -h + 38),
      "C", xy(Math.min(inner, d - 15), -h * .24), xy(inner, -h * .4), xy(inner, 0),
      "C", xy(inner, h * .4), xy(Math.min(inner, d - 15), h * .24), xy(d - 23, h - 38),
      "C", xy(d - 32, h - 18), xy(d - 23, h), xy(d, h),
      "C", xy(d + (outer - d) * .56, h), xy(outer, h * .62), xy(outer, 0), "Z",
    ].join(" ");

  // Anchor to the hovered file, leaving a small gap beyond its action buttons.
  function caption(index: number, width: number, height: number) {
    const item = items[index] ?? items[0];
    const { x, y, copy, remove } = item;
    const left = stage.left - pet.left + 4, top = stage.top - pet.top + 4;
    const right = left + stage.width - 8, bottom = top + stage.height - 8;
    const h = height / 2;
    const fileW = count === 1 ? 36 : 21, fileH = count === 1 ? 28 : 21;
    const above = y - Math.max(fileH, 10 - copy.y, 10 - remove.y) - 5 - h;
    const below = y + Math.max(fileH, copy.y + 10, remove.y + 10) + 5 + h;
    const before = x - Math.max(fileW, 10 - copy.x, 10 - remove.x) - 5;
    const after = x + Math.max(fileW, copy.x + 10, remove.x + 10) + 5;
    // Slide along the same edge before shortening a long label in a crowded fan.
    let best = { left: x - cx, top: below - cy, maxWidth: width }, score = Infinity;
    for (const size of [width, 108, 90, 76, 64]) {
      if (size > width) continue;
      const w = size / 2;
      function consider(px: number, py: number) {
        if (px - w < left || px + w > right || py - h < top || py + h > bottom) return;
        const covers = (ax: number, ay: number, halfWidth: number, halfHeight: number) =>
          Math.abs(px - ax) < w + halfWidth && Math.abs(py - ay) < h + halfHeight;
        const blocked = items.some(other => other !== item && covers(other.x, other.y, 16, 18))
          || covers(badgeX, badgeY, 22, 13) || covers(badgeX, pet.height - badgeY, 22, 13);
        const cost = Math.hypot(px - x, py - y) + (width - size) + (blocked ? stage.width + stage.height : 0);
        if (cost < score) {
          score = cost;
          best = { left: px - cx, top: py - cy, maxWidth: size };
        }
      }
      for (const anchor of [x, x - w, x + w]) {
        const px = clamp(anchor, left + w, right - w);
        consider(px, below);
        consider(px, above);
      }
      consider(before - w, y);
      consider(after + w, y);
    }
    return best;
  }
  return { cx, cy, radius, items, bridge, caption, contour };
}
