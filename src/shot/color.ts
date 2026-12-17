// Sample a single pixel from the frozen frame for the screenshot loupe color picker.
export interface SampledColor {
  r: number;
  g: number;
  b: number;
  hex: string;
  rgb: string;
}

const byteHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0").toUpperCase();

export function rgbToHex(r: number, g: number, b: number): string {
  return `#${byteHex(r)}${byteHex(g)}${byteHex(b)}`;
}

export function formatRgb(r: number, g: number, b: number): string {
  return `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`;
}

export function samplePixel(image: HTMLCanvasElement, x: number, y: number): SampledColor {
  const cx = Math.max(0, Math.min(image.width - 1, Math.floor(x)));
  const cy = Math.max(0, Math.min(image.height - 1, Math.floor(y)));
  const ctx = image.getContext("2d", { willReadFrequently: true }) || image.getContext("2d");
  const data = ctx?.getImageData(cx, cy, 1, 1).data;
  const r = data?.[0] ?? 0;
  const g = data?.[1] ?? 0;
  const b = data?.[2] ?? 0;
  return { r, g, b, hex: rgbToHex(r, g, b), rgb: formatRgb(r, g, b) };
}
