// Screen recording overlay windows: region picker (`record-pick`), floating control bar (`record-bar`),
// click-through border (`record-frame`), and interactive browser preview simulation.
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Circle,
  Crop,
  Monitor,
  MousePointerClick,
  Pause,
  Play,
  Square,
  X,
} from "lucide-react";
import { isTauriEnv } from "../api";
import {
  LiveRecorderSession,
  formatRecordTime,
  generateDemoRecording,
  parseCapturedFrame,
  type RecordFormat,
  type RecordedAsset,
} from "./encode";
import "./record.css";

interface PickerMeta {
  originX: number;
  originY: number;
  width: number;
  height: number;
  scale: number;
  initialBox?: { x: number; y: number; width: number; height: number } | null;
}

interface ActiveMeta {
  width: number;
  height: number;
  fps: number;
  format: RecordFormat;
  showCursor: boolean;
  maxSeconds: number;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const native = isTauriEnv();

// Render the frozen desktop background in `record-pick` and let the user drag a region or choose fullscreen.
function RecordPicker({
  initialPreviewBox,
  onPreviewStart,
  onPreviewCancel,
}: {
  initialPreviewBox?: Rect | null;
  onPreviewStart?: (opts: { format: RecordFormat; showCursor: boolean; fullscreen: boolean; width: number; height: number }) => void;
  onPreviewCancel?: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [meta, setMeta] = useState<PickerMeta | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [format, setFormat] = useState<RecordFormat>("mp4");
  const [showCursor, setShowCursor] = useState(true);
  const [box, setBox] = useState<Rect | null>(initialPreviewBox ?? null);
  const [busy, setBusy] = useState(false);
  const dragOrigin = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!native) {
      setMeta({
        originX: 0,
        originY: 0,
        width: window.innerWidth,
        height: window.innerHeight,
        scale: window.devicePixelRatio || 1,
      });
      return;
    }
    let alive = true;
    void (async () => {
      try {
        const [pickerMeta, raw] = await Promise.all([
          invoke<PickerMeta>("record_picker_meta"),
          invoke<ArrayBuffer>("record_take_picker_frame"),
        ]);
        if (!alive) return;
        setMeta(pickerMeta);
        if (pickerMeta.initialBox && pickerMeta.width > 0 && pickerMeta.height > 0) {
          const sx = window.innerWidth / pickerMeta.width;
          const sy = window.innerHeight / pickerMeta.height;
          setBox({
            x: Math.round(pickerMeta.initialBox.x * sx),
            y: Math.round(pickerMeta.initialBox.y * sy),
            w: Math.round(pickerMeta.initialBox.width * sx),
            h: Math.round(pickerMeta.initialBox.height * sy),
          });
        }
        const view = new DataView(raw);
        const w = view.getUint32(0, true);
        const h = view.getUint32(4, true);
        const canvas = canvasRef.current;
        if (canvas && w > 0 && h > 0) {
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          if (ctx) {
            const img = ctx.createImageData(w, h);
            img.data.set(new Uint8Array(raw, 8, w * h * 4));
            ctx.putImageData(img, 0, 0);
          }
        }
        await invoke("record_present_picker");
      } catch {
        await invoke("record_cancel").catch(() => {});
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const cancel = () => {
    if (native) void invoke("record_cancel").catch(() => getCurrentWindow().close());
    else onPreviewCancel?.();
  };

  const canStart = fullscreen || (box !== null && box.w >= 32 && box.h >= 32);

  const begin = async () => {
    if (busy || !canStart || !meta) return;
    setBusy(true);
    if (!native) {
      const w = fullscreen || !box ? 640 : Math.max(240, Math.min(960, Math.round(box.w) & ~1));
      const h = fullscreen || !box ? 400 : Math.max(160, Math.min(600, Math.round(box.h) & ~1));
      onPreviewStart?.({ format, showCursor, fullscreen, width: w, height: h });
      return;
    }
    const scaleX = meta.width / Math.max(1, window.innerWidth);
    const scaleY = meta.height / Math.max(1, window.innerHeight);
    const region = fullscreen || !box
      ? { x: 0, y: 0, width: meta.width, height: meta.height }
      : {
          x: Math.round(box.x * scaleX),
          y: Math.round(box.y * scaleY),
          width: Math.round(box.w * scaleX),
          height: Math.round(box.h * scaleY),
        };
    try {
      await invoke("record_begin", {
        request: {
          ...region,
          fullscreen,
          format,
          showCursor,
          fps: format === "gif" ? 12 : 15,
        },
      });
    } catch {
      setBusy(false);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        cancel();
      } else if (e.key === "Enter" && canStart) {
        e.preventDefault();
        void begin();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canStart, fullscreen, format, showCursor, box, busy, meta]);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest(".rec-picker-toolbar")) return;
    setFullscreen(false);
    e.currentTarget.setPointerCapture(e.pointerId);
    dragOrigin.current = { x: e.clientX, y: e.clientY };
    setBox({ x: e.clientX, y: e.clientY, w: 0, h: 0 });
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const origin = dragOrigin.current;
    if (!origin) return;
    const x = Math.min(origin.x, e.clientX);
    const y = Math.min(origin.y, e.clientY);
    const w = Math.abs(e.clientX - origin.x);
    const h = Math.abs(e.clientY - origin.y);
    setBox({ x, y, w, h });
  };

  const onPointerUp = () => {
    dragOrigin.current = null;
  };

  const activeBox: Rect | null = fullscreen
    ? { x: 2, y: 2, w: window.innerWidth - 4, h: window.innerHeight - 4 }
    : box;

  const toolbarPos = (() => {
    if (activeBox && !fullscreen && activeBox.w >= 32 && activeBox.h >= 32) {
      const top = activeBox.y + activeBox.h + 56 < window.innerHeight
        ? activeBox.y + activeBox.h + 12
        : Math.max(16, activeBox.y - 58);
      const left = Math.max(16, Math.min(window.innerWidth - 490, activeBox.x));
      return { left, top };
    }
    return { left: "50%", bottom: 28, transform: "translateX(-50%)" };
  })();

  const physW = meta && activeBox
    ? Math.round((activeBox.w * meta.width) / Math.max(1, window.innerWidth))
    : 0;
  const physH = meta && activeBox
    ? Math.round((activeBox.h * meta.height) / Math.max(1, window.innerHeight))
    : 0;

  return (
    <div
      className="rec-picker"
      role="dialog"
      aria-label="选择录屏区域"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
    >
      {native && <canvas ref={canvasRef} className="rec-picker-canvas" />}
      {!activeBox && <div className="rec-picker-scrim" />}
      {!activeBox && (
        <div className="rec-picker-hint">拖动框选录制区域，或点击下方「全屏」开始录屏 · Esc 取消</div>
      )}
      {activeBox && activeBox.w >= 4 && activeBox.h >= 4 && (
        <div
          className="rec-picker-box"
          style={{
            left: activeBox.x,
            top: activeBox.y,
            width: activeBox.w,
            height: activeBox.h,
          }}
        >
          <span className="rec-picker-size">
            {fullscreen ? `全屏 · ${meta?.width ?? 0} × ${meta?.height ?? 0}` : `${physW} × ${physH}`}
          </span>
        </div>
      )}

      <div className="rec-picker-toolbar" style={toolbarPos}>
        <div className="rec-seg" role="group" aria-label="录制范围">
          <button
            type="button"
            aria-pressed={!fullscreen}
            onClick={() => setFullscreen(false)}
          >
            <Crop size={14} />区域
          </button>
          <button
            type="button"
            aria-pressed={fullscreen}
            onClick={() => setFullscreen(true)}
          >
            <Monitor size={14} />全屏
          </button>
        </div>

        <div className="rec-seg" role="group" aria-label="输出格式">
          <button
            type="button"
            aria-pressed={format === "mp4"}
            onClick={() => setFormat("mp4")}
          >
            MP4
          </button>
          <button
            type="button"
            aria-pressed={format === "gif"}
            onClick={() => setFormat("gif")}
          >
            GIF
          </button>
        </div>

        <button
          type="button"
          className="rec-toggle"
          aria-pressed={showCursor}
          title="录制鼠标指针与点击高亮波纹"
          onClick={() => setShowCursor((v) => !v)}
        >
          <MousePointerClick size={14} />光标高亮
        </button>

        <button
          type="button"
          className="rec-start-btn"
          disabled={!canStart || busy}
          onClick={() => void begin()}
        >
          <Circle size={12} fill="currentColor" />
          {busy ? "启动中…" : "开始录制"}
        </button>

        <button type="button" className="rec-cancel-btn" aria-label="取消录屏" onClick={cancel}>
          <X size={15} />
        </button>
      </div>
    </div>
  );
}

// Floating always-on-top control bar that pulls frames from Rust and encodes them in real time.
function RecordBar({
  previewOpts,
  onPreviewDone,
  onPreviewCancel,
}: {
  previewOpts?: { format: RecordFormat; showCursor: boolean; width: number; height: number };
  onPreviewDone?: (asset: RecordedAsset) => void;
  onPreviewCancel?: () => void;
}) {
  const [meta, setMeta] = useState<ActiveMeta | null>(() =>
    previewOpts
      ? { width: previewOpts.width, height: previewOpts.height, fps: 12, format: previewOpts.format, showCursor: previewOpts.showCursor, maxSeconds: 180 }
      : null,
  );
  const [paused, setPaused] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [stopping, setStopping] = useState(false);
  const [statusText, setStatusText] = useState("");
  const pausedRef = useRef(false);
  const stoppingRef = useRef(false);
  const sessionRef = useRef<LiveRecorderSession | null>(null);
  const elapsedRef = useRef(0);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  // Browser preview timer
  useEffect(() => {
    if (native) return;
    let last = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      if (!pausedRef.current && !stoppingRef.current) {
        elapsedRef.current += now - last;
        setElapsedMs(elapsedRef.current);
      }
      last = now;
    }, 100);
    return () => window.clearInterval(id);
  }, []);

  // Native capture & live WebCodecs/GIF encoding loop
  useEffect(() => {
    if (!native) return;
    let disposed = false;
    let lastSeq = 0;

    void (async () => {
      try {
        const active = await invoke<ActiveMeta>("record_meta");
        if (disposed) return;
        setMeta(active);
        const session = await LiveRecorderSession.create(
          active.width,
          active.height,
          active.fps,
          active.format,
        );
        if (disposed) {
          session.abort();
          return;
        }
        sessionRef.current = session;

        const stepMs = Math.max(30, Math.floor(1000 / active.fps));
        while (!disposed && !stoppingRef.current) {
          const tickStart = performance.now();
          if (!pausedRef.current) {
            const raw = await invoke<ArrayBuffer>("record_pull_frame", { afterSeq: lastSeq });
            if (disposed || stoppingRef.current) break;
            const parsed = parseCapturedFrame(raw);
            if (parsed && parsed.seq > lastSeq) {
              lastSeq = parsed.seq;
              elapsedRef.current = parsed.timestampMs;
              setElapsedMs(parsed.timestampMs);
              session.pushFrame(parsed.rgba, parsed.timestampMs);
              if (parsed.timestampMs >= active.maxSeconds * 1000) {
                void stop();
                break;
              }
            }
          }
          const wait = stepMs - (performance.now() - tickStart);
          await new Promise((r) => window.setTimeout(r, Math.max(15, wait)));
        }
      } catch (e) {
        setStatusText(String(e));
      }
    })();

    return () => {
      disposed = true;
      sessionRef.current?.abort();
    };
  }, []);

  const togglePause = () => {
    if (stopping) return;
    const next = !paused;
    setPaused(next);
    if (native) void invoke("record_set_paused", { paused: next }).catch(() => {});
  };

  const stop = async () => {
    if (stoppingRef.current) return;
    stoppingRef.current = true;
    setStopping(true);
    setStatusText("正在生成…");

    if (!native) {
      try {
        const format = previewOpts?.format ?? "mp4";
        const encoded = await generateDemoRecording(
          format,
          previewOpts?.showCursor ?? true,
          Math.max(1200, elapsedRef.current),
          previewOpts?.width ?? 560,
          previewOpts?.height ?? 340,
        );
        const blob = new Blob([new Uint8Array(encoded.bytes)], {
          type: encoded.ext === "gif" ? "image/gif" : "video/mp4",
        });
        const url = URL.createObjectURL(blob);
        const name = `/示例/手边录屏-演示.${encoded.ext}`;
        onPreviewDone?.({
          mp4Path: encoded.ext === "mp4" ? name : null,
          gifPath: encoded.ext === "gif" ? name : null,
          primaryFormat: encoded.ext,
          width: encoded.width,
          height: encoded.height,
          durationMs: encoded.durationMs,
          bytes: encoded.bytes.byteLength,
          frames: encoded.frames,
          previewMp4Url: encoded.ext === "mp4" ? url : undefined,
          previewGifUrl: encoded.ext === "gif" ? url : undefined,
        });
      } catch (e) {
        setStatusText(String(e));
        stoppingRef.current = false;
        setStopping(false);
      }
      return;
    }

    try {
      await invoke("record_stop_capture");
      const session = sessionRef.current;
      if (!session) throw new Error("录屏会话未就绪");
      const encoded = await session.finish();
      sessionRef.current = null;
      await invoke("record_finish", encoded.bytes, {
        headers: {
          "x-ext": encoded.ext,
          "x-width": String(encoded.width),
          "x-height": String(encoded.height),
          "x-duration-ms": String(encoded.durationMs),
          "x-frames": String(encoded.frames),
        },
      });
    } catch (e) {
      setStatusText(String(e));
      window.setTimeout(() => {
        void invoke("record_cancel").catch(() => getCurrentWindow().close());
      }, 1500);
    }
  };

  const cancel = () => {
    stoppingRef.current = true;
    sessionRef.current?.abort();
    if (native) void invoke("record_cancel").catch(() => getCurrentWindow().close());
    else onPreviewCancel?.();
  };

  const bar = (
    <div className="rec-bar" role="toolbar" aria-label="录屏控制条">
      <div
        className="rec-bar-drag"
        onPointerDown={(e) => {
          if (native && e.button === 0) void getCurrentWindow().startDragging().catch(() => {});
        }}
        title="拖动移动控制条（不会录进画面）"
      >
        <span className="rec-dot" data-paused={paused} />
        <span className="rec-timer">{statusText || formatRecordTime(elapsedMs)}</span>
        {meta && !statusText && (
          <span className="rec-badge">
            {meta.format.toUpperCase()} · {meta.width}×{meta.height}
          </span>
        )}
      </div>

      <button
        type="button"
        className="rec-bar-btn"
        disabled={stopping}
        title={paused ? "继续录制" : "暂停录制"}
        onClick={togglePause}
      >
        {paused ? <Play size={13} /> : <Pause size={13} />}
        {paused ? "继续" : "暂停"}
      </button>

      <button
        type="button"
        className="rec-bar-btn stop"
        disabled={stopping}
        title="停止录制并预览"
        onClick={() => void stop()}
      >
        <Square size={12} fill="currentColor" />
        完成
      </button>

      <button
        type="button"
        className="rec-bar-btn"
        disabled={stopping}
        aria-label="取消录屏"
        title="放弃本次录屏"
        onClick={cancel}
      >
        <X size={14} />
      </button>
    </div>
  );

  if (!native) {
    return <div className="rec-bar-preview-shell">{bar}</div>;
  }
  return <div className="rec-bar-wrap">{bar}</div>;
}

export function RecordHost() {
  const [previewPhase, setPreviewPhase] = useState<"idle" | "pick" | "bar">("idle");
  const [previewInitBox, setPreviewInitBox] = useState<Rect | null>(null);
  const [previewOpts, setPreviewOpts] = useState<{ format: RecordFormat; showCursor: boolean; width: number; height: number }>({
    format: "mp4",
    showCursor: true,
    width: 560,
    height: 340,
  });

  useEffect(() => {
    if (native) return;
    const onOpen = (e: Event) => {
      const detail = (e as CustomEvent<Rect | null | undefined>).detail;
      setPreviewInitBox(detail && detail.w >= 32 && detail.h >= 32 ? detail : null);
      setPreviewPhase("pick");
    };
    window.addEventListener("preview-record", onOpen);
    return () => window.removeEventListener("preview-record", onOpen);
  }, []);

  if (native) {
    const label = getCurrentWindow().label;
    if (label === "record-pick") return <RecordPicker />;
    if (label === "record-bar") return <RecordBar />;
    if (label === "record-frame") return <div className="rec-frame-border" aria-hidden="true" />;
    return null;
  }

  if (previewPhase === "pick") {
    return (
      <RecordPicker
        initialPreviewBox={previewInitBox}
        onPreviewStart={(opts) => {
          setPreviewOpts({ format: opts.format, showCursor: opts.showCursor, width: opts.width, height: opts.height });
          setPreviewPhase("bar");
        }}
        onPreviewCancel={() => setPreviewPhase("idle")}
      />
    );
  }
  if (previewPhase === "bar") {
    return (
      <RecordBar
        previewOpts={previewOpts}
        onPreviewDone={(asset) => {
          setPreviewPhase("idle");
          window.dispatchEvent(new CustomEvent("preview-record-ready", { detail: asset }));
        }}
        onPreviewCancel={() => setPreviewPhase("idle")}
      />
    );
  }
  return null;
}
