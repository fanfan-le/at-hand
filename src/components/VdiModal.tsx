import { useState, useEffect } from "react";
import { FileText, FolderOpen, Send, X, CheckCircle2, Plus, AlertCircle } from "lucide-react";
import { open } from "@tauri-apps/plugin-dialog";
import { api, isTauriEnv } from "../api";

interface Props {
  files: string[];
  addFiles: (paths: string[]) => void;
  removeFile: (path: string) => void;
  clearFiles: () => void;
  directory: string;
  /** Previously confirmed destinations. Selecting one only changes this draft. */
  recent: string[];
  saveDirectory: (path: string) => Promise<void>;
  onClose: () => void;
}

type Outcome = { dest: string } | { error: string };
const basename = (path: string) => path.split(/[\\/]/).pop() || path;

export function VdiModal({
  files,
  addFiles,
  removeFile,
  clearFiles,
  directory,
  recent,
  saveDirectory,
  onClose,
}: Props) {
  const [chosen, setFolder] = useState<string>();
  const folder = chosen ?? directory;
  // Keep the active destination reachable when the user changes their mind before confirming.
  const alternatives = [directory, ...recent].filter((dir) => dir && dir !== folder);
  const [busy, setBusy] = useState(false);
  const [current, setCurrent] = useState("");
  const [error, setError] = useState("");
  const [results, setResults] = useState(new Map<string, Outcome>());
  const preview = !isTauriEnv();
  const pending = files.filter((path) => {
    const result = results.get(path);
    return !result || "error" in result;
  });
  const done = files.length - pending.length;
  const failed = pending.filter((path) => results.has(path)).length;
  const complete = files.length > 0 && !pending.length && !busy;

  useEffect(() => {
    if (!busy && failed)
      document.querySelector(".delivery-list [role=alert]")?.scrollIntoView({ block: "nearest" });
  }, [busy, failed]);
  useEffect(() => {
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.isComposing && !busy) onClose();
    };
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, [busy, onClose]);

  async function choose(isDirectory: boolean) {
    setError("");
    try {
      const selected = preview
        ? isDirectory
          ? "/示例/VDI-Inbox"
          : ["/示例/项目说明.pdf", "/示例/需求清单.xlsx", "/示例/界面截图.png"]
        : isDirectory
          ? await open({ directory: true, title: "选择 IT 授权的 VDI 导入目录" })
          : await open({ multiple: true, title: "选择一个或多个文件" });
      if (typeof selected === "string" && isDirectory) setFolder(selected);
      else if (selected) addFiles(Array.isArray(selected) ? selected : [selected]);
    } catch (e) {
      setError(String(e));
    }
  }

  async function deliver() {
    if (busy || !pending.length || !folder) return;
    setBusy(true);
    setError("");
    try {
      if (directory !== folder) await saveDirectory(folder);
      // Snapshot this confirmation. New drops wait for another confirmation.
      for (const path of pending) {
        setCurrent(path);
        let result: Outcome;
        try {
          const dest = preview ? folder + "/" + basename(path) : await api.deliverToVdiDir(path, folder);
          result = { dest };
        } catch (e) {
          result = { error: String(e) };
        }
        setResults((prev) => new Map(prev).set(path, result));
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setCurrent("");
      setBusy(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="VDI 投递"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-800/25 backdrop-blur-sm p-3"
    >
      <div className="vdi-panel w-full max-w-md max-h-full overflow-y-auto p-4 text-xs">
        <div className="flex items-center gap-2">
          <Send size={16} className="text-blue-700" />
          <h2 className="text-sm font-semibold">VDI 投递</h2>
          {!!files.length && <span className="text-slate-600">{files.length} 个文件</span>}
          {!complete && !!files.length && (
            <button
              className="ml-auto flex items-center gap-1 text-blue-800"
              disabled={busy}
              onClick={() => choose(false)}
            >
              <Plus size={14} />
              添加文件
            </button>
          )}
          <button
            className={files.length && !complete ? "p-1" : "ml-auto p-1"}
            autoFocus
            disabled={busy}
            aria-label="关闭投递"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>
        <p className="text-slate-600 mt-1 mb-2">
          {preview
            ? "模拟投递 · 仅演示文件名，不读取或复制文件内容。"
            : "可拖入多个文件。确认后单向复制到 IT 授权目录，保留原件。"}
        </p>
        {!files.length ? (
          <button className="field flex items-center mb-2" onClick={() => choose(false)}>
            <FileText size={17} />
            <strong>选择本地文件</strong>
            <span>可多选</span>
          </button>
        ) : (
          <ul aria-label="投递文件" className="delivery-list mb-2">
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
                    <FileText size={15} className="text-blue-700 shrink-0" />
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
                    <span>复制中…</span>
                  ) : (
                    !sent && (
                      <button
                        disabled={busy}
                        className="p-1"
                        aria-label={"移除 " + basename(path)}
                        onClick={() => {
                          removeFile(path);
                          setResults((prev) => {
                            const next = new Map(prev);
                            next.delete(path);
                            return next;
                          });
                        }}
                      >
                        <X size={14} />
                      </button>
                    )
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {!complete && (
          <button className="field flex items-center" disabled={busy} onClick={() => choose(true)}>
            <FolderOpen size={17} />
            <strong title={folder}>{folder || "设置 VDI 导入目录"}</strong>
            <span>{folder ? "更换目录" : "选择目录"}</span>
          </button>
        )}
        {!complete && alternatives.length > 0 && (
          <details className="vdi-history">
            <summary>最近目录 · {alternatives.length}</summary>
            {alternatives.map((dir) => (
              <button disabled={busy} key={dir} title={dir} onClick={(event) => {
                setFolder(dir);
                setError("");
                event.currentTarget.closest("details")?.removeAttribute("open");
              }}>
                <FolderOpen size={14} /><span>{dir}</span>
              </button>
            ))}
          </details>
        )}
        {error && (
          <p role="alert" className="text-rose-700 mt-2 break-all">
            {error}
          </p>
        )}
        <div className="mt-3 flex items-center gap-2">
          {complete ? (
            <>
              <strong role="status" className="text-blue-800">
                {preview ? "演示完成" : "已复制到导入目录"}
              </strong>
              <button
                className="ml-auto"
                onClick={() => {
                  clearFiles();
                  setResults(new Map());
                  setError("");
                }}
              >
                继续投递
              </button>
              <button autoFocus className="primary-glass px-4 py-2" onClick={onClose}>
                完成
              </button>
            </>
          ) : (
            <>
              <span role="status" className="text-slate-600">
                {busy || done || failed
                  ? `已完成 ${done}/${files.length}${failed ? " · 失败 " + failed : ""}`
                  : folder && folder !== directory
                    ? "确认时记住此目录"
                    : "重名自动改名"}
              </span>
              <button
                disabled={busy || !folder || !pending.length}
                className="primary-glass px-4 py-2 ml-auto"
                onClick={deliver}
              >
                {busy
                  ? "投递中…"
                  : preview
                    ? "模拟投递"
                    : failed && failed === pending.length
                      ? "重试失败项"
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
