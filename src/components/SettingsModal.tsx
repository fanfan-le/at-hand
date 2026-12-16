import React, { useState } from "react";
import {
  X,
  FolderPlus,
  Trash2,
  RefreshCw,
  Download,
  Upload,
  CloudDownload,
  ShieldCheck,
} from "lucide-react";
import { open } from "@tauri-apps/plugin-dialog";
import { api, isTauriEnv } from "../api";
import type { AppSettings, IndexStats, UpdateState } from "../types";

interface Props {
  settings: AppSettings;
  stats: IndexStats | null;
  updateState: UpdateState;
  onClose: () => void;
  onSaveSettings: (s: AppSettings) => Promise<void>;
  onCheckUpdate: () => Promise<void>;
  onInstallUpdate: () => Promise<void>;
  onNotify: (msg: string) => void;
  onImported: () => void;
}

export const SettingsModal: React.FC<Props> = ({
  settings,
  stats,
  updateState,
  onClose,
  onSaveSettings,
  onCheckUpdate,
  onInstallUpdate,
  onNotify,
  onImported,
}) => {
  const [draft, setDraft] = useState<AppSettings>({ ...settings });
  const [importText, setImportText] = useState("");
  const [showImportBox, setShowImportBox] = useState(false);

  const pickDirectory = async (onPick: (dir: string) => void) => {
    if (!isTauriEnv()) {
      const manual = window.prompt("请输入文件夹绝对路径：");
      if (manual?.trim()) onPick(manual.trim());
      return;
    }
    const selected = await open({ directory: true, multiple: false });
    if (typeof selected === "string" && selected) {
      onPick(selected);
    }
  };

  const handleAddWatchDir = async () => {
    await pickDirectory((dir) => {
      if (!draft.watchedDirs.includes(dir)) {
        setDraft((prev) => ({
          ...prev,
          watchedDirs: [...prev.watchedDirs, dir],
        }));
      }
    });
  };

  const handleRemoveWatchDir = (dir: string) => {
    setDraft((prev) => ({
      ...prev,
      watchedDirs: prev.watchedDirs.filter((d) => d !== dir),
    }));
  };

  const handleExport = async () => {
    const json = await api.exportQuickItems();
    await api.copyText(json);
    onNotify("已将全部常用速查清单 JSON 复制到剪贴板，可直接分享给团队导入！");
  };

  const handleImport = async () => {
    if (!importText.trim()) return;
    try {
      const n = await api.importQuickItems(importText);
      onNotify(`成功导入 ${n} 条团队常用速查项！`);
      setImportText("");
      setShowImportBox(false);
      onImported();
    } catch (e) {
      onNotify(`导入失败：${String(e)}`);
    }
  };

  const handleSave = async () => {
    await onSaveSettings(draft);
    onNotify("设置已保存，后台正在增量刷新本地索引");
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl max-h-[86vh] flex flex-col rounded-2xl bg-[#161b22] border border-zinc-700/80 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-800 shrink-0">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-zinc-100">偏好设置 · 索引与自动更新</h2>
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
              100% 本地离线存储
            </span>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4 overflow-y-auto text-xs flex-1">
          {/* Watched Folders */}
          <div className="p-3.5 rounded-xl bg-[#0d1117] border border-zinc-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <div>
                <div className="font-semibold text-zinc-100">本地监控与全文索引目录</div>
                <div className="text-zinc-400 mt-0.5">
                  支持 PDF / Word / Excel / PPT / 代码日志 + 离线图片 OCR（建议加入企微/微信接收目录）
                </div>
              </div>
              <button
                onClick={handleAddWatchDir}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-sky-500/15 text-sky-300 border border-sky-500/30 hover:bg-sky-500/25 shrink-0"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                添加目录
              </button>
            </div>
            <div className="space-y-1.5">
              {draft.watchedDirs.map((dir) => (
                <div
                  key={dir}
                  className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#161b22] border border-zinc-800 font-mono text-zinc-300"
                >
                  <span className="truncate">{dir}</span>
                  <button
                    onClick={() => handleRemoveWatchDir(dir)}
                    className="p-1 text-zinc-500 hover:text-rose-400 shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
              {draft.watchedDirs.length === 0 && (
                <div className="text-zinc-500 py-2">尚未配置监控目录</div>
              )}
            </div>
          </div>

          {/* Toggles */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#0d1117] border border-zinc-800 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.enableOcr}
                onChange={(e) => setDraft({ ...draft, enableOcr: e.target.checked })}
                className="mt-0.5 accent-sky-500"
              />
              <div>
                <div className="font-medium text-zinc-100">系统原生离线 OCR</div>
                <div className="text-zinc-400 mt-0.5">自动提取截图/发票图文字</div>
              </div>
            </label>
            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#0d1117] border border-zinc-800 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.enableClipboard}
                onChange={(e) => setDraft({ ...draft, enableClipboard: e.target.checked })}
                className="mt-0.5 accent-sky-500"
              />
              <div>
                <div className="font-medium text-zinc-100">剪贴板历史留痕</div>
                <div className="text-zinc-400 mt-0.5">自动跳过私钥/Token</div>
              </div>
            </label>
            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#0d1117] border border-zinc-800 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.hideAfterCopy}
                onChange={(e) => setDraft({ ...draft, hideAfterCopy: e.target.checked })}
                className="mt-0.5 accent-sky-500"
              />
              <div>
                <div className="font-medium text-zinc-100">复制后自动隐藏</div>
                <div className="text-zinc-400 mt-0.5">用完即走，原地粘贴</div>
              </div>
            </label>
          </div>

          {/* Compliant VDI One-Way Drop Dir */}
          <div className="p-3.5 rounded-xl bg-[#0d1117] border border-zinc-800 space-y-2">
            <div className="flex items-center gap-1.5 font-semibold text-zinc-100">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>合规单向导入目录（可选 · 适配 VDI 只进不出策略）</span>
            </div>
            <p className="text-zinc-400">
              配置 IT 授权的 VDI 单向导入文件夹后，搜到文件可直接一键投递进去，无需反复切换翻目录。
            </p>
            <div className="flex gap-2">
              <input
                type="text"
                value={draft.vdiDropDir}
                onChange={(e) => setDraft({ ...draft, vdiDropDir: e.target.value })}
                placeholder="例如：/Users/xxx/VDI-Import 或 Z:\VDI_Inbox"
                className="flex-1 rounded-lg bg-[#161b22] border border-zinc-700 px-3 py-1.5 font-mono text-zinc-200 focus:outline-none focus:border-sky-500"
              />
              <button
                onClick={() => pickDirectory((d) => setDraft({ ...draft, vdiDropDir: d }))}
                className="px-3 py-1.5 rounded-lg bg-zinc-800 text-zinc-200 hover:bg-zinc-700 shrink-0"
              >
                选择目录
              </button>
            </div>
          </div>

          {/* Team Share Import/Export */}
          <div className="p-3.5 rounded-xl bg-[#0d1117] border border-zinc-800 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <div className="font-semibold text-zinc-100">团队速查清单导入 / 导出</div>
                <div className="text-zinc-400 mt-0.5">
                  把常用内网 IP、系统网址、开票信息打包成 JSON，新人 10 秒一键配齐
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleExport}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-zinc-800 text-zinc-200 hover:bg-zinc-700"
                >
                  <Upload className="w-3.5 h-3.5" />
                  导出复制 JSON
                </button>
                <button
                  onClick={() => setShowImportBox((v) => !v)}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-zinc-800 text-zinc-200 hover:bg-zinc-700"
                >
                  <Download className="w-3.5 h-3.5" />
                  导入 JSON
                </button>
              </div>
            </div>
            {showImportBox && (
              <div className="space-y-2 pt-1">
                <textarea
                  rows={4}
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder="粘贴同事分享的 FlashFind JSON 清单..."
                  className="w-full rounded-lg bg-[#161b22] border border-zinc-700 p-2 font-mono text-zinc-200 focus:outline-none focus:border-sky-500"
                />
                <button
                  onClick={handleImport}
                  className="px-3 py-1.5 rounded-lg bg-sky-500 text-slate-950 font-semibold hover:bg-sky-400"
                >
                  确认导入
                </button>
              </div>
            )}
          </div>

          {/* Software Auto-Update */}
          <div className="p-3.5 rounded-xl bg-[#0d1117] border border-zinc-800 space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <div className="font-semibold text-zinc-100 flex items-center gap-2">
                  <CloudDownload className="w-4 h-4 text-sky-400" />
                  <span>软件推送更新（GitHub Releases 签名校验）</span>
                </div>
                <div className="text-zinc-400 mt-0.5">
                  当前版本：v0.1.0 · 数据库：{stats?.dbPath ?? "-"}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {updateState.available ? (
                  <button
                    onClick={onInstallUpdate}
                    disabled={updateState.downloading}
                    className="px-3 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-semibold hover:bg-emerald-400 disabled:opacity-50"
                  >
                    {updateState.downloading
                      ? `下载中 ${updateState.progress ?? 0}%`
                      : `立即升级至 v${updateState.version}`}
                  </button>
                ) : (
                  <button
                    onClick={onCheckUpdate}
                    disabled={updateState.checking}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500/15 text-sky-300 border border-sky-500/30 hover:bg-sky-500/25 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${updateState.checking ? "animate-spin" : ""}`} />
                    {updateState.checking ? "检查中..." : "检查更新"}
                  </button>
                )}
              </div>
            </div>
            {updateState.upToDate && (
              <div className="text-emerald-400">✓ 当前已是最新版本</div>
            )}
            {updateState.available && updateState.body && (
              <div className="p-2.5 rounded-lg bg-[#161b22] border border-zinc-800 text-zinc-300 whitespace-pre-line">
                {updateState.body}
              </div>
            )}
            {updateState.error && (
              <div className="text-amber-400">{updateState.error}</div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between px-4 py-3 border-t border-zinc-800 shrink-0 text-xs">
          <span className="text-zinc-400">
            全局呼出快捷键：<kbd className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-200">Option / Alt + Space</kbd>
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
            >
              取消
            </button>
            <button
              onClick={handleSave}
              className="px-4 py-1.5 rounded-lg bg-sky-500 text-slate-950 font-semibold hover:bg-sky-400"
            >
              保存并刷新索引
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
