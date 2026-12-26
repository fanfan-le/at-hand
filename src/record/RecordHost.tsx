// Screen recording overlay windows: region picker (`record-pick`), floating control bar (`record-bar`),
// click-through border (`record-frame`), and interactive browser preview simulation.
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { emitTo, listen } from "@tauri-apps/api/event";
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
import { adjust, edges, type Edge } from "../shot/crop";
import {
  LiveRecorderSession,
  drawPickerFrame,
  formatRecordTime,
  generateDemoRecording,
  parseCapturedFrame,
  type RecordFormat,
  type RecordOutputExt,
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
  nativeEncoder: boolean;
  pauseShortcut?: string | null;
  stopShortcut?: string | null;
}

interface RecordStatus {
  elapsedMs: number;
  frames: number;
  paused: boolean;
  finished: boolean;
  error: string | null;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const native = isTauriEnv();
const viewport = () => ({ width: Math.max(1, window.innerWidth), height: Math.max(1, window.innerHeight) });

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
  const [view, setView] = useState(viewport);
  const [fullscreen, setFullscreen] = useState(false);
  const [format, setFormat] = useState<RecordFormat>("mp4");
  const [showCursor, setShowCursor] = useState(true);
  const [box, setBox] = useState<Rect | null>(initialPreviewBox ?? null);
  const [busy, setBusy] = useState(false);
  const [errorText, setErrorText] = useState("");
  const dragState = useRef<
    | { mode: "new"; x: number; y: number; id: number }
    | { mode: "adjust"; edge: Edge; x: number; y: number; base: Rect; id: number }
    | null
  >(null);

  useEffect(() => {
    const onResize = () => setView(viewport());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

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
        const canvas = canvasRef.current;
        if (canvas) {
          await drawPickerFrame(canvas, raw);
        }
        if (!alive) return;
        await invoke("record_present_picker");
        const curView = viewport();
        setView(curView);
        if (pickerMeta.initialBox && pickerMeta.width > 0 && pickerMeta.height > 0) {
          const sx = curView.width / pickerMeta.width;
          const sy = curView.height / pickerMeta.height;
          setBox({
            x: Math.round(pickerMeta.initialBox.x * sx),
            y: Math.round(pickerMeta.initialBox.y * sy),
            w: Math.round(pickerMeta.initialBox.width * sx),
            h: Math.round(pickerMeta.initialBox.height * sy),
          });
        }
      } catch (e) {
        await emitTo("main", "capture-error", "录屏初始化失败 · " + String(e)).catch(() => {});
        await invoke("record_cancel").catch(() => getCurrentWindow().close());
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
    setErrorText("");
    if (!native) {
      const w = fullscreen || !box ? 640 : Math.max(240, Math.min(960, Math.round(box.w) & ~1));
      const h = fullscreen || !box ? 400 : Math.max(160, Math.min(600, Math.round(box.h) & ~1));
      onPreviewStart?.({ format, showCursor, fullscreen, width: w, height: h });
      return;
    }
    const curView = viewport();
    const scaleX = meta.width / curView.width;
    const scaleY = meta.height / curView.height;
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
    } catch (e) {
      setBusy(false);
      setErrorText(String(e));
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
      } else if (
        !fullscreen &&
        box &&
        box.w >= 32 &&
        box.h >= 32 &&
        !busy &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        e.key.startsWith("Arrow")
      ) {
        e.preventDefault();
        const step = e.shiftKey ? 1 : 2;
        const dx = (Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft")) * step;
        const dy = (Number(e.key === "ArrowDown") - Number(e.key === "ArrowUp")) * step;
        const next = adjust(
          { x: box.x, y: box.y, width: box.w, height: box.h },
          e.shiftKey ? "se" : "move",
          dx,
          dy,
          view,
        );
        if (next.width >= 32 && next.height >= 32) {
          setBox({ x: next.x, y: next.y, w: next.width, h: next.height });
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canStart, fullscreen, format, showCursor, box, busy, meta, view]);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest(".rec-picker-toolbar")) return;
    setErrorText("");
    const edge = (e.target as HTMLElement).dataset.edge as Edge | undefined;
    if (edge && box && !fullscreen) {
      e.currentTarget.setPointerCapture(e.pointerId);
      dragState.current = { mode: "adjust", edge, x: e.clientX, y: e.clientY, base: box, id: e.pointerId };
      return;
    }
    setFullscreen(false);
    e.currentTarget.setPointerCapture(e.pointerId);
    dragState.current = { mode: "new", x: e.clientX, y: e.clientY, id: e.pointerId };
    setBox({ x: e.clientX, y: e.clientY, w: 0, h: 0 });
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const state = dragState.current;
    if (!state || state.id !== e.pointerId) return;
    if (state.mode === "adjust") {
      const next = adjust(
        { x: state.base.x, y: state.base.y, width: state.base.w, height: state.base.h },
        state.edge,
        e.clientX - state.x,
        e.clientY - state.y,
        view,
      );
      setBox({
        x: next.x,
        y: next.y,
        w: Math.max(32, next.width),
        h: Math.max(32, next.height),
      });
      return;
    }
    const x = Math.min(state.x, e.clientX);
    const y = Math.min(state.y, e.clientY);
    const w = Math.abs(e.clientX - state.x);
    const h = Math.abs(e.clientY - state.y);
    setBox({ x, y, w, h });
  };

  const onPointerUp = () => {
    dragState.current = null;
  };

  const activeBox: Rect | null = fullscreen
    ? { x: 2, y: 2, w: view.width - 4, h: view.height - 4 }
    : box;

  const toolbarPos = (() => {
    if (activeBox && !fullscreen && activeBox.w >= 32 && activeBox.h >= 32) {
      const top = activeBox.y + activeBox.h + 56 < view.height
        ? activeBox.y + activeBox.h + 12
        : Math.max(16, activeBox.y - 58);
      const left = Math.max(16, Math.min(view.width - 490, activeBox.x));
      return { left, top };
    }
    return { left: "50%", bottom: 28, transform: "translateX(-50%)" };
  })();

  const physW = meta && activeBox
    ? Math.round((activeBox.w * meta.width) / view.width)
    : 0;
  const physH = meta && activeBox
    ? Math.round((activeBox.h * meta.height) / view.height)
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
      {(!activeBox || errorText || (!fullscreen && canStart)) && (
        <div className="rec-picker-hint">
          {errorText
            ? errorText
            : !activeBox
              ? "拖动框选录制区域，或点击下方「全屏」开始录屏 · Esc 取消"
              : "拖动选区或四角可微调 · 方向键移动 / Shift+方向键缩放 · Enter 开始 · Esc 取消"}
        </div>
      )}
      {activeBox && activeBox.w >= 4 && activeBox.h >= 4 && (
        <div
          className="rec-picker-box"
          data-adjustable={!fullscreen && canStart}
          data-edge={!fullscreen && canStart ? "move" : undefined}
          style={{
            left: activeBox.x,
            top: activeBox.y,
            width: activeBox.w,
            height: activeBox.h,
          }}
        >
          <span
            className="rec-picker-size"
            data-edge={!fullscreen && canStart ? "move" : undefined}
            style={{ top: activeBox.y > 34 ? -30 : 8 }}
          >
            {fullscreen ? `全屏 · ${meta?.width ?? 0} × ${meta?.height ?? 0}` : `${physW} × ${physH}`}
          </span>
          {!fullscreen && canStart && edges.map((edge) => (
            <i
              key={edge}
              data-edge={edge}
              className="rec-grip"
              style={{
                cursor: edge + "-resize",
                left: edge.includes("w") ? 0 : edge.includes("e") ? "100%" : "50%",
                top: edge.includes("n") ? 0 : edge.includes("s") ? "100%" : "50%",
              }}
            />
          ))}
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

        <button type="button" className="rec-cancel-btn" title="取消录屏 (Esc)" aria-label="取消录屏" onClick={cancel}>
          <X size={15} />
        </button>
      </div>
    </div>
  );
}

// Floating always-on-top control bar driving native macOS MP4 or webview real-time encoding.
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
      ? {
          width: previewOpts.width,
          height: previewOpts.height,
          fps: 12,
          format: previewOpts.format,
          showCursor: previewOpts.showCursor,
          maxSeconds: 180,
          nativeEncoder: false,
        }
      : null,
  );
  const [displayExt, setDisplayExt] = useState<RecordOutputExt>(previewOpts?.format ?? "mp4");
  const [paused, setPaused] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [stopping, setStopping] = useState(false);
  const [statusText, setStatusText] = useState("");
  const metaRef = useRef<ActiveMeta | null>(meta);
  const pausedRef = useRef(false);
  const stoppingRef = useRef(false);
  const sessionRef = useRef<LiveRecorderSession | null>(null);
  const lastSeqRef = useRef(0);
  const elapsedRef = useRef(0);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    if (!native) return;
    document.documentElement.classList.add("rec-transparent");
    return () => document.documentElement.classList.remove("rec-transparent");
  }, []);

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

  const failAndClose = (message: string) => {
    setStatusText(message);
    if (native) {
      void emitTo("main", "capture-error", "录屏失败 · " + message).catch(() => {});
      window.setTimeout(() => {
        void invoke("record_cancel").catch(() => getCurrentWindow().close());
      }, 1400);
    }
  };

  // Native capture status polling (macOS MP4) or frame pulling + WebCodecs/MediaRecorder/GIF encoding.
  useEffect(() => {
    if (!native) return;
    let disposed = false;

    void (async () => {
      try {
        const active = await invoke<ActiveMeta>("record_meta");
        if (disposed) return;
        metaRef.current = active;
        setMeta(active);
        setDisplayExt(active.format);

        if (active.nativeEncoder) {
          while (!disposed && !stoppingRef.current) {
            const st = await invoke<RecordStatus>("record_status");
            if (disposed || stoppingRef.current) break;
            elapsedRef.current = st.elapsedMs;
            setElapsedMs(st.elapsedMs);
            if (st.error) {
              failAndClose(st.error);
              break;
            }
            if (st.finished) {
              void stop();
              break;
            }
            await new Promise((r) => window.setTimeout(r, 120));
          }
          return;
        }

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
        setDisplayExt(session.outputExt);

        const stepMs = Math.max(30, Math.floor(1000 / active.fps));
        while (!disposed && !stoppingRef.current) {
          const tickStart = performance.now();
          if (!pausedRef.current) {
            const raw = await invoke<ArrayBuffer>("record_pull_frame", {
              afterSeq: lastSeqRef.current,
            });
            if (disposed || stoppingRef.current) break;
            const parsed = parseCapturedFrame(raw);
            if (parsed && parsed.seq > lastSeqRef.current) {
              lastSeqRef.current = parsed.seq;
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
        if (!disposed && !stoppingRef.current) {
          failAndClose(String(e));
        }
      }
    })();

    return () => {
      disposed = true;
      sessionRef.current?.abort();
    };
  }, []);

  const togglePause = () => {
    if (stoppingRef.current) return;
    setPaused((prev) => {
      const next = !prev;
      pausedRef.current = next;
      if (native) void invoke("record_set_paused", { paused: next }).catch(() => {});
      return next;
    });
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
        const mime =
          encoded.ext === "gif"
            ? "image/gif"
            : encoded.ext === "webm"
              ? "video/webm"
              : "video/mp4";
        const blob = new Blob([new Uint8Array(encoded.bytes)], { type: mime });
        const url = URL.createObjectURL(blob);
        const name = `/示例/手边录屏-演示.${encoded.ext}`;
        onPreviewDone?.({
          mp4Path: encoded.ext === "gif" ? null : name,
          gifPath: encoded.ext === "gif" ? name : null,
          primaryFormat: encoded.ext === "gif" ? "gif" : "mp4",
          width: encoded.width,
          height: encoded.height,
          durationMs: encoded.durationMs,
          bytes: encoded.bytes.byteLength,
          frames: encoded.frames,
          previewMp4Url: encoded.ext === "gif" ? undefined : url,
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
      if (metaRef.current?.nativeEncoder) {
        await invoke("record_finish_native");
        return;
      }

      const session = sessionRef.current;
      if (!session) throw new Error("录屏会话未就绪");
      // If user clicked Finish immediately after starting, give the capture loop a moment for frame 1.
      for (let attempt = 0; attempt < 8 && session.frames === 0; attempt++) {
        const raw = await invoke<ArrayBuffer>("record_pull_frame", {
          afterSeq: lastSeqRef.current,
        });
        const parsed = parseCapturedFrame(raw);
        if (parsed && parsed.seq > lastSeqRef.current) {
          lastSeqRef.current = parsed.seq;
          session.pushFrame(parsed.rgba, parsed.timestampMs);
          break;
        }
        await new Promise((r) => window.setTimeout(r, 50));
      }
      await invoke("record_stop_capture");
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
      failAndClose(String(e));
    }
  };

  const cancel = () => {
    stoppingRef.current = true;
    sessionRef.current?.abort();
    if (native) void invoke("record_cancel").catch(() => getCurrentWindow().close());
    else onPreviewCancel?.();
  };

  const actionsRef = useRef({ togglePause, stop, cancel });
  actionsRef.current = { togglePause, stop, cancel };

  // Global recording hotkeys emitted from Rust + local keyboard shortcuts when bar is focused.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || stoppingRef.current) return;
      if (e.code === "Space") {
        e.preventDefault();
        actionsRef.current.togglePause();
      } else if (e.key === "Enter") {
        e.preventDefault();
        void actionsRef.current.stop();
      } else if (e.key === "Escape") {
        e.preventDefault();
        actionsRef.current.cancel();
      }
    };
    window.addEventListener("keydown", onKey);
    if (!native) return () => window.removeEventListener("keydown", onKey);
    const offPause = listen("record:toggle-pause", () => actionsRef.current.togglePause());
    const offStop = listen("record:stop", () => void actionsRef.current.stop());
    return () => {
      window.removeEventListener("keydown", onKey);
      void offPause.then((fn) => fn());
      void offStop.then((fn) => fn());
    };
  }, []);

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
            {displayExt.toUpperCase()} · {meta.width}×{meta.height}
          </span>
        )}
      </div>

      <button
        type="button"
        className="rec-bar-btn"
        disabled={stopping}
        title={
          (paused ? "继续录制" : "暂停录制") +
          (meta?.pauseShortcut ? ` (${meta.pauseShortcut})` : "")
        }
        onClick={togglePause}
      >
        {paused ? <Play size={13} /> : <Pause size={13} />}
        {paused ? "继续" : "暂停"}
      </button>

      <button
        type="button"
        className="rec-bar-btn stop"
        disabled={stopping}
        title={"停止录制并预览" + (meta?.stopShortcut ? ` (${meta.stopShortcut})` : "")}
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

function RecordFrameBorder() {
  useEffect(() => {
    document.documentElement.classList.add("rec-transparent");
    return () => document.documentElement.classList.remove("rec-transparent");
  }, []);
  return <div className="rec-frame-border" aria-hidden="true" />;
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
    if (label === "record-frame") return <RecordFrameBorder />;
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
