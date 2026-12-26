// Real-time MP4 (WebCodecs H.264 + mp4-muxer, MediaRecorder fallback) and GIF encoder pipeline.
import { ArrayBufferTarget, Muxer } from "mp4-muxer";
import { encodeGif, type GifFrame } from "./gif";

export type RecordFormat = "mp4" | "gif";
export type RecordOutputExt = "mp4" | "gif" | "webm";

export interface RecordedAsset {
  mp4Path: string | null;
  gifPath: string | null;
  primaryFormat: RecordFormat;
  width: number;
  height: number;
  durationMs: number;
  bytes: number;
  frames: number;
  /** Preview-mode in-memory blob URLs when running outside Tauri. */
  previewMp4Url?: string;
  previewGifUrl?: string;
}

export interface ParsedFrame {
  seq: number;
  timestampMs: number;
  width: number;
  height: number;
  rgba: Uint8Array;
}

export interface EncodedOutput {
  bytes: Uint8Array;
  ext: RecordOutputExt;
  width: number;
  height: number;
  durationMs: number;
  frames: number;
}

// Identify whether `record_take_picker_frame` carries PNG (macOS), JPEG, or raw [w:u32][h:u32][RGBA] (Windows).
export function detectPickerFrameKind(buffer: ArrayBuffer): "png" | "jpeg" | "rgba" | null {
  if (buffer.byteLength < 8) return null;
  const view = new DataView(buffer);
  if (view.getUint32(0) === 0x89504e47) return "png";
  if (view.getUint16(0) === 0xffd8) return "jpeg";
  const w = view.getUint32(0, true);
  const h = view.getUint32(4, true);
  if (!w || !h || w * h > 40_000_000) return null;
  if (buffer.byteLength < 8 + w * h * 4) return null;
  return "rgba";
}

// Decode a picker freeze frame (PNG on macOS, raw RGBA on Windows) directly onto the picker canvas.
export async function drawPickerFrame(
  canvas: HTMLCanvasElement,
  raw: ArrayBuffer,
): Promise<{ width: number; height: number }> {
  const kind = detectPickerFrameKind(raw);
  if (!kind) throw new Error("无效的屏幕预览帧");
  if (kind === "png" || kind === "jpeg") {
    const mime = kind === "png" ? "image/png" : "image/jpeg";
    const url = URL.createObjectURL(new Blob([raw], { type: mime }));
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      if (!image.naturalWidth || !image.naturalHeight) {
        throw new Error("预览图尺寸无效");
      }
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const ctx = canvas.getContext("2d");
      if (ctx) ctx.drawImage(image, 0, 0);
      return { width: image.naturalWidth, height: image.naturalHeight };
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  const view = new DataView(raw);
  const w = view.getUint32(0, true);
  const h = view.getUint32(4, true);
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const img = ctx.createImageData(w, h);
    img.data.set(new Uint8Array(raw, 8, w * h * 4));
    ctx.putImageData(img, 0, 0);
  }
  return { width: w, height: h };
}

// Parse Rust `record_pull_frame` binary packet: [seq:u64][timestamp_ms:u64][width:u32][height:u32][rgba...].
export function parseCapturedFrame(buffer: ArrayBuffer): ParsedFrame | null {
  if (buffer.byteLength < 24) return null;
  const view = new DataView(buffer);
  const seq = Number(view.getBigUint64(0, true));
  const timestampMs = Number(view.getBigUint64(8, true));
  const width = view.getUint32(16, true);
  const height = view.getUint32(20, true);
  const expected = width * height * 4;
  if (!width || !height || buffer.byteLength < 24 + expected) return null;
  return {
    seq,
    timestampMs,
    width,
    height,
    rgba: new Uint8Array(buffer, 24, expected),
  };
}

export function formatRecordTime(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

export function formatRecordBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

// Downscale an RGBA frame onto an offscreen canvas when capping GIF dimensions.
function scaleRgbaFrame(
  rgba: Uint8Array,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
): Uint8Array {
  if (srcW === dstW && srcH === dstH) return new Uint8Array(rgba);
  const srcCanvas = document.createElement("canvas");
  srcCanvas.width = srcW;
  srcCanvas.height = srcH;
  const sctx = srcCanvas.getContext("2d")!;
  const img = sctx.createImageData(srcW, srcH);
  img.data.set(rgba);
  sctx.putImageData(img, 0, 0);

  const dstCanvas = document.createElement("canvas");
  dstCanvas.width = dstW;
  dstCanvas.height = dstH;
  const dctx = dstCanvas.getContext("2d")!;
  dctx.imageSmoothingEnabled = true;
  dctx.imageSmoothingQuality = "high";
  dctx.drawImage(srcCanvas, 0, 0, dstW, dstH);
  return new Uint8Array(dctx.getImageData(0, 0, dstW, dstH).data);
}

// Choose H.264 codec levels appropriate for the frame area (Level 4.0 caps at 1920x1088, so
// 16:10 displays like 1920x1200 require Level 5.0+ profiles).
export function h264CodecCandidates(width: number, height: number): string[] {
  const area = width * height;
  if (area > 1920 * 1088) {
    return [
      "avc1.4d0033",
      "avc1.640033",
      "avc1.42e033",
      "avc1.4d0032",
      "avc1.640032",
      "avc1.42e032",
      "avc1.420032",
      "avc1.4d002a",
      "avc1.64002a",
    ];
  }
  if (area > 1280 * 720) {
    return [
      "avc1.4d0028",
      "avc1.640028",
      "avc1.42e028",
      "avc1.420028",
      "avc1.4d002a",
      "avc1.640032",
      "avc1.420032",
    ];
  }
  return [
    "avc1.42e01f",
    "avc1.42001f",
    "avc1.4d0028",
    "avc1.420028",
    "avc1.640028",
    "avc1.4d0032",
  ];
}

// Run a 1-frame smoke encode to reject configs that pass `isConfigSupported` but fail asynchronously
// (common on Windows VDI / virtual GPUs when hardware acceleration is unavailable).
async function probeH264Encoder(config: VideoEncoderConfig): Promise<boolean> {
  let encoder: VideoEncoder | null = null;
  let frame: VideoFrame | null = null;
  try {
    let chunks = 0;
    let failed = false;
    encoder = new VideoEncoder({
      output: () => {
        chunks++;
      },
      error: () => {
        failed = true;
      },
    });
    encoder.configure(config);
    const blank = new Uint8Array(config.width * config.height * 4);
    frame = new VideoFrame(blank, {
      format: "RGBA",
      codedWidth: config.width,
      codedHeight: config.height,
      timestamp: 0,
      duration: 33_333,
    });
    encoder.encode(frame, { keyFrame: true });
    frame.close();
    frame = null;
    await Promise.race([
      encoder.flush(),
      new Promise<never>((_, reject) => window.setTimeout(() => reject(new Error("timeout")), 2500)),
    ]);
    return !failed && chunks > 0;
  } catch {
    return false;
  } finally {
    try {
      frame?.close();
    } catch {
      /* ignore */
    }
    try {
      encoder?.close();
    } catch {
      /* ignore */
    }
  }
}

// Pick a verified H.264 VideoEncoder configuration, preferring stable auto/software paths over
// fragile hardware-forced paths on VDI desktops.
async function resolveH264Config(
  width: number,
  height: number,
  fps: number,
): Promise<VideoEncoderConfig | null> {
  if (typeof VideoEncoder === "undefined" || typeof VideoFrame === "undefined") return null;
  const bitrate = Math.min(6_000_000, Math.max(1_200_000, Math.round(width * height * 3.2)));
  const codecs = h264CodecCandidates(width, height);
  for (const hardwareAcceleration of ["no-preference", "prefer-software", "prefer-hardware"] as const) {
    for (const codec of codecs) {
      const config: VideoEncoderConfig = {
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
        avc: { format: "avc" },
        hardwareAcceleration,
      };
      try {
        const support = await VideoEncoder.isConfigSupported(config);
        if (support.supported && (await probeH264Encoder(config))) {
          return config;
        }
      } catch {
        // Try next codec profile.
      }
    }
  }
  return null;
}

// Canvas + MediaRecorder fallback when WebCodecs H.264 is unavailable in the host WebView.
class CanvasMediaFallback {
  readonly ext: "mp4" | "webm";
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private imageData: ImageData;
  private recorder: MediaRecorder;
  private stream: MediaStream;
  private chunks: Blob[] = [];
  private done: Promise<Uint8Array>;

  private constructor(
    width: number,
    height: number,
    fps: number,
    mimeType: string,
    ext: "mp4" | "webm",
  ) {
    this.ext = ext;
    this.canvas = document.createElement("canvas");
    this.canvas.width = width;
    this.canvas.height = height;
    this.ctx = this.canvas.getContext("2d")!;
    this.imageData = this.ctx.createImageData(width, height);
    this.stream = this.canvas.captureStream(fps);
    const bitrate = Math.min(6_000_000, Math.max(1_200_000, Math.round(width * height * 3.2)));
    this.recorder = new MediaRecorder(this.stream, { mimeType, videoBitsPerSecond: bitrate });
    this.recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) this.chunks.push(e.data);
    };
    this.done = new Promise<Uint8Array>((resolve, reject) => {
      this.recorder.onstop = async () => {
        try {
          const blob = new Blob(this.chunks, { type: mimeType });
          resolve(new Uint8Array(await blob.arrayBuffer()));
        } catch (err) {
          reject(err);
        }
      };
      this.recorder.onerror = (ev) => {
        reject((ev as { error?: Error }).error ?? new Error("视频录制编码失败"));
      };
    });
    this.recorder.start(250);
  }

  static create(width: number, height: number, fps: number): CanvasMediaFallback | null {
    if (typeof MediaRecorder === "undefined" || typeof document === "undefined") return null;
    const probe = document.createElement("canvas");
    if (typeof probe.captureStream !== "function") return null;
    const candidates: [string, "mp4" | "webm"][] = [
      ["video/mp4;codecs=avc1.42E01E", "mp4"],
      ["video/mp4", "mp4"],
      ["video/webm;codecs=vp9", "webm"],
      ["video/webm;codecs=vp8", "webm"],
      ["video/webm", "webm"],
    ];
    for (const [mime, ext] of candidates) {
      try {
        if (MediaRecorder.isTypeSupported(mime)) {
          return new CanvasMediaFallback(width, height, fps, mime, ext);
        }
      } catch {
        // Try next MIME type.
      }
    }
    return null;
  }

  push(rgba: Uint8Array) {
    this.imageData.data.set(rgba);
    this.ctx.putImageData(this.imageData, 0, 0);
  }

  async finish(): Promise<Uint8Array> {
    if (this.recorder.state !== "inactive") {
      this.recorder.stop();
    }
    const bytes = await this.done;
    this.stream.getTracks().forEach((t) => t.stop());
    return bytes;
  }

  abort() {
    try {
      if (this.recorder.state !== "inactive") this.recorder.stop();
    } catch {
      /* ignore */
    }
    this.stream.getTracks().forEach((t) => t.stop());
    this.chunks = [];
  }
}

// Live recorder session that encodes MP4 on the fly via WebCodecs, MediaRecorder, or GIF.
export class LiveRecorderSession {
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly mode: RecordFormat;
  readonly outputExt: RecordOutputExt;

  private muxer: Muxer<ArrayBufferTarget> | null = null;
  private target: ArrayBufferTarget | null = null;
  private encoder: VideoEncoder | null = null;
  private mediaFallback: CanvasMediaFallback | null = null;
  private encoderError: Error | null = null;
  private gifFrames: GifFrame[] = [];
  private gifW: number;
  private gifH: number;
  private frameCount = 0;
  private lastTimestampMs = 0;
  private firstTimestampMs = -1;

  private constructor(
    width: number,
    height: number,
    fps: number,
    mode: RecordFormat,
    outputExt: RecordOutputExt,
  ) {
    this.width = width;
    this.height = height;
    this.fps = fps;
    this.mode = mode;
    this.outputExt = outputExt;
    const maxGifW = 860;
    if (width > maxGifW) {
      const ratio = maxGifW / width;
      this.gifW = Math.max(32, Math.round(width * ratio) & ~1);
      this.gifH = Math.max(32, Math.round(height * ratio) & ~1);
    } else {
      this.gifW = width;
      this.gifH = height;
    }
  }

  static async create(
    width: number,
    height: number,
    fps: number,
    requested: RecordFormat,
  ): Promise<LiveRecorderSession> {
    if (requested === "mp4") {
      const config = await resolveH264Config(width, height, fps);
      if (config) {
        const session = new LiveRecorderSession(width, height, fps, "mp4", "mp4");
        session.target = new ArrayBufferTarget();
        session.muxer = new Muxer({
          target: session.target,
          video: { codec: "avc", width, height },
          fastStart: "in-memory",
          firstTimestampBehavior: "offset",
        });
        session.encoder = new VideoEncoder({
          output: (chunk, meta) => {
            session.muxer?.addVideoChunk(chunk, meta);
          },
          error: (err) => {
            session.encoderError = err instanceof Error ? err : new Error(String(err));
          },
        });
        session.encoder.configure(config);
        return session;
      }
      const fallback = CanvasMediaFallback.create(width, height, fps);
      if (fallback) {
        const session = new LiveRecorderSession(width, height, fps, "mp4", fallback.ext);
        session.mediaFallback = fallback;
        return session;
      }
    }
    return new LiveRecorderSession(width, height, fps, "gif", "gif");
  }

  get frames(): number {
    return this.frameCount;
  }

  pushFrame(rgba: Uint8Array, timestampMs: number) {
    if (this.firstTimestampMs < 0) this.firstTimestampMs = timestampMs;
    const relativeMs = Math.max(0, timestampMs - this.firstTimestampMs);
    // Keep presentation timestamps strictly monotonic across pause/resume or rapid ticks.
    const ptsMs = this.frameCount === 0 ? 0 : Math.max(this.lastTimestampMs + 1, relativeMs);
    const deltaMs = this.frameCount === 0
      ? Math.round(1000 / this.fps)
      : Math.max(20, ptsMs - this.lastTimestampMs);
    this.lastTimestampMs = ptsMs;

    if (this.encoder) {
      if (this.encoderError) throw this.encoderError;
      if (this.encoder.encodeQueueSize > 6) return;
      const frame = new VideoFrame(rgba, {
        format: "RGBA",
        codedWidth: this.width,
        codedHeight: this.height,
        timestamp: ptsMs * 1000,
        duration: Math.max(20, deltaMs) * 1000,
      });
      try {
        const keyFrame = this.frameCount % Math.max(15, this.fps * 2) === 0;
        this.encoder.encode(frame, { keyFrame });
        this.frameCount++;
      } finally {
        frame.close();
      }
      return;
    }

    if (this.mediaFallback) {
      this.mediaFallback.push(rgba);
      this.frameCount++;
      return;
    }

    // Cap GIF memory to 240 frames (~24s at 10 fps) by thinning if recording runs very long.
    if (this.gifFrames.length >= 240) {
      const kept: GifFrame[] = [];
      for (let i = 0; i < this.gifFrames.length; i += 2) {
        const cur = this.gifFrames[i];
        const next = this.gifFrames[i + 1];
        kept.push({ rgba: cur.rgba, delayMs: cur.delayMs + (next ? next.delayMs : 0) });
      }
      this.gifFrames = kept;
    }
    const scaled = scaleRgbaFrame(rgba, this.width, this.height, this.gifW, this.gifH);
    this.gifFrames.push({ rgba: scaled, delayMs: deltaMs });
    this.frameCount++;
  }

  async finish(): Promise<EncodedOutput> {
    const durationMs = Math.max(this.lastTimestampMs, Math.round((this.frameCount * 1000) / this.fps));
    if (this.frameCount === 0) {
      throw new Error("未采集到有效画面，请重试");
    }
    if (this.encoder && this.muxer && this.target) {
      if (this.encoderError) throw this.encoderError;
      await this.encoder.flush();
      this.encoder.close();
      this.muxer.finalize();
      return {
        bytes: new Uint8Array(this.target.buffer),
        ext: "mp4",
        width: this.width,
        height: this.height,
        durationMs,
        frames: this.frameCount,
      };
    }
    if (this.mediaFallback) {
      const bytes = await this.mediaFallback.finish();
      return {
        bytes,
        ext: this.mediaFallback.ext,
        width: this.width,
        height: this.height,
        durationMs,
        frames: this.frameCount,
      };
    }
    const bytes = encodeGif(this.gifFrames, this.gifW, this.gifH);
    return {
      bytes,
      ext: "gif",
      width: this.gifW,
      height: this.gifH,
      durationMs,
      frames: this.gifFrames.length,
    };
  }

  abort() {
    try {
      this.encoder?.close();
    } catch {
      /* ignore */
    }
    this.mediaFallback?.abort();
    this.gifFrames = [];
  }
}

// Convert a recorded MP4/WebM Blob into an animated GIF by stepping a hidden HTMLVideoElement.
export async function convertVideoBlobToGif(
  videoBlob: Blob,
  options: {
    maxWidth?: number;
    fps?: number;
    maxFrames?: number;
    onProgress?: (ratio: number) => void;
  } = {},
): Promise<Uint8Array> {
  const maxWidth = options.maxWidth ?? 760;
  const fps = options.fps ?? 10;
  const maxFrames = options.maxFrames ?? 180;
  const url = URL.createObjectURL(videoBlob);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = url;

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error("视频加载超时")), 5000);
      video.onloadeddata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error("无法解码录屏视频"));
      };
      video.load();
    });
    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
    const srcW = video.videoWidth || 640;
    const srcH = video.videoHeight || 360;
    const ratio = srcW > maxWidth ? maxWidth / srcW : 1;
    const dstW = Math.max(32, Math.round(srcW * ratio) & ~1);
    const dstH = Math.max(32, Math.round(srcH * ratio) & ~1);
    const canvas = document.createElement("canvas");
    canvas.width = dstW;
    canvas.height = dstH;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;

    const totalFrames = Math.max(2, Math.min(maxFrames, Math.ceil(duration * fps)));
    const step = duration / totalFrames;
    const delayMs = Math.max(40, Math.round(step * 1000));
    const frames: GifFrame[] = [];

    for (let i = 0; i < totalFrames; i++) {
      const targetTime = Math.max(0, Math.min(duration - 0.001, i * step));
      // Seeking to the current timestamp (especially frame 0 at t=0) does not fire `seeked` in Chromium.
      if (Math.abs(video.currentTime - targetTime) >= 0.002) {
        await new Promise<void>((resolve) => {
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            window.clearTimeout(timer);
            video.removeEventListener("seeked", finish);
            resolve();
          };
          const timer = window.setTimeout(finish, 450);
          video.addEventListener("seeked", finish, { once: true });
          video.currentTime = targetTime;
        });
      }
      ctx.drawImage(video, 0, 0, dstW, dstH);
      const rgba = new Uint8Array(ctx.getImageData(0, 0, dstW, dstH).data);
      frames.push({ rgba, delayMs });
      options.onProgress?.((i + 1) / totalFrames);
      // Yield briefly so the progress UI repaints smoothly during GIF extraction.
      await new Promise((r) => window.setTimeout(r, 0));
    }
    return encodeGif(frames, dstW, dstH);
  } finally {
    video.src = "";
    URL.revokeObjectURL(url);
  }
}

// Synthesize a short animated recording in browser preview mode so full UX works without Tauri.
export async function generateDemoRecording(
  format: RecordFormat,
  showCursor: boolean,
  durationMs = 2000,
  reqWidth = 560,
  reqHeight = 340,
): Promise<EncodedOutput> {
  const width = Math.max(240, Math.min(960, Math.round(reqWidth) & ~1));
  const height = Math.max(160, Math.min(600, Math.round(reqHeight) & ~1));
  const fps = 12;
  const count = Math.max(12, Math.min(36, Math.round((durationMs / 1000) * fps)));
  const session = await LiveRecorderSession.create(width, height, fps, format);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;

  for (let i = 0; i < count; i++) {
    const t = i / Math.max(1, count - 1);
    ctx.fillStyle = "#f7f3ee";
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#e4dbd3";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(28, 28, width - 56, height - 56, 16);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#201b19";
    ctx.font = "600 18px system-ui, sans-serif";
    ctx.fillText("手边 · 屏幕录制演示画面", 52, 72);
    ctx.fillStyle = "#6d645f";
    ctx.font = "13px system-ui, sans-serif";
    ctx.fillText(`格式：${session.outputExt.toUpperCase()} · 第 ${i + 1}/${count} 帧`, 52, 98);

    // Animated progress card
    ctx.fillStyle = "#fdece8";
    ctx.beginPath();
    ctx.roundRect(52, 128, width - 104, 128, 12);
    ctx.fill();
    ctx.fillStyle = "#c84b31";
    ctx.beginPath();
    ctx.roundRect(72, 182, Math.round((width - 144) * (0.15 + 0.85 * t)), 18, 9);
    ctx.fill();

    if (showCursor) {
      const cx = 110 + 310 * t;
      const cy = 220 - 55 * Math.sin(t * Math.PI);
      if (t > 0.42 && t < 0.68) {
        const p = (t - 0.42) / 0.26;
        ctx.strokeStyle = `rgba(238, 66, 83, ${(1 - p) * 0.85})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(cx, cy, 8 + p * 22, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "#161922";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx, cy + 18);
      ctx.lineTo(cx + 5, cy + 14);
      ctx.lineTo(cx + 12, cy + 14);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    const rgba = new Uint8Array(ctx.getImageData(0, 0, width, height).data);
    session.pushFrame(rgba, Math.round((i * 1000) / fps));
  }
  return session.finish();
}
