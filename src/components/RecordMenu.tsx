import { useState } from "react";
import {
  ArrowUpRight,
  Bookmark,
  Copy,
  FolderOpen,
  FolderPlus,
  Pencil,
  Pin,
  PinOff,
  Send,
  Trash2,
} from "lucide-react";
import { api, isTauriEnv } from "../api";
import { primaryLabel } from "../launcher";
import type { UnifiedResult } from "../types";
import { describe } from "./ResultList";

export type Target = { entry: UnifiedResult; x: number; y: number };
export type RecordAction =
  | "open"
  | "reveal"
  | "copy"
  | "copyUrl"
  | "basket"
  | "vdi"
  | "edit"
  | "pin"
  | "saveQuick"
  | "hide"
  | "delete";

interface Props {
  /** Frozen row and pointer location, independent of later result order. */
  target: Target;
  /** Close without changing any record. */
  cancel: () => void;
  /** Dispatch selected row action back to launcher. */
  finish: (action: RecordAction) => void;
}

// A second explicit click is required for persistent deletion. Files never enter database deletion.
export function RecordMenu({ target: { entry, x, y }, cancel, finish }: Props) {
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { title, pinned } = describe(entry, false);
  const rect = document.querySelector(".frame")!.getBoundingClientRect();
  const desktop = isTauriEnv();
  const isFile = entry.type === "file";
  const isDir = isFile && entry.item.ext === "dir";
  const isUrl = entry.type === "quick" && entry.item.kind === "url";
  const deleteLabel = isFile
    ? "从最近移除"
    : entry.type === "clipboard"
      ? "删除剪贴板记录"
      : "删除常用内容";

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
          top: Math.max(6, Math.min(y - rect.top, Math.max(6, rect.height - 260))),
        }}
      >
        <strong className="block truncate">{title}</strong>
        {!ask && (
          <>
            <button autoFocus disabled={busy} onClick={() => finish("open")}>
              {isFile || isUrl ? <ArrowUpRight size={15} /> : <Copy size={15} />}
              {primaryLabel(entry)}
            </button>
            {isFile && desktop && (
              <button disabled={busy} onClick={() => finish("reveal")}>
                <FolderOpen size={15} />
                定位所在文件夹
              </button>
            )}
            {isFile && (
              <button disabled={busy} onClick={() => finish("copy")}>
                <Copy size={15} />
                复制完整路径
              </button>
            )}
            {isFile && (
              <button disabled={busy} onClick={() => finish("basket")}>
                <FolderPlus size={15} />
                加入随手口袋
              </button>
            )}
            {isFile && !isDir && (
              <button disabled={busy} onClick={() => finish("vdi")}>
                <Send size={15} />
                加入 VDI 投递
              </button>
            )}
            {isUrl && (
              <button disabled={busy} onClick={() => finish("copyUrl")}>
                <Copy size={15} />
                仅复制链接
              </button>
            )}
            {entry.type === "quick" && (
              <>
                <button disabled={busy} onClick={() => finish("edit")}>
                  <Pencil size={15} />
                  编辑内容
                </button>
                <button disabled={busy} onClick={() => finish("pin")}>
                  {pinned ? <PinOff size={15} /> : <Pin size={15} />}
                  {pinned ? "取消置顶" : "置顶显示"}
                </button>
              </>
            )}
            {entry.type === "clipboard" && (
              <>
                <button disabled={busy} onClick={() => finish("pin")}>
                  {pinned ? <PinOff size={15} /> : <Pin size={15} />}
                  {pinned ? "取消置顶" : "置顶该条"}
                </button>
                <button disabled={busy} onClick={() => finish("saveQuick")}>
                  <Bookmark size={15} />
                  存为常用内容
                </button>
              </>
            )}
            <hr className="row-popup-sep" />
          </>
        )}
        {ask && <p>{pinned ? "这条记录已置顶，" : ""}删除后无法恢复。</p>}
        {error && <p role="alert">{error}</p>}
        <button
          className="danger"
          disabled={busy}
          autoFocus={ask}
          onClick={(e) => {
            if (e.detail <= 1) void remove();
          }}
        >
          <Trash2 size={15} />
          {ask ? "确认删除" : deleteLabel}
        </button>
        {isFile && <p>保留原文件，仍可在「文件」中搜索</p>}
        {ask && (
          <button onClick={() => setAsk(false)} disabled={busy}>
            取消
          </button>
        )}
      </div>
    </div>
  );
}
