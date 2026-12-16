import { useEffect, useState } from "react";
import { Search, Send } from "lucide-react";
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
  useEffect(() => {
    if (!isTauriEnv()) return;
    const unlisten = getCurrentWindow().onDragDropEvent(({ payload }) => {
      if (payload.type !== "over") setDrag(payload.type === "enter");
    });
    return () => {
      unlisten.then((off) => off());
    };
  }, []);
  return (
    <button
      className="island"
      data-drag={drag}
      onClick={onOpen}
      title={`打开手边 · ${summon}，拖入文件可投递到 VDI`}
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
      {drag ? (
        <>
          <Send size={14} />
          <b>松开添加</b>
        </>
      ) : (
        <>
          <img src={logo} alt="" draggable={false} />
          <b>手边</b>
          <Search size={14} />
        </>
      )}
    </button>
  );
}
