import { Briefcase, Columns2, Copy, Download, RefreshCw, TextSelect, X } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow, LogicalSize } from "@tauri-apps/api/window";
import { isTauriEnv } from "../api";
import { chord, labelKey, readKeys } from "./keys";
import { pinText } from "./pinText";
import { fromImage, output } from "./source";
import { computePixelDiff } from "./diff";
import type { Box } from "./drawing";

export type PinData = Box & { blob: Blob };
type CompareMode = "curtain" | "onion" | "diff";

// The pin owns only the cropped PNG. Closing it releases the object URL and all listeners.
export function Pinned({
  pin,
  peers = [],
  close,
}: {
  pin: PinData;
  peers?: PinData[];
  close: () => void;
}) {
  const [src, setSrc] = useState("");
  const [peerBlob, setPeerBlob] = useState<Blob | null>(null);
  const [peerSrc, setPeerSrc] = useState("");
  const [peerCount, setPeerCount] = useState(0);
  const [peerIndex, setPeerIndex] = useState(0);
  const [mode, setMode] = useState<CompareMode>("curtain");
  const [split, setSplit] = useState(50);
  const [opacity, setOpacity] = useState(50);
  const [diffRatio, setDiffRatio] = useState<number | null>(null);
  const [status, setStatus] = useState("");
  const [saveMenu, setSaveMenu] = useState(false);
  const [saving, setSaving] = useState(false);
  const reader = useMemo(() => pinText(pin.blob), [pin.blob]);
  const [reading, setReading] = useState(false);
  const shortcuts = readKeys().keys;
  useEffect(() => () => reader.cancel(), [reader]);
  const [pos, setPos] = useState({ x: pin.x, y: pin.y });
  const [zoom, setZoom] = useState(1);
  const region = useRef<HTMLDivElement>(null);
  const diffCanvas = useRef<HTMLCanvasElement>(null);
  const grip = useRef<{ x: number; y: number }>();
  const native = isTauriEnv();
  const width = Math.max(136, Math.round(pin.width * zoom));
  const height = Math.max(58, Math.round(pin.height * zoom));
  const comparing = Boolean(peerBlob && peerSrc);

  useEffect(() => {
    region.current?.focus();
    const url = URL.createObjectURL(pin.blob);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [pin]);

  useEffect(() => {
    if (!peerBlob) {
      setPeerSrc("");
      setDiffRatio(null);
      return;
    }
    const url = URL.createObjectURL(peerBlob);
    setPeerSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [peerBlob]);

  useEffect(() => {
    if (!native) {
      setPeerCount(peers.length);
      return;
    }
    let alive = true;
    void pin.blob
      .arrayBuffer()
      .then((buf) => invoke<number>("register_pin", buf))
      .then((total) => {
        if (alive) setPeerCount(Math.max(0, total - 1));
      })
      .catch(() => {});
    const off = listen<number>("pin-count", ({ payload }) => {
      if (alive) setPeerCount(Math.max(0, payload - 1));
    });
    return () => {
      alive = false;
      void off.then((fn) => fn());
    };
  }, [native, pin, peers.length]);

  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => setStatus(""), 2100);
    return () => clearTimeout(timer);
  }, [status]);

  // Render pixel-level diff only when the user selects Diff view.
  useLayoutEffect(() => {
    if (mode !== "diff" || !peerBlob) return;
    let cancelled = false;
    void Promise.all([fromImage(pin.blob), fromImage(peerBlob)])
      .then(([a, b]) => {
        if (cancelled) return;
        const aData = a.getContext("2d")!.getImageData(0, 0, a.width, a.height).data;
        const bData = b.getContext("2d")!.getImageData(0, 0, b.width, b.height).data;
        const res = computePixelDiff(aData, a.width, a.height, bData, b.width, b.height);
        const target = diffCanvas.current;
        if (!target) return;
        target.width = res.width;
        target.height = res.height;
        target.getContext("2d")!.putImageData(new ImageData(res.data, res.width, res.height), 0, 0);
        setDiffRatio(res.ratio);
      })
      .catch((e) => {
        if (!cancelled) setStatus("对比失败 · " + String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [mode, pin.blob, peerBlob]);

  async function loadPeer(nextIndex: number) {
    if (!native) {
      if (!peers.length) {
        setStatus("再钉一张图即可叠加对比");
        return;
      }
      const chosen = peers[nextIndex % peers.length];
      setPeerIndex(nextIndex % peers.length);
      setPeerBlob(chosen.blob);
      return;
    }
    try {
      const bytes = await invoke<ArrayBuffer>("take_compare_pin", { offset: nextIndex });
      setPeerIndex(nextIndex);
      setPeerBlob(new Blob([bytes], { type: "image/png" }));
    } catch (e) {
      setStatus(String(e));
    }
  }

  function toggleCompare() {
    if (comparing) {
      setPeerBlob(null);
      setMode("curtain");
      return;
    }
    void loadPeer(0);
  }

  // Keep the pin in place so repeated copies and comparisons never need a new capture.
  async function copyText() {
    if (reading) return;
    // Disabling a focused button would otherwise send the next shortcut to the document.
    region.current?.focus();
    setReading(true);
    setStatus("");
    try {
      if (await reader.copy()) setStatus("已复制文字");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      setReading(false);
    }
  }

  function dismiss() {
    reader.cancel();
    close();
  }

  // In the browser several pins can coexist, so keyboard actions stay on the focused pin.
  async function send(action: "copy" | "save" | "pocket") {
    if (saving) return;
    setSaving(true);
    setSaveMenu(false);
    try {
      if (await output(pin.blob, action)) {
        setStatus(
          action === "copy" ? "已复制" : action === "pocket" ? "已存入随手口袋" : "已保存",
        );
      }
    } catch (e) {
      setStatus(String(e));
    } finally {
      setSaving(false);
    }
  }

  function scale(value: number) {
    const next = Math.max(0.2, Math.min(4, value));
    if (native) {
      const w = Math.max(136, Math.round(pin.width * next));
      const h = Math.max(58, Math.round(pin.height * next));
      void getCurrentWindow()
        .setSize(new LogicalSize(w, h))
        .then(() => setZoom(next))
        .catch((e) => setStatus(String(e)));
    } else setZoom(next);
  }

  return (
    <div
      className="shot-pin"
      ref={region}
      aria-label="钉图"
      role="region"
      tabIndex={0}
      style={
        native
          ? undefined
          : {
              width: Math.min(width, innerWidth),
              height: Math.min(height, innerHeight),
              left: Math.max(0, Math.min(innerWidth - width, pos.x)),
              top: Math.max(0, Math.min(innerHeight - height, pos.y)),
            }
      }
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || e.defaultPrevented) return;
        const key = chord(e.nativeEvent);
        const keys = readKeys().keys;
        if (e.key === "Escape") {
          if (saveMenu) setSaveMenu(false);
          else if (comparing) setPeerBlob(null);
          else dismiss();
        } else if (key === keys.ocr || key === keys.copy || key === keys.save) {
          if (!e.repeat && !reading && !saving) {
            if (key === keys.ocr) void copyText();
            else if (key === keys.copy) void send("copy");
            else setSaveMenu((open) => !open);
          }
        } else return;
        e.preventDefault();
      }}
      onWheel={(e) => scale(zoom * (e.deltaY > 0 ? 0.9 : 1 / 0.9))}
    >
      {comparing && mode === "diff" ? (
        <canvas
          ref={diffCanvas}
          className="shot-diff-canvas"
          onDoubleClick={() => scale(1)}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.currentTarget.parentElement?.focus();
            if (native) return void getCurrentWindow().startDragging();
          }}
        />
      ) : (
        <>
          <img
            src={src || undefined}
            alt="已钉住的截图"
            draggable={false}
            title="拖动移动 · 滚轮缩放 · 双击复原 · Esc 关闭"
            onDoubleClick={() => scale(1)}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              if (saveMenu) setSaveMenu(false);
              e.currentTarget.parentElement?.focus();
              if (native) return void getCurrentWindow().startDragging();
              const b = e.currentTarget.getBoundingClientRect();
              grip.current = { x: e.clientX - b.left, y: e.clientY - b.top };
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (grip.current) setPos({ x: e.clientX - grip.current.x, y: e.clientY - grip.current.y });
            }}
            onLostPointerCapture={() => {
              grip.current = undefined;
            }}
          />
          {comparing && mode === "curtain" && (
            <>
              <img
                src={peerSrc}
                alt="对比截图"
                draggable={false}
                className="shot-diff-overlay"
                style={{ clipPath: `inset(0 0 0 ${split}%)` }}
              />
              <div
                className="shot-diff-divider"
                style={{ left: `${split}%` }}
                title="左右拖动卷帘对比"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerMove={(e) => {
                  if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
                  const rect = region.current?.getBoundingClientRect();
                  if (!rect || !rect.width) return;
                  setSplit(Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100)));
                }}
              />
            </>
          )}
          {comparing && mode === "onion" && (
            <img
              src={peerSrc}
              alt="半透明叠图"
              draggable={false}
              className="shot-diff-overlay"
              style={{ opacity: opacity / 100 }}
            />
          )}
        </>
      )}
      <div className="shot-pin-tools" data-save-menu={saveMenu || undefined}>
        {saveMenu ? (
          <>
            <button
              className="shot-pin-save-opt primary"
              disabled={saving}
              title="暂存为临时截图并放入随手口袋，方便后续拖给微信/VDI"
              onClick={() => void send("pocket")}
            >
              <Briefcase size={13} />
              <span>随手口袋</span>
            </button>
            <button
              className="shot-pin-save-opt"
              disabled={saving}
              title="另存为本地 PNG 文件"
              onClick={() => void send("save")}
            >
              <Download size={13} />
              <span>存本地</span>
            </button>
            <button
              aria-label="取消保存选择"
              title="返回 (Esc)"
              disabled={saving}
              onClick={() => setSaveMenu(false)}
            >
              <X size={15} />
            </button>
          </>
        ) : (
          <>
            <button
              title={comparing ? "退出叠加对比" : peerCount > 0 ? "与另一张钉图叠加对比" : "再钉一张图即可叠加对比"}
              aria-pressed={comparing}
              onClick={toggleCompare}
            >
              <Columns2 size={15} />
            </button>
            <button aria-label="复制文字" title={"复制本张钉图文字 · " + labelKey(shortcuts.ocr)}
              disabled={reading || saving} onClick={() => void copyText()}>
              <TextSelect size={15} />
            </button>
            <button aria-label="复制钉图" title={"复制钉图 · " + labelKey(shortcuts.copy)}
              disabled={reading || saving} onClick={() => void send("copy")}>
              <Copy size={15} />
            </button>
            <button
              aria-label="保存钉图"
              title={"保存钉图（可选随手口袋或本地） · " + labelKey(shortcuts.save)}
              disabled={reading || saving}
              onClick={() => setSaveMenu(true)}
            >
              <Download size={15} />
            </button>
            <button title="关闭钉图" onClick={dismiss}>
              <X size={16} />
            </button>
          </>
        )}
      </div>
      {comparing && (
        <div className="shot-diff-bar" onPointerDown={(e) => e.stopPropagation()}>
          {(
            [
              ["curtain", "卷帘"],
              ["onion", "叠图"],
              ["diff", "差异"],
            ] as const
          ).map(([id, label]) => (
            <button key={id} aria-pressed={mode === id} onClick={() => setMode(id)}>
              {label}
            </button>
          ))}
          {mode === "onion" && (
            <input
              type="range"
              min={0}
              max={100}
              value={opacity}
              aria-label="叠图透明度"
              onChange={(e) => setOpacity(Number(e.target.value))}
            />
          )}
          {mode === "diff" && diffRatio !== null && (
            <span className="shot-diff-badge">差异 {(diffRatio * 100).toFixed(1)}%</span>
          )}
          {peerCount > 1 && (
            <button title="切换另一张对比钉图" onClick={() => void loadPeer(peerIndex + 1)}>
              <RefreshCw size={13} />
            </button>
          )}
        </div>
      )}
      {(reading || status) && <span role="status">{reading ? "正在本地识字…" : status}</span>}
    </div>
  );
}
