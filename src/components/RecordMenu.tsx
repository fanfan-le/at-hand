import { useState } from "react";
import { RefreshCw, Trash2, FolderPlus } from "lucide-react";
import { api } from "../api";
import { siteOrigin } from "../siteIcons";
import type { UnifiedResult } from "../types";
import { describe } from "./ResultList";

export type Target = { entry: UnifiedResult; x: number; y: number };
interface Props {
  /** Frozen row and pointer location, independent of later result order. */
  target: Target;
  /** Close without changing any record. */
  cancel: () => void;
  /** Refresh applies only to saved sites, file actions never touch the original file. */
  finish: (action: "hide" | "basket" | "delete" | "icon") => void;
}

// A second explicit click is required for persistent deletion. Files never enter database deletion.
export function RecordMenu({ target: { entry, x, y }, cancel, finish }: Props) {
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { title, pinned } = describe(entry, false);
  const rect = document.querySelector(".frame")!.getBoundingClientRect();
  const file = entry.type === "file";
  const website = entry.type === "quick" && entry.item.kind === "url" && !!siteOrigin(entry.item.value);
  const label = file ? "从最近移除" : entry.type === "clipboard" ? "删除剪贴板记录" : "删除常用内容";
  async function remove() {
    if (busy) return;
    if (entry.type === "file") return finish("hide");
    if (!ask) return setAsk(true);
    setBusy(true);
    try {
      await api.deleteRecords(entry.type, [entry.item.id]);
      finish("delete");
    } catch (e) {
      setBusy(false);
      setError(String(e));
    }
  }
  return (
    <div
      className="fixed inset-0 z-50"
      onMouseDown={(e) => {
        if (!busy && e.target === e.currentTarget) cancel();
      }}
      onKeyDown={(e) => {
        if (busy) e.preventDefault();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        if (!busy) cancel();
      }}
    >
      <div
        className="row-popup"
        role="dialog"
        aria-label="记录操作"
        style={{
          left: Math.max(6, Math.min(x - rect.left, rect.width - 242)),
          top: Math.max(6, Math.min(y - rect.top, rect.height - 194)),
        }}
      >
        <strong className="block truncate">{title}</strong>
        {file && (
          <button autoFocus onClick={() => finish("basket")}>
            <FolderPlus size={16} />
            加入随手口袋
          </button>
        )}
        {website && !ask && (
          <button autoFocus onClick={() => finish("icon")}>
            <RefreshCw size={16} />
            刷新网站图标
          </button>
        )}
        {ask && <p>{pinned ? "这条记录已置顶，" : ""}删除后无法恢复。</p>}
        {error && <p role="alert">{error}</p>}
        <button
          className="danger"
          disabled={busy}
          autoFocus={!file && !website}
          onClick={(e) => {
            if (e.detail <= 1) void remove();
          }}
        >
          <Trash2 size={16} />
          {ask ? "确认删除" : label}
        </button>
        {file && <p>保留原文件，仍可在「文件」中搜索</p>}
        {ask && (
          <button onClick={cancel} disabled={busy}>
            取消
          </button>
        )}
      </div>
    </div>
  );
}
