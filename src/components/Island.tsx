import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Send } from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import logo from "../../assets/icon.svg";
import { summon } from "../launcher";
import { isTauriEnv } from "../api";

export function Island({
  onOpen,
  onFiles,
}: {
  onOpen: () => void;
  onFiles?: (paths: string[]) => void;
}) {
  const [drag, setDrag] = useState(false);
  const grip = useRef<{ id: number; y: number; start: number } | null>(null);
  const moved = useRef(false);
  const moveFrame = useRef(0);

  // Coalesce high-frequency pointer events, but commit the final position immediately.
  function moveWindow(grabY: number, finished: boolean) {
    cancelAnimationFrame(moveFrame.current);
    const update = () => {
      void invoke("move_island", { grabY, finished }).catch(console.error);
    };
    if (finished) update();
    else moveFrame.current = requestAnimationFrame(update);
  }

  // Keep a small click tolerance so a shaky click still opens the panel.
  function move(e: React.PointerEvent<HTMLButtonElement>, finished: boolean) {
    const point = grip.current;
    if (!point || point.id !== e.pointerId) return;
    if (finished) grip.current = null;
    if (Math.abs(e.screenY - point.start) >= 4) moved.current = true;
    if (!moved.current) return;
    if (isTauriEnv()) {
      moveWindow(point.y, finished);
    } else {
      const y = e.clientY - point.y + e.currentTarget.offsetHeight / 2;
      document.body.style.setProperty("--dock-y", (y / window.innerHeight) * 100 + "%");
    }
  }

  useEffect(() => {
    if (!isTauriEnv()) return;
    const unlisten = getCurrentWindow().onDragDropEvent(({ payload }) => {
      if (payload.type !== "over") setDrag(payload.type === "enter");
    });
    return () => {
      cancelAnimationFrame(moveFrame.current);
      unlisten.then((off) => off());
    };
  }, []);
  return (
    <button
      className="island"
      data-drag={drag}
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return;
        moved.current = false;
        const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
        grip.current = { id: e.pointerId, y, start: e.screenY };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => move(e, false)}
      onPointerUp={(e) => move(e, true)}
      onLostPointerCapture={(e) => {
        if (grip.current?.id !== e.pointerId) return;
        cancelAnimationFrame(moveFrame.current);
        grip.current = null;
      }}
      onClick={(e) => {
        if (!e.detail || !moved.current) onOpen();
      }}
      title={`打开手边 · ${summon}，上下拖动调位置，拖入文件可投递到 VDI`}
      aria-label="打开手边"
      onDragOver={(e) => {
        e.preventDefault();
        if (e.dataTransfer.types.includes("Files")) setDrag(true);
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        if (onFiles && e.dataTransfer.files.length)
          onFiles(Array.from(e.dataTransfer.files, (file) => file.name));
      }}
    >
      <span className="island-face">
        {drag ? <Send size={22} /> : <img src={logo} alt="" draggable={false} />}
      </span>
    </button>
  );
}
