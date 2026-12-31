import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { isTauriEnv } from "../api";
import type { Line } from "./extract";

export type OcrMode = "neural" | "native";
export type OcrEngineStatus = { neuralReady: boolean; missing: string[] };

const MODE_STORAGE_KEY = "at-hand-ocr-mode";
const QUICK_STORAGE_KEY = "at-hand-quick-ocr";
const IDLE_TERMINATE_MS = 180_000;

// Older profiles keep the review step until users explicitly enable automatic copying.
export function readQuickOcr() {
  try {
    return localStorage.getItem(QUICK_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

// Read back the saved preference so the settings UI reflects what new screenshot windows see.
export function saveQuickOcr(enabled: boolean) {
  try {
    localStorage.setItem(QUICK_STORAGE_KEY, enabled ? "1" : "0");
  } catch {
    // Restricted storage may still allow reading the previous preference.
  }
  return readQuickOcr();
}

export function readOcrMode(): OcrMode {
  try {
    return localStorage.getItem(MODE_STORAGE_KEY) === "native" ? "native" : "neural";
  } catch {
    return "neural";
  }
}

export function saveOcrMode(mode: OcrMode) {
  try {
    localStorage.setItem(MODE_STORAGE_KEY, mode);
  } catch {
    /* Ignore storage errors in restricted contexts. */
  }
}

export async function getOcrEngineStatus(): Promise<OcrEngineStatus> {
  if (!isTauriEnv()) return { neuralReady: false, missing: [] };
  try {
    return await invoke<OcrEngineStatus>("ocr_engine_status");
  } catch {
    return { neuralReady: false, missing: [] };
  }
}

type PendingJob = {
  resolve: (lines: Line[]) => void;
  reject: (err: Error) => void;
};

let worker: Worker | null = null;
let readyPromise: Promise<Worker> | null = null;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let jobSeq = 0;
const pending = new Map<number, PendingJob>();

function clearIdleTimer() {
  if (idleTimer) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
}

// Terminate the WASM worker after prolonged inactivity so Emscripten heap returns to the OS.
function scheduleIdleRelease() {
  clearIdleTimer();
  if (pending.size > 0) return;
  idleTimer = setTimeout(() => {
    if (pending.size > 0) return;
    terminateOcrWorker();
  }, IDLE_TERMINATE_MS);
}

export function terminateOcrWorker() {
  clearIdleTimer();
  const current = worker;
  worker = null;
  readyPromise = null;
  for (const [, job] of pending) {
    job.reject(new Error("离线识字引擎已重置"));
  }
  pending.clear();
  if (current) current.terminate();
}

function toOwnedArrayBuffer(raw: unknown, label: string): ArrayBuffer {
  if (raw instanceof ArrayBuffer) return raw;
  if (ArrayBuffer.isView(raw)) {
    const view = raw as ArrayBufferView;
    const copy = new Uint8Array(view.byteLength);
    copy.set(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
    return copy.buffer;
  }
  throw new Error(`无法读取二进制数据: ${label}`);
}

async function loadAssetBuffer(name: string): Promise<ArrayBuffer> {
  const res = await invoke<ArrayBuffer>("ocr_read_asset", { name });
  return toOwnedArrayBuffer(res, name);
}

async function ensureWorker(): Promise<Worker> {
  clearIdleTimer();
  if (readyPromise) return readyPromise;
  readyPromise = (async () => {
    const status = await getOcrEngineStatus();
    if (!status.neuralReady) {
      throw new Error("离线高精度识字模型未就绪");
    }
    const [det, rec, dict] = await Promise.all([
      loadAssetBuffer("ch_PP-OCRv4_det_infer.onnx"),
      loadAssetBuffer("ch_PP-OCRv4_rec_infer.onnx"),
      loadAssetBuffer("ppocr_keys_v1.txt"),
    ]);

    const instance = new Worker(new URL("./ocr.worker.ts", import.meta.url), { type: "module" });
    worker = instance;

    await new Promise<void>((resolve, reject) => {
      const onInitMessage = (event: MessageEvent<{ type: string; error?: string }>) => {
        if (event.data.type === "ready") {
          instance.removeEventListener("message", onInitMessage);
          instance.removeEventListener("error", onInitError);
          resolve();
        } else if (event.data.type === "init-error") {
          instance.removeEventListener("message", onInitMessage);
          instance.removeEventListener("error", onInitError);
          reject(new Error(event.data.error || "初始化离线识字引擎失败"));
        }
      };
      const onInitError = (event: ErrorEvent) => {
        instance.removeEventListener("message", onInitMessage);
        instance.removeEventListener("error", onInitError);
        reject(new Error(event.message || "离线识字 Worker 启动失败"));
      };
      instance.addEventListener("message", onInitMessage);
      instance.addEventListener("error", onInitError);
      instance.postMessage({ type: "init", det, rec, dict }, [det, rec, dict]);
    });

    instance.onmessage = (
      event: MessageEvent<{ type: string; id?: number; lines?: Line[]; error?: string }>,
    ) => {
      const msg = event.data;
      if (msg.id == null) return;
      const job = pending.get(msg.id);
      if (!job) return;
      pending.delete(msg.id);
      scheduleIdleRelease();
      if (msg.type === "result") job.resolve(msg.lines ?? []);
      else job.reject(new Error(msg.error || "离线识字失败"));
    };
    instance.onerror = (event: ErrorEvent) => {
      const err = new Error(event.message || "离线识字进程异常");
      for (const [, job] of pending) job.reject(err);
      pending.clear();
      terminateOcrWorker();
    };
    scheduleIdleRelease();
    return instance;
  })().catch((error) => {
    terminateOcrWorker();
    throw error;
  });
  return readyPromise;
}

// Run PP-OCRv4 directly in main's persistent Worker, transferring RGBA bytes zero-copy.
export async function recognizeRgbaNeural(
  rgba: ArrayBuffer,
  width: number,
  height: number,
): Promise<Line[]> {
  const instance = await ensureWorker();
  clearIdleTimer();
  const id = ++jobSeq;
  return new Promise<Line[]>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    instance.postMessage({ type: "run", id, rgba, width, height }, [rgba]);
  });
}

// Mount once in the always-alive `main` window to serve pre-warm and relayed screenshot OCR jobs.
export function mountMainOcrHost(): () => void {
  if (!isTauriEnv()) return () => {};
  const offWarm = listen("ocr-warm", () => {
    if (readOcrMode() === "native" && !readQuickOcr()) return;
    void ensureWorker().catch(() => {});
  });
  const offJob = listen<{ id: number; width: number; height: number }>("ocr-job", async ({ payload }) => {
    const { id, width, height } = payload;
    try {
      const raw = await invoke<ArrayBuffer>("ocr_take_crop", { id });
      const buf = toOwnedArrayBuffer(raw, `crop-${id}`);
      const lines = await recognizeRgbaNeural(buf, width, height);
      await invoke("ocr_complete_job", { id, lines, error: null });
    } catch (error) {
      await invoke("ocr_complete_job", {
        id,
        lines: null,
        error: error instanceof Error ? error.message : String(error),
      }).catch(() => {});
    }
  });
  return () => {
    void offWarm.then((stop) => stop());
    void offJob.then((stop) => stop());
    terminateOcrWorker();
  };
}
