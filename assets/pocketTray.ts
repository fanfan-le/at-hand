export type Edge = "top" | "bottom" | "left" | "right";
type Rect = { left: number; top: number; width: number; height: number };

// Screen corners and fractional DPI can shift the anchor after the native resize.
export function pocketTray(pet: Rect, stage: Rect, count: number, rowsHeight = 0, selected = false, search = count > 10) {
  const x = pet.left - stage.left, y = pet.top - stage.top;
  const right = stage.width - x - pet.width;
  const room = Math.max(x, right);
  const below = stage.height - y - pet.height;
  const verticalRoom = Math.max(y, below);
  const dense = count > 3 || search;
  const controls = (search ? 36 : 0) + (selected ? 40 : 0);
  const minimum = 88 + controls;
  const stacked = room < 213 && verticalRoom >= minimum + 8 && (room < 158 || verticalRoom >= 180);
  const width = Math.min(dense ? 322 : 274, (stacked ? stage.width : room) - 8);
  // Keep the search field still as matches change. Only small lists grow with wrapped names.
  const content = dense ? 42 * Math.min(count, 6) : Math.min(154, Math.max(42 * count, Math.ceil(rowsHeight)));
  const available = (stacked ? verticalRoom : stage.height) - 8;
  const height = Math.min(available, 46 + controls + content);
  if (width < 150 || height < 80) return;
  // Leave room below for batch actions without shifting a checkbox under the pointer.
  const reserve = !selected && count > 1 ? Math.min(40, available - height) : 0;
  const clamp = (value: number, max: number) => Math.max(4, Math.min(value, max - 4));
  return {
    width, height,
    left: stacked ? clamp(x + (pet.width - width) / 2, stage.width - width) - x
      : x > right ? -width : pet.width,
    top: stacked ? (y > below ? -height : pet.height)
      : clamp(y + (pet.height - height - reserve) / 2, stage.height - height - reserve) - y,
  };
}

// Search only the visible basename, including compound extensions, never parent directories.
export function pocketName(path: string) {
  return path.split(/[\\/]/).pop() || path;
}

export function filterTray(items: string[], filter: string) {
  const query = filter.trim().toLowerCase();
  return query ? items.filter(path => pocketName(path).toLowerCase().includes(query)) : items;
}

// Fit two measured lines. Keep the end of the filename (architecture, extension) when space runs out.
export function compactName(name: string, fits: (text: string) => boolean) {
  if (fits(name)) return name;
  const chars = Array.from(name);
  const fit = (slice: (length: number) => string) => {
    let low = 0, high = chars.length;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (fits(slice(mid))) low = mid;
      else high = mid - 1;
    }
    return low;
  };
  const first = fit(n => chars.slice(0, n).join(""));
  const rest = chars.slice(first).join("");
  // Keep tokens such as linux-amd64.tar.gz together when both lines can fit in full.
  if (fits(rest)) {
    const head = chars.slice(0, first).join("");
    const before = head.match(/^.*[-_ ]/)?.[0];
    if (before && fits(name.slice(before.length))) return before + "\n" + name.slice(before.length);
    return head + "\n" + rest;
  }
  const tail = (n: number) => "…" + chars.slice(chars.length - n).join("");
  const last = tail(fit(tail));
  return chars.slice(0, first).join("") + "\n" + last;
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
