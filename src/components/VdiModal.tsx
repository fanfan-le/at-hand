import { useState, useEffect } from "react";
import { FileText, FolderOpen, Send, X, CheckCircle2 } from "lucide-react";
import { open } from "@tauri-apps/plugin-dialog";
import { api, isTauriEnv } from "../api";

interface Props {
  source: string;
  directory: string;
  saveDirectory: (path: string) => Promise<void>;
  onClose: () => void;
}

export function VdiModal({ source, directory, saveDirectory, onClose }: Props) {
  const [file, setFile] = useState(source);
  const [folder, setFolder] = useState(directory);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState("");
  const preview = !isTauriEnv();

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
      const path = preview
        ? isDirectory
          ? "/示例/VDI-Inbox"
          : "/示例/项目说明.pdf"
        : await open({
            directory: isDirectory,
            multiple: false,
            title: isDirectory ? "选择 IT 授权的 VDI 导入目录" : "选择要投递的文件",
          });
      if (typeof path === "string" && path) (isDirectory ? setFolder : setFile)(path);
    } catch (e) {
      setError(String(e));
    }
  }

  async function deliver() {
    if (busy || !file || !folder) return;
    setBusy(true);
    setError("");
    try {
      if (directory !== folder) await saveDirectory(folder);
      const dest = preview
        ? folder + "/" + file.split("/").pop()
        : await api.deliverToVdiDir(file, folder);
      setReceipt(dest);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="VDI 投递"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-800/25 backdrop-blur-sm p-3"
    >
      <div className="vdi-panel w-full max-w-md max-h-full overflow-y-auto p-4 text-xs">
        <div className="flex items-center gap-2">
          <Send size={16} className="text-blue-700" />
          <h2 className="text-sm font-semibold">VDI 投递</h2>
          <button className="ml-auto p-1" disabled={busy} aria-label="关闭投递" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <p className="text-slate-600 mt-1 mb-3">
          {preview
            ? "交互演示 · 使用示例文件，不会实际复制。"
            : "仅将文件单向复制到 IT 授权的导入目录，保留原文件。"}
        </p>
        {receipt ? (
          <div role="status" className="bg-white/80 rounded-xl p-4">
            <strong className="flex items-center gap-2 text-blue-800">
              <CheckCircle2 size={16} />
              {preview ? "演示完成" : "已复制到导入目录"}
            </strong>
            <p className="mt-2 break-all select-text">{receipt}</p>
          </div>
        ) : (
          <>
            <button
              autoFocus
              className="field flex items-center mb-2"
              disabled={busy}
              onClick={() => choose(false)}
            >
              <FileText size={17} />
              <strong title={file}>{file || "选择本地文件"}</strong>
              <span>{file ? "更换文件" : "选择文件"}</span>
            </button>
            <button className="field flex items-center" disabled={busy} onClick={() => choose(true)}>
              <FolderOpen size={17} />
              <strong title={folder}>{folder || "设置 VDI 导入目录"}</strong>
              <span>{folder ? "更换目录" : "选择目录"}</span>
            </button>
            {error && (
              <p role="alert" className="text-rose-700 mt-2 break-all">
                {error}
              </p>
            )}
          </>
        )}
        <div className="mt-4 flex items-center gap-2">
          {receipt ? (
            <>
              <button
                onClick={() => {
                  setFile("");
                  setReceipt("");
                }}
              >
                继续投递
              </button>
              <button autoFocus className="primary-glass px-4 py-2 ml-auto" onClick={onClose}>
                完成
              </button>
            </>
          ) : (
            <>
              <span className="text-slate-600">
                {folder && directory !== folder ? "确认时记住此目录" : "重名自动改名"}
              </span>
              <button
                disabled={busy || !file || !folder}
                className="primary-glass px-4 py-2 ml-auto disabled:opacity-45"
                onClick={deliver}
              >
                {busy ? "投递中…" : preview ? "模拟投递" : "确认投递"}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
