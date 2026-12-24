// Helpers for the companion pocket ("随手口袋"): image filtering, canvas stitching, and naming.
const IMAGE_EXTS = new Set(["png", "jpg", "jpeg", "webp", "bmp", "gif", "heic"]);

export function fileExt(path: string): string {
  const name = path.split(/[\\/]/).pop() || "";
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

export function isImagePath(path: string): boolean {
  return IMAGE_EXTS.has(fileExt(path));
}

export function imageMime(path: string): string {
  switch (fileExt(path)) {
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "webp":
      return "image/webp";
    case "gif":
      return "image/gif";
    case "bmp":
      return "image/bmp";
    case "heic":
      return "image/heic";
    default:
      return "image/png";
  }
}

// Keep the list visible when selecting. Only the batch actions narrow to the checked paths.
export function pocketSelection(paths: string[], folders: ReadonlySet<string>, filter: string, picked: string[] = []) {
  const query = filter.trim().toLowerCase();
  const visible = query ? paths.filter(path => path.toLowerCase().includes(query)) : paths;
  const basket = picked.length ? visible.filter(path => picked.includes(path)) : visible;
  // Directories can be copied or removed, but VDI and ZIP only accept files.
  const files = basket.filter(path => !folders.has(path));
  return { visible, basket, files, query };
}

export function pocketImagePaths(paths: string[], folders?: ReadonlySet<string>): string[] {
  return paths.filter((path) => !folders?.has(path) && isImagePath(path));
}

// Use the actual rendered controls: the header pet disappears in very narrow windows.
export function pocketZones(scale = 1) {
  const bounds = (target: Element) => {
    const { left, top, right, bottom } = target.getBoundingClientRect();
    return [left * scale, top * scale, right * scale, bottom * scale];
  };
  const courier = document.querySelector(".vdi-empty .greeter, .vdi-empty .companion-motion");
  return {
    zones: Array.from(document.querySelectorAll("[data-pocket-drop]"), bounds),
    courier: courier ? bounds(courier) : null,
  };
}

// Internal pointer drags are captured by the source row, so event.target cannot identify a drop.
export function overPocket(x: number, y: number, folder: boolean) {
  const { zones, courier } = pocketZones();
  if (folder && courier) zones.push(courier);
  return zones.some(([l, t, r, b]) => x >= l && x < r && y >= t && y < b);
}

// Browser previews only know the names. Do not traverse dropped folders or infer them by extension.
export function previewDrop(data: DataTransfer) {
  const paths = Array.from(data.files, (file) => file.name);
  const folders = Array.from(data.items || [], (item) => item.webkitGetAsEntry?.())
    .filter((entry) => entry?.isDirectory).map((entry) => entry!.name);
  return { paths, folders };
}

export interface DropBatch {
  paths: string[];
  folders: string[];
  skipped: number;
  pocket: boolean;
}

export function datedPocketName(prefix: string, ext: string, date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
  return `${prefix}-${stamp}.${ext}`;
}

export function stitchCanvases(
  canvases: HTMLCanvasElement[],
  horizontal: boolean,
  gap = 12,
  bg = "#ffffff",
): HTMLCanvasElement {
  if (canvases.length < 2) throw new Error("请至少放 2 张图片再拼图");
  const width = horizontal
    ? canvases.reduce((sum, c) => sum + c.width, 0) + gap * (canvases.length - 1)
    : Math.max(...canvases.map((c) => c.width));
  const height = horizontal
    ? Math.max(...canvases.map((c) => c.height))
    : canvases.reduce((sum, c) => sum + c.height, 0) + gap * (canvases.length - 1);
  if (width * height > 36_000_000) {
    throw new Error("拼接后的图片尺寸过大，请减少图片数量或缩小尺寸");
  }
  const out = document.createElement("canvas");
  out.width = width;
  out.height = height;
  const ctx = out.getContext("2d")!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);
  let cursor = 0;
  for (const c of canvases) {
    if (horizontal) {
      ctx.drawImage(c, cursor, Math.round((height - c.height) / 2));
      cursor += c.width + gap;
    } else {
      ctx.drawImage(c, Math.round((width - c.width) / 2), cursor);
      cursor += c.height + gap;
    }
  }
  return out;
}

// The fan is a preview, not a grouping operation. Never infer a directory from a suffix.
export function pocketFormats(paths: string[], folders: ReadonlySet<string>) {
  return paths.slice(0, 3).map(path => {
    if (folders.has(path)) return "目录";
    const ext = fileExt(path);
    if (!ext) return "文件";
    return ext.length <= 4 ? ext.toUpperCase() : ext.slice(0, 3).toUpperCase() + "…";
  });
}
