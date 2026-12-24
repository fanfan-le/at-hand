// Real-time MP4 (WebCodecs H.264 + mp4-muxer) and GIF encoder pipeline for screen recording.
import { ArrayBufferTarget, Muxer } from "mp4-muxer";
import { encodeGif, type GifFrame } from "./gif";

export type RecordFormat = "mp4" | "gif";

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
  ext: RecordFormat;
  width: number;
  height: number;
  durationMs: number;
  frames: number;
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

// Pick the highest-compatibility H.264 VideoEncoder configuration supported by this WebView.
async function resolveH264Config(
  width: number,
  height: number,
  fps: number,
): Promise<VideoEncoderConfig | null> {
  if (typeof VideoEncoder === "undefined" || typeof VideoFrame === "undefined") return null;
  const bitrate = Math.min(6_000_000, Math.max(1_200_000, Math.round(width * height * 3.2)));
  const codecs = ["avc1.420028", "avc1.42001f", "avc1.4d0028", "avc1.640028"];
  for (const hardwareAcceleration of ["prefer-hardware", "no-preference"] as const) {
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
        if (support.supported) return config;
      } catch {
        // Try next codec profile.
      }
    }
  }
  return null;
}

// Live recorder session that encodes MP4 on the fly via WebCodecs or buffers compact GIF frames.
export class LiveRecorderSession {
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly mode: RecordFormat;

  private muxer: Muxer<ArrayBufferTarget> | null = null;
  private target: ArrayBufferTarget | null = null;
  private encoder: VideoEncoder | null = null;
  private encoderError: Error | null = null;
  private gifFrames: GifFrame[] = [];
  private gifW: number;
  private gifH: number;
  private frameCount = 0;
  private lastTimestampMs = 0;
  private firstTimestampMs = -1;

  private constructor(width: number, height: number, fps: number, mode: RecordFormat) {
    this.width = width;
    this.height = height;
    this.fps = fps;
    this.mode = mode;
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
    let actual: RecordFormat = requested;
    let config: VideoEncoderConfig | null = null;
    if (requested === "mp4") {
      config = await resolveH264Config(width, height, fps);
      if (!config) actual = "gif";
    }
    const session = new LiveRecorderSession(width, height, fps, actual);
    if (actual === "mp4" && config) {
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
    }
    return session;
  }

  get frames(): number {
    return this.frameCount;
  }

  pushFrame(rgba: Uint8Array, timestampMs: number) {
    if (this.firstTimestampMs < 0) this.firstTimestampMs = timestampMs;
    const relativeMs = Math.max(0, timestampMs - this.firstTimestampMs);
    const deltaMs = this.frameCount === 0
      ? Math.round(1000 / this.fps)
      : Math.max(20, relativeMs - this.lastTimestampMs);
    this.lastTimestampMs = relativeMs;

    if (this.mode === "mp4" && this.encoder) {
      if (this.encoderError) throw this.encoderError;
      // Avoid backpressure buildup on slower machines by skipping frames when encoder queue is busy.
      if (this.encoder.encodeQueueSize > 6) return;
      const frame = new VideoFrame(rgba, {
        format: "RGBA",
        codedWidth: this.width,
        codedHeight: this.height,
        timestamp: relativeMs * 1000,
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
    if (this.mode === "mp4" && this.encoder && this.muxer && this.target) {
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
      // Ignore already-closed encoder.
    }
    this.gifFrames = [];
  }
}

// Convert a recorded MP4 Blob into an animated GIF by stepping a hidden HTMLVideoElement.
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
    ctx.fillText(`格式：${session.mode.toUpperCase()} · 第 ${i + 1}/${count} 帧`, 52, 98);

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
