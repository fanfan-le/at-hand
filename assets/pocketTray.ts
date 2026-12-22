export type Edge = "top" | "bottom" | "left" | "right";
type Rect = { left: number; top: number; width: number; height: number };

// Screen corners and fractional DPI can shift the anchor after the native resize.
export function pocketTray(pet: Rect, stage: Rect, count: number, rowsHeight = 0) {
  const x = pet.left - stage.left, y = pet.top - stage.top;
  const right = stage.width - x - pet.width;
  const room = Math.max(x, right);
  const below = stage.height - y - pet.height;
  const verticalRoom = Math.max(y, below);
  const stacked = room < 213 && verticalRoom >= 88 && (room < 158 || verticalRoom >= 180);
  const width = Math.min(274, (stacked ? stage.width : room) - 8);
  // Start with compact rows, then fit wrapped names. Scroll within the native 208px frame.
  const content = Math.max(42 * Math.min(3, count), Math.ceil(rowsHeight));
  const height = Math.min((stacked ? verticalRoom : stage.height) - 8, 200, 46 + content);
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

// Native tray selection is keyed by path, never by a slot that can be reused after a drop.
export type TraySelection = { paths: string[]; anchor?: string };
export const emptySelection: TraySelection = { paths: [] };

// Snapshot the current order so a later drop is never silently included.
export function selectAllItems(items: string[]): TraySelection {
  return { paths: [...items], anchor: items[0] };
}

export function keepRecent(selection: TraySelection, items: string[]): TraySelection {
  const paths = selection.paths.filter(path => items.includes(path));
  return paths.length === selection.paths.length ? selection
    : { paths, anchor: paths.includes(selection.anchor ?? "") ? selection.anchor : undefined };
}

export function toggleTrayItem(selection: TraySelection, items: string[], path: string, shift: boolean): TraySelection {
  const from = items.indexOf(selection.anchor ?? "");
  const to = items.indexOf(path);
  if (to < 0) return selection;
  if (shift && from >= 0) {
    return { paths: items.slice(Math.min(from, to), Math.max(from, to) + 1), anchor: selection.anchor };
  }
  const paths = selection.paths.includes(path)
    ? selection.paths.filter(p => p !== path) : [...selection.paths, path];
  return { paths, anchor: paths.includes(path) ? path : paths[paths.length - 1] };
}

// Starting on an unchecked row must never export the previous selection by surprise.
export function trayDragPaths(items: string[], selected: string[], path: string) {
  if (!items.includes(path)) return [];
  return selected.includes(path) ? items.filter(p => selected.includes(p)) : [path];
}
