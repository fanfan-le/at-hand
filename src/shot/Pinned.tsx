import { Copy, Download, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { getCurrentWindow, LogicalSize } from "@tauri-apps/api/window";
import { isTauriEnv } from "../api";
import { chord, readKeys } from "./keys";
import { output } from "./source";
import type { Box } from "./drawing";

export type PinData = Box & { blob: Blob };

// The pin owns only the cropped PNG. Closing it releases the object URL and all listeners.
export function Pinned({ pin, close }: { pin: PinData; close: () => void }) {
  const [src, setSrc] = useState("");
  const [status, setStatus] = useState("");
  const [pos, setPos] = useState({ x: pin.x, y: pin.y });
  const [zoom, setZoom] = useState(1);
  const region = useRef<HTMLDivElement>(null);
  const grip = useRef<{ x: number; y: number }>();
  const native = isTauriEnv();
  const width = Math.max(136, Math.round(pin.width * zoom));
  const height = Math.max(58, Math.round(pin.height * zoom));
  useEffect(() => {
    region.current?.focus();
    const url = URL.createObjectURL(pin.blob);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [pin]);
  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => setStatus(""), 1700);
    return () => clearTimeout(timer);
  }, [status]);

  // In the browser several pins can coexist, so keyboard actions stay on the focused pin.
  async function send(action: "copy" | "save") {
    try {
      if (await output(pin.blob, action)) setStatus(action === "copy" ? "已复制" : "已保存");
    } catch (e) {
      setStatus(String(e));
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
        if (e.key === "Escape") close();
        else if (chord(e.nativeEvent) === readKeys().keys.copy) void send("copy");
        else if (chord(e.nativeEvent) === readKeys().keys.save) void send("save");
        else return;
        e.preventDefault();
      }}
      onWheel={(e) => scale(zoom * (e.deltaY > 0 ? 0.9 : 1 / 0.9))}
    >
      <img
        src={src || undefined}
        alt="已钉住的截图"
        draggable={false}
        title="拖动移动 · 滚轮缩放 · 双击复原 · Esc 关闭"
        onDoubleClick={() => scale(1)}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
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
      <div className="shot-pin-tools">
        <button title="复制钉图" onClick={() => send("copy")}>
          <Copy size={15} />
        </button>
        <button title="保存钉图" onClick={() => send("save")}>
          <Download size={15} />
        </button>
        <button title="关闭钉图" onClick={close}>
          <X size={16} />
        </button>
      </div>
      {status && <span role="status">{status}</span>}
    </div>
  );
}
