import { useState, useEffect, useRef } from "react";
import {
  FolderOpen,
  X,
  CheckCircle2,
  History,
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  ListX,
  RefreshCw,
  Undo2,
} from "lucide-react";
import { open } from "@tauri-apps/plugin-dialog";
import { api, isTauriEnv, withPicker } from "../api";

import { pendingPaths, withoutPaths, type Outcome } from "../vdiQueue";
import { overPocket, previewDrop } from "../pocket";
import { CompanionFace } from "../../assets/CompanionFace";
import type { Shape } from "../../assets/Greeter";
import { VdiBrowser, Inbox, basename, EntryIcon } from "./VdiBrowser";

interface Props {
  shape: Shape;
  /** Hide inactive content without discarding directory or delivery state. */
  visible: boolean;
  /** Ignore keyboard shortcuts behind Settings or in a collapsed window. */
  interactive: boolean;
  /** The OS is dragging external files over the desktop window. */
  incoming: boolean;
  /** Current filename filter from the launcher search field. */
  filter: string;
  /** Reset the filter on folder navigation. */
  clearFilter: () => void;
  /** Signal a pending batch in the tab strip. */
  pendingChanged: (count: number) => void;
  /** A background delivery must finish before the desktop app can quit. */
  onBusyChange: (busy: boolean) => void;
  /** Unique source paths in the transfer queue. */
  files: string[];
  /** Stage new source paths. */
  addFiles: (paths: string[]) => void;
  /** Drops on the pet or pocket stay local without changing the delivery queue. */
  stash: (paths: string[], folders: string[]) => void;
  /** Apply edits to the latest in-memory queue so simultaneous drops survive. */
  editQueue: (edit: (current: string[]) => string[]) => void;
  /** Last confirmed inbox. */
  directory: string;
  /** Previously confirmed destinations. Selecting one only changes this draft. */
  recent: string[];
  /** Persist the destination before the first copy. */
  saveDirectory: (path: string) => Promise<void>;
  /** Restore the previous search scope. */
  onBack: () => void;
}

const modes = { copy: "原文件", pack: "打包 ZIP", extract: "解压 ZIP" } as const;
type Mode = keyof typeof modes;
interface ClearedBatch {
  /** Preserve the original ordering of successful and unsent rows for undo. */
  files: string[];
  /** Keep any prior failure explanations until the undo window closes. */
  results: Map<string, Outcome>;
  /** Only pending paths were removed. */
  count: number;
}
export function VdiPanel({
  shape,
  files,
  visible,
  interactive,
  incoming,
  filter,
  clearFilter,
  pendingChanged,
  onBusyChange,
  addFiles,
  stash,
  editQueue,
  directory,
  recent,
  saveDirectory,
  onBack,
}: Props) {
  const [chosen, setFolder] = useState<string>();
  const target = useRef<HTMLElement>(null);
  const [over, highlight] = useState(false);
  const [history, showHistory] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const reviewing = history;
  const folder = chosen ?? directory;
  // Keep the active destination reachable when the user changes their mind before confirming.
  const alternatives = [directory, ...recent].filter((dir) => dir && dir !== folder);
  const [mode, setMode] = useState<Mode>("copy");
  const [busy, setBusy] = useState(false);
  const [current, setCurrent] = useState("");
  const [error, setError] = useState("");
  const [results, setResults] = useState(new Map<string, Outcome>());
  const preview = !isTauriEnv();
  const pending = pendingPaths(files, results);
  const [cleared, setCleared] = useState<ClearedBatch>();
  const invalid = mode === "extract" && pending.some((path) => !/\.zip$/i.test(path));
  const done = files.length - pending.length;
  const failed = pending.filter((path) => results.has(path)).length;
  const complete = files.length > 0 && !pending.length && !busy;

  // A fresh batch replaces the undo offer. Never resurrect earlier items on a later clear.
  useEffect(() => {
    if (!cleared) return;
    if (pending.length || !visible) {
      setCleared(undefined);
      return;
    }
    const timer = window.setTimeout(() => setCleared(undefined), 5000);
    return () => window.clearTimeout(timer);
  }, [cleared, pending.length, visible]);

  // Remove only the pending snapshot and its stale retry errors. No filesystem calls.
  function removePending(paths: string[], offerUndo = false) {
    if (busy || reviewing || !paths.length) return;
    if (offerUndo) setCleared({ files, results, count: paths.length });
    editQueue(current => withoutPaths(current, paths));
    setResults(prev => {
      const next = new Map(prev);
      for (const path of paths) next.delete(path);
      return next;
    });
    setError("");
  }

  // Merging preserves a drop received between the user's click and the parent state update.
  function undoClear() {
    if (!cleared || busy || reviewing || pending.length) return;
    editQueue(current => Array.from(new Set([...cleared.files, ...current])));
    setResults(cleared.results);
    setCleared(undefined);
  }

  // Finishing a completed batch must also discard any outstanding undo snapshot.
  function finishBatch() {
    setCleared(undefined);
    setMode("copy");
    editQueue(current => withoutPaths(current, files));
    setResults(new Map());
    setError("");
  }

  // A destination explicitly saved in Settings supersedes an earlier draft on this tab.
  useEffect(() => {
    setFolder(undefined);
    showHistory(false);
  }, [directory]);

  // Refresh the existing files view whenever the VDI tab becomes visible again.
  useEffect(() => {
    if (visible && folder) setRefreshTick((t) => t + 1);
  }, [visible, folder]);

  useEffect(() => pendingChanged(pending.length), [pending.length, pendingChanged]);

  // Native file drops and internal drags always dismiss the recent-directory popover.
  useEffect(() => {
    showHistory(false);
  }, [files]);
  useEffect(() => {
    if (interactive && !busy && failed)
      document.querySelector(".delivery-list [role=alert]")?.scrollIntoView({ block: "nearest" });
  }, [interactive, busy, failed]);
  useEffect(() => {
    if (!interactive) return;
    const dismiss = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing || event.defaultPrevented) return;
      if (history) showHistory(false);
      else if (filter) clearFilter();
      else onBack();
    };
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, [interactive, filter, clearFilter, onBack, history]);

  function changeFolder(path: string) {
    setFolder(path);
    showHistory(false);
    setError("");
  }

  // Selecting a destination only edits the draft until the user confirms delivery.
  async function choose(isDirectory: boolean) {
    setError("");
    try {
      if (isDirectory) {
        const selected = await api.pickVdiFolder(true);
        if (selected) changeFolder(selected);
      } else {
        const selected = preview
          ? ["/示例/项目说明.pdf", "/示例/需求清单.xlsx", "/示例/界面截图.png"]
          : await withPicker(()=>open({ multiple: true, title: "选择一个或多个文件" }));
        if (selected) addFiles(selected);
      }
    } catch (e) {
      setError(String(e));
    }
  }

  // Only pending items in this confirmation are copied. Successful items stay out of retries.
  async function deliver() {
    if (busy || reviewing || invalid || !pending.length || !folder) return;
    setBusy(true);
    onBusyChange(true);
    setError("");
    try {
      if (directory !== folder) await saveDirectory(folder);
      // ZIP packaging has one outcome for the whole snapshot. New drops wait for confirmation.
      const batches = mode === "pack" ? [pending] : pending.map((path) => [path]);
      for (const batch of batches) {
        const path = batch[0];
        setCurrent(path);
        let result: Outcome;
        try {
          if (mode === "copy") {
            const dest = preview ? folder + "/" + basename(path) : await api.deliverToVdiDir(path, folder);
            result = { dest };
          } else {
            result = { dest: await api.deliverVdiArchive(batch, folder, mode === "extract") };
          }
        } catch (e) {
          result = { error: String(e) };
        }
        // History is optional and cannot change the result of delivery.
        if(!preview) try {
          const old=JSON.parse(localStorage.getItem("delivery-recent") || "[]");
          const recent={paths:batch,folder,mode,ok:"dest" in result,time:Date.now()};
          localStorage.setItem("delivery-recent",JSON.stringify([recent,...old].slice(0,20)));
        } catch { /* Storage may be full. */ }
        setResults((prev) => {
          const next = new Map(prev);
          for (const item of batch) next.set(item, result);
          return next;
        });
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setCurrent("");
      setBusy(false);
      onBusyChange(false);
      setRefreshTick((t) => t + 1);
    }
  }

  return (
    <div
      hidden={!visible}
      role="region"
      aria-label="VDI 投递"
      className="vdi-workspace"
      onDragOver={(e) => {
        if (preview && e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          highlight(true);
        }
      }}
      onDragLeave={e => {
        if (preview && (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget))) highlight(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        highlight(false);
        if (!preview) return;
        const { paths, folders } = previewDrop(e.dataTransfer);
        if (folders.length && overPocket(e.clientX, e.clientY, true)) stash(paths, folders);
        else {
          addFiles(paths.filter((path) => !folders.includes(path)));
          if (folders.length) setError("VDI 仅接收文件，文件夹请拖到灵宠或随手口袋");
        }
      }}
    >
      <div className="vdi-panel">
        <div className="vdi-panes">
          <VdiBrowser
            files={files}
            filter={filter}
            clearFilter={clearFilter}
            target={target}
            highlight={highlight}
            add={addFiles}
            stash={stash}
            report={setError}
            pickFiles={() => void choose(false)}
          />
          <section ref={target} aria-label="VDI 导入目录" className="vdi-target" data-over={over || incoming}>
            {incoming && <div className="vdi-drop-hint" role="status">文件松开加入清单，文件夹可拖到灵宠暂存</div>}
            <div className="vdi-heading">
              <strong><span>VDI <span className="vdi-heading-detail">导入</span>目录</span></strong>
              {!!alternatives.length && (
                <button
                  title="最近目录"
                  aria-label="最近目录"
                  aria-expanded={history}
                  disabled={busy}
                  onClick={() => showHistory(!history)}
                >
                  <History size={15} />
                </button>
              )}
              {folder && (
                <button
                  disabled={busy}
                  title="刷新导入目录中的已有文件"
                  aria-label="刷新导入目录"
                  onClick={() => {
                    showHistory(false);
                    setRefreshTick((t) => t + 1);
                  }}
                >
                  <RefreshCw size={14} />
                </button>
              )}
              {!reviewing && pending.length > 0 && (
                <button className="vdi-clear-pending" disabled={busy}
                  title={busy ? "投递中，请稍候" : "移出 " + pending.length + " 个待投递项，保留原文件和已投递项"}
                  aria-label={"清空待投递（" + pending.length + " 个）"}
                  onClick={() => removePending(pending, true)}>
                  <ListX size={15} aria-hidden="true" />
                  <span>清空<span className="vdi-clear-suffix">待投递</span></span>
                </button>
              )}
              {!reviewing && !pending.length && cleared && (
                <button className="vdi-undo-clear" title={"恢复 " + cleared.count + " 个待投递项"}
                  aria-label={"撤销清空，恢复 " + cleared.count + " 个待投递项"}
                  onClick={event => { if (event.detail < 2) undoClear(); }}>
                  <Undo2 size={14} aria-hidden="true" />撤销
                </button>
              )}
            </div>
            <div className="vdi-location">
              <button
                className="vdi-location-pick"
                disabled={busy}
                title={folder || "选择 IT 授权的 VDI 导入目录"}
                onClick={() => choose(true)}
              >
                <FolderOpen size={16} />
                <span className="truncate" dir="rtl">
                  <bdi>{folder || "选择导入目录"}</bdi>
                </span>
                {folder && <small>更换</small>}
              </button>
              {folder && !preview && (
                <button
                  type="button"
                  className="vdi-location-open"
                  disabled={busy}
                  title="在系统文件夹中打开此导入目录"
                  aria-label="打开导入目录"
                  onClick={() => void api.revealInFolder(folder, true).catch((e) => setError(String(e)))}
                >
                  <ArrowUpRight size={15} />
                </button>
              )}
            </div>
            {history && (
              <div className="vdi-recent vdi-scroll">
                <strong>最近目录</strong>
                {alternatives.map((dir) => (
                  <button key={dir} onClick={() => changeFolder(dir)} title={dir}>
                    <FolderOpen size={15} />
                    <span>{dir}</span>
                  </button>
                ))}
              </div>
            )}
            {!files.length && folder ? (
              <Inbox
                key={folder}
                folder={folder}
                filter={filter}
                refreshKey={refreshTick}
                onPickFiles={() => void choose(false)}
                onReport={setError}
                onRefresh={() => setRefreshTick((n) => n + 1)}
              />
            ) : !files.length ? (
              <button className="vdi-empty" onClick={() => choose(false)}>
                <CompanionFace shape={shape} drag={incoming || over} />
                <strong>拖到这里，加入清单</strong>
                <span>拖文件夹到灵宠可暂存</span>
              </button>
            ) : (
              <div className="vdi-scroll">
                <ul aria-label="投递文件" className="delivery-list">
                  {files.map((path) => {
                    const outcome = results.get(path);
                    const sent = outcome && "dest" in outcome;
                    const problem = outcome && "error" in outcome;
                    return (
                      <li key={path} className="flex gap-2 items-center">
                        {sent ? (
                          <CheckCircle2 size={15} className="text-green-700 shrink-0" />
                        ) : problem ? (
                          <AlertCircle size={15} className="text-rose-700 shrink-0" />
                        ) : (
                          <EntryIcon path={path} folder={false} />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium" title={path}>
                            {basename(path)}
                          </div>
                          {(sent || path !== basename(path)) && (
                            <div
                              className="truncate text-[11px] text-slate-600 select-text"
                              title={sent ? outcome.dest : path}
                            >
                              {sent ? outcome.dest : path}
                            </div>
                          )}
                          {problem && (
                            <div className="text-rose-700 break-all" role="alert">
                              {outcome.error}
                            </div>
                          )}
                        </div>
                        {current === path ? (
                          <span>{mode === "copy" ? "复制" : modes[mode]}中…</span>
                        ) : (
                          !sent && (
                            <button
                              disabled={busy}
                              className="p-1"
                              title="移出待投递清单"
                              aria-label={"移除 " + basename(path)}
                              onClick={() => removePending([path])}
                            >
                              <X size={14} />
                            </button>
                          )
                        )}
                      </li>
                    );
                  })}
                </ul>
                {folder && (
                  <Inbox
                    key={folder}
                    folder={folder}
                    filter={filter}
                    refreshKey={refreshTick}
                    embedded
                    onReport={setError}
                    onRefresh={() => setRefreshTick((n) => n + 1)}
                  />
                )}
              </div>
            )}
            {over && (
              <div className="vdi-release">
                <ArrowRight size={20} />
                松开加入清单
              </div>
            )}
          </section>
        </div>
        {invalid && !reviewing && (
          <p role="alert" className="vdi-error text-rose-700">
            解压只接受 ZIP，请移除其他待投递文件或更换方式。
          </p>
        )}
        {error && (
          <p role="alert" className="vdi-error text-rose-700">
            {error}
          </p>
        )}
        <div className="vdi-footer">
          {reviewing ? (
            <>
              <span role="status">选择最近的导入目录</span>
              <button
                className="ml-auto"
                onClick={() => showHistory(false)}
              >
                返回
              </button>
            </>
          ) : complete ? (
            <>
              <strong role="status" className="text-accent">
                {preview ? "演示完成" : "已写入导入目录"}
              </strong>
              <button
                className="ml-auto"
                onClick={finishBatch}
              >
                继续投递
              </button>
              <button
                className="primary-glass px-4 py-2"
                onClick={() => {
                  finishBatch();
                  onBack();
                }}
              >
                完成
              </button>
            </>
          ) : (
            <>
              <div role="group" aria-label="投递方式" className="vdi-modes">
                {(Object.keys(modes) as Mode[]).map((id) => (
                  <button
                    key={id}
                    disabled={busy}
                    aria-pressed={mode === id}
                    onClick={() => setMode(id)}
                  >
                    {modes[id]}
                  </button>
                ))}
              </div>
              <span role="status" className="vdi-progress text-slate-600">
                {busy || done || failed
                  ? `已完成 ${done}/${files.length}${failed ? " · 失败 " + failed : ""}`
                  : folder && folder !== directory
                    ? "确认时记住此目录"
                    : pending.length
                      ? "待投递 " + pending.length + " 个 · 重名自动改名"
                      : "可多选 · 拖到右侧"}
              </span>
              <button
                disabled={busy || invalid || !folder || !pending.length}
                className="primary-glass px-4 py-2 ml-auto"
                onClick={deliver}
              >
                {busy
                  ? "投递中…"
                  : preview
                    ? pending.length
                      ? "模拟投递 " + pending.length + " 个"
                      : "模拟投递"
                    : failed && failed === pending.length
                      ? "重试失败项"
                      : mode !== "copy"
                        ? modes[mode] + " 并投递"
                        : pending.length > 1
                          ? `确认投递 ${pending.length} 个`
                          : "确认投递"}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
