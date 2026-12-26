import { useRef, useState } from "react";
import { Bookmark, CheckSquare, MinusSquare, Square, Trash2, X } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { diffLines } from "diff";
import { combineRecords, orderedRecords, separators, type Separator } from "../recordTools";
import { api } from "../api";
import type { UnifiedResult } from "../types";
import { describe } from "./ResultList";

export interface Batch {
  /** One collection per operation. Files are not a valid scope. */
  scope: "quick" | "clipboard";
  /** Frozen search results from the moment multi-select opened. */
  entries: Exclude<UnifiedResult, { type: "file" }>[];
}

interface Props {
  /** The visible, filtered set of records to choose from. */
  batch: Batch;
  /** Collapse after native F8 registration succeeds. */
  queued: () => void;
  /** Leave without applying any changes. */
  onClose: () => void;
  /** Refresh the launcher only after the transaction commits. */
  onDeleted: (count: number) => void;
}

// Review the selected rows in place. Never interpret a click on a record as copy or open.
export function BatchDelete({ batch, onClose, onDeleted, queued }: Props) {
  const { scope, entries } = batch;
  const name = scope === "quick" ? "常用内容" : "剪贴板记录";
  const [checked, setChecked] = useState(new Set<string>());
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const back = useRef<HTMLButtonElement>(null);
  const all = checked.size === entries.length;
  const selected = orderedRecords(entries, checked);
  const [mode, setMode] = useState<"merge" | "compare" | "paste">();
  const [separator, setSeparator] = useState<Separator>("line");
  const [unique, setUnique] = useState(false);
  const values = selected.map((entry) => combineRecords([entry], "line", false));
  const merged = combineRecords(selected, separator, unique);
  const diff =
    mode === "compare"
      ? diffLines(values[0], values[1], { maxEditLength: 2000, timeout: 100 })
      : undefined;

  // Only start a global session after showing order, shortcut and cancellation instructions.
  async function apply() {
    if (busy || !mode) return;
    setBusy(true);
    try {
      if (mode === "paste") {
        await invoke("paste_queue", { values, skip: false });
        queued();
      } else {
        await api.copyText(merged);
        onClose();
      }
    } catch (e) {
      setBusy(false);
      setError(String(e));
    }
  }
  const pins = selected.filter(({ item }) => item.pinned).length;
  const Toggle = all ? CheckSquare : checked.size ? MinusSquare : Square;

  // Changing the selection invalidates the previous review.
  function toggle(id: string) {
    const next = new Set(checked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setChecked(next);
    setError("");
  }

  function selectAll() {
    setChecked(all ? new Set() : new Set(entries.map(({ item }) => item.id)));
    setError("");
  }

  // Keep the checked IDs for retry or correction when the database rejects the write.
  async function remove() {
    if (!review || busy || !selected.length) return;
    setBusy(true);
    try {
      const count = await api.deleteRecords(
        scope,
        selected.map(({ item }) => item.id),
      );
      onDeleted(count);
    } catch (e) {
      setError("删除失败 · " + String(e));
      setBusy(false);
    }
  }

  function cancel() {
    if (busy) return;
    setError("");
    if (mode) setMode(undefined);
    else if (review) setReview(false);
    else onClose();
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={"多选" + name}
      className="fixed inset-0 z-50 flex justify-center p-2 bg-slate-950/30 backdrop-blur-sm"
      onKeyDown={(e) => {
        if (e.defaultPrevented || e.nativeEvent.isComposing) return;
        if (e.key === "Escape") {
          e.preventDefault();
          cancel();
        } else if (!mode && !review && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
          e.preventDefault();
          if (!e.repeat && !all) selectAll();
        }
      }}
    >
      <div className="batch-sheet">
        <header>
          <strong>{review ? "确认删除" : name}</strong>
          <span aria-live="polite">
            已选 {checked.size} / {entries.length}
          </span>
          <button
            ref={back}
            autoFocus
            onClick={cancel}
            disabled={busy}
            title={review ? "返回选择" : "退出多选 (Esc)"}
            aria-label={review ? "返回选择" : "退出多选"}
          >
            <X size={17} />
          </button>
        </header>
        {review && (
          <p className="batch-warning">
            将删除 {selected.length} 条{name}
            {pins ? "（含 " + pins + " 条置顶）" : ""}，无法撤销。
          </p>
        )}
        {mode && (
          <section className="desk-preview">
            {mode === "merge" && (
              <div className="desk-actions">
                <select
                  aria-label="分隔符"
                  value={separator}
                  onChange={(e) => setSeparator(e.target.value as Separator)}
                >
                  {Object.entries(separators).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
                <label>
                  <input
                    type="checkbox"
                    checked={unique}
                    onChange={(e) => setUnique(e.target.checked)}
                  />{" "}
                  去重
                </label>
              </div>
            )}
            {mode === "paste" && (
              <p>
                开始后在目标输入框按
                F8，每次粘贴下一条。右键伙伴进入工具箱可跳过或结束。请先核对目标窗口。
              </p>
            )}
            {mode === "compare" ? (
              <pre>
                {diff
                  ? diff.map((d, i) => (
                      <span key={i} className={d.added ? "insert" : d.removed ? "remove" : ""}>
                        {d.added ? "+ " : d.removed ? "− " : "  "}
                        {d.value}
                      </span>
                    ))
                  : "差异过多，请缩短内容"}
              </pre>
            ) : mode === "merge" ? (
              <pre>{merged}</pre>
            ) : (
              values.map((v, i) => (
                <pre key={i}>
                  {i + 1}. {v}
                </pre>
              ))
            )}
          </section>
        )}
        {!mode && (
          <section key={String(review)} aria-label={review ? "待删除记录" : "当前结果"}>
            {(review ? selected : entries).map((entry) => {
              const { title, sub, pinned } = describe(entry, false);
              const chosen = checked.has(entry.item.id);
              const Mark = chosen ? CheckSquare : Square;
              return (
                <button
                  key={entry.item.id}
                  type="button"
                  aria-pressed={chosen}
                  disabled={review}
                  title={title}
                  onClick={() => toggle(entry.item.id)}
                >
                  {chosen ? <b>{selected.indexOf(entry) + 1}</b> : <Mark size={17} aria-hidden="true" />}
                  <span className="min-w-0 flex-1 text-left">
                    <strong className="block truncate">{title}</strong>
                    <span className="block truncate">{sub}</span>
                  </span>
                  {pinned && <Bookmark size={14} fill="currentColor" aria-label="已置顶" />}
                </button>
              );
            })}
          </section>
        )}
        {!mode && !review && (
          <div className="desk-actions px-3 pt-1">
            <button disabled={!checked.size} onClick={() => setMode("merge")}>
              合并复制
            </button>
            <button disabled={checked.size !== 2} onClick={() => setMode("compare")}>
              对比两条
            </button>
            <button disabled={!checked.size} onClick={() => setMode("paste")}>
              顺序粘贴
            </button>
          </div>
        )}
        {error && (
          <p role="alert" className="batch-warning">
            {error}
          </p>
        )}
        <footer>
          {mode ? (
            <>
              <button disabled={busy} onClick={cancel}>
                返回选择
              </button>
              {mode !== "compare" && (
                <button disabled={busy} onClick={apply}>
                  {mode === "paste" ? "开始 · F8" : "复制结果"}
                </button>
              )}
            </>
          ) : review ? (
            <>
              <button onClick={cancel} disabled={busy}>
                返回选择
              </button>
              <button
                className="batch-danger"
                onClick={(e) => {
                  if (e.detail <= 1) void remove();
                }}
                disabled={busy}
              >
                <Trash2 size={15} /> {busy ? "删除中…" : "确认删除 " + selected.length + " 条"}
              </button>
            </>
          ) : (
            <>
              <button onClick={selectAll}>
                <Toggle size={16} />
                {all ? "取消全选" : "全选当前结果"}
              </button>
              <button onClick={onClose}>取消</button>
              <button
                className="batch-danger"
                disabled={!checked.size}
                onClick={() => {
                  setReview(true);
                  back.current?.focus();
                }}
              >
                <Trash2 size={15} /> 删除{checked.size ? " " + checked.size + " 条" : ""}
              </button>
            </>
          )}
        </footer>
      </div>
    </div>
  );
}
