import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauriEnv } from "../api";
import { addresses } from "../recordTools";
import { surface } from "./drawing";
import { readOcrMode, recognizeRgbaNeural } from "./ocrHost";
import { formatLinesText } from "./ppocr";

// Decode a user-selected image or the macOS capture without uploading it.
export async function fromImage(blob: Blob) {
  const image = new Image();
  image.src = URL.createObjectURL(blob);
  try {
    await image.decode();
    if (image.naturalWidth * image.naturalHeight > 40_000_000) throw new Error("图片过大");
    const canvas = surface(image.naturalWidth, image.naturalHeight);
    canvas.getContext("2d")!.drawImage(image, 0, 0);
    return canvas;
  } finally {
    URL.revokeObjectURL(image.src);
  }
}

// Previewing an example never requests screen access.
export async function initialFrame() {
  if (!isTauriEnv()) return example();
  const bytes = await invoke<ArrayBuffer>("take_frame");
  return decodeFrame(bytes);
}

export async function decodeFrame(bytes:ArrayBuffer) {
  const head = new DataView(bytes);
  if (head.getUint32(0) === 0x89504e47) return fromImage(new Blob([bytes], { type: "image/png" }));
  if (head.getUint16(0) === 0xffd8) return fromImage(new Blob([bytes], { type: "image/jpeg" }));
  const canvas = surface(head.getUint32(0, true), head.getUint32(4, true));
  const pixels = new ImageData(new Uint8ClampedArray(bytes, 8), canvas.width, canvas.height);
  canvas.getContext("2d")!.putImageData(pixels, 0, 0);
  return canvas;
}

// Capture a single user-selected browser frame, then immediately stop sharing.
export async function sharedFrame() {
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
  try {
    const video = document.createElement("video");
    video.srcObject = stream;
    video.muted = true;
    await video.play();
    const canvas = surface(video.videoWidth, video.videoHeight);
    canvas.getContext("2d")!.drawImage(video, 0, 0);
    return canvas;
  } finally {
    stream.getTracks().forEach((track) => track.stop());
  }
}

// Synthetic project notes make it possible to try annotation without sharing personal content.
function example() {
  const c = surface(1280, 820);
  const ctx = c.getContext("2d")!;
  const bg = ctx.createLinearGradient(0, 0, 900, 820);
  bg.addColorStop(0, "#cde8ff");
  bg.addColorStop(1, "#d7d6f7");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.shadowColor = "#23448624";
  ctx.shadowBlur = 70;
  ctx.beginPath();
  ctx.roundRect(164, 125, 952, 570, 28);
  ctx.fillStyle = "white";
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = "#3162ce";
  ctx.font = "bold 20px system-ui";
  ctx.fillText("手边     /     项目笔记", 232, 203);
  ctx.fillStyle = "#152542";
  ctx.font = "bold 44px system-ui";
  ctx.fillText("春季展览  ·  筹备清单", 232, 285);
  ["确认主视觉与海报尺寸", "周四 14:30  在三楼山茶会议室碰面", "整理预算表，发送给项目组"].forEach(
    (title, i) => {
      const y = 390 + 90 * i;
      ctx.fillStyle = "#eef2f9";
      ctx.fillRect(232, y - 51, 813, 2);
      ctx.fillStyle = "#376be2";
      ctx.font = "600 23px system-ui";
      ctx.fillText("0" + (i + 1), 232, y);
      ctx.fillStyle = "#334561";
      ctx.font = "28px system-ui";
      ctx.fillText(title, 310, y);
    },
  );
  return c;
}

// Only flattened PNG data is copied, stashed to pocket, or saved. A cancelled file picker keeps the editor open.
export async function output(blob: Blob, action: "copy" | "save" | "pocket") {
  if (isTauriEnv())
    return invoke<boolean>("export_frame", await blob.arrayBuffer(), {
      headers: { "x-output": action },
    });
  if (action === "copy") {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
  } else if (action === "pocket") {
    window.dispatchEvent(
      new CustomEvent("preview-pocket-add", { detail: { name: "手边截图-示例.png" } }),
    );
  } else {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "手边截图.png";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  return true;
}

// Cap oversized selections at 4000px while preserving crisp original pixels for PP-OCRv4.
// Pixel IPC avoids PNG compression, disk access and command-line tools on the hot path.
export async function recognize<T = string>(crop: HTMLCanvasElement, layout = false, mode = readOcrMode()): Promise<T> {
  if (!isTauriEnv()) throw new Error("截图识字需要手边桌面版，网页预览不会上传图片");
  const { width, height } = crop;
  const scale = Math.min(mode === "native" && height < 44 ? 2 : 1, 4000 / Math.max(width, height));
  const target = scale === 1 ? crop : surface(Math.round(width * scale), Math.round(height * scale));
  const ctx = target.getContext("2d")!;
  if (target !== crop) ctx.drawImage(crop, 0, 0, target.width, target.height);
  const pixels = ctx.getImageData(0, 0, target.width, target.height);

  // When invoked from `main` (e.g. ClipboardImages), run the persistent PP-OCRv4 worker directly.
  if (mode === "neural" && getCurrentWindow().label === "main") {
    try {
      const copy = new Uint8Array(pixels.data.byteLength);
      copy.set(new Uint8Array(pixels.data.buffer, pixels.data.byteOffset, pixels.data.byteLength));
      const lines = await recognizeRgbaNeural(copy.buffer, target.width, target.height);
      if (lines.length > 0) {
        return (layout ? lines : formatLinesText(lines)) as T;
      }
    } catch {
      // Fall back to enhanced native OCR below if the neural model is unavailable.
    }
    return invoke<T>("read_selection", new Uint8Array(pixels.data.buffer), {
      headers: {
        "x-engine": "native",
        "x-layout": layout ? "1" : "0",
        "x-width": String(target.width),
        "x-height": String(target.height),
      },
    });
  }

  return invoke<T>("read_selection", new Uint8Array(pixels.data.buffer), {
    headers: {
      "x-engine": mode,
      "x-layout": layout ? "1" : "0",
      "x-width": String(target.width),
      "x-height": String(target.height),
    },
  });
}

// Skip review without sacrificing the neural pass. Never replace clipboard contents with whitespace.
export async function recognizeSelection(crop: HTMLCanvasElement, direct: boolean) {
  const text = await recognize(crop, false, direct ? "neural" : undefined);
  if (!text.trim()) throw new Error("未识别到文字，请重新框选");
  if (!direct || !text.includes("：")) return text;

  // Chinese UI labels can cause a full-width port separator. Only normalize validated IPv4 endpoints.
  return text.replace(/(?<![\w.])(?:\d{1,3}\.){3}\d{1,3}：\d{1,5}(?![\w.])/g, (raw) => {
    const endpoint = raw.replace("：", ":");
    return addresses(endpoint)[0]?.value === endpoint ? endpoint : raw;
  });
}
