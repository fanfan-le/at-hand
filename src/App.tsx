import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Search,
  Zap,
  Globe,
  Server,
  Receipt,
  Terminal,
  MessageSquareText,
  FileText,
  Clipboard,
  Plus,
  Settings,
  RefreshCw,
  Copy,
  ExternalLink,
  FolderOpen,
  Send,
  Pin,
  Trash2,
  Pencil,
  Sparkles,
  CloudDownload,
  Minus,
} from "lucide-react";
import { listen } from "@tauri-apps/api/event";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { api, isTauriEnv } from "./api";
import { QuickItemModal } from "./components/QuickItemModal";
import { SettingsModal } from "./components/SettingsModal";
import type {
  AppSettings,
  IndexStats,
  QuickItem,
  QuickKind,
  RoleScope,
  SearchResponse,
  SearchScope,
  UnifiedResult,
  UpdateState,
} from "./types";

const KIND_META: Record<
  QuickKind,
  { label: string; icon: React.ReactNode; badge: string }
> = {
  ip: {
    label: "IP",
    icon: <Server className="w-3.5 h-3.5 text-sky-400" />,
    badge: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  },
  url: {
    label: "网址",
    icon: <Globe className="w-3.5 h-3.5 text-indigo-400" />,
    badge: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30",
  },
  invoice: {
    label: "开票",
    icon: <Receipt className="w-3.5 h-3.5 text-amber-400" />,
    badge: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  },
  command: {
    label: "命令",
    icon: <Terminal className="w-3.5 h-3.5 text-emerald-400" />,
    badge: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  },
  snippet: {
    label: "话术",
    icon: <MessageSquareText className="w-3.5 h-3.5 text-fuchsia-400" />,
    badge: "bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30",
  },
};

const ROLE_LABELS: Record<RoleScope, string> = {
  all: "全员",
  rd: "研发",
  marketing: "市场",
  finance: "财务",
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTime(ts: number): string {
  if (!ts) return "-";
  const d = new Date(ts * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

export function App() {
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<SearchScope>("all");
  const [role, setRole] = useState<RoleScope>("all");
  const [results, setResults] = useState<SearchResponse>({
    quickItems: [],
    files: [],
    clipboard: [],
    elapsedMs: 0,
  });
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [stats, setStats] = useState<IndexStats | null>(null);
  const [settings, setSettings] = useState<AppSettings>({
    watchedDirs: [],
    enableOcr: true,
    enableClipboard: true,
    vdiDropDir: "",
    shortcut: "Alt+Space",
    hideAfterCopy: true,
  });
  const [toast, setToast] = useState<string | null>(null);
  const [editingQuick, setEditingQuick] = useState<QuickItem | null | undefined>(
    undefined
  );
  const [showSettings, setShowSettings] = useState(false);
  const [updateState, setUpdateState] = useState<UpdateState>({
    checking: false,
    available: false,
  });

  const pendingUpdateRef = useRef<Update | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2400);
  }, []);

  const refreshSearch = useCallback(async () => {
    try {
      const res = await api.searchAll(query, scope, role);
      setResults(res);
      setSelectedIdx(0);
    } catch (err) {
      console.error(err);
    }
  }, [query, scope, role]);

  const refreshStats = useCallback(async () => {
    try {
      const s = await api.getStats();
      setStats(s);
    } catch {
      // ignore
    }
  }, []);

  const handleCheckUpdate = useCallback(
    async (silent = false) => {
      if (!isTauriEnv()) {
        if (!silent) notify("当前为浏览器预览模式，请在桌面端检查更新");
        return;
      }
      setUpdateState({ checking: true, available: false });
      try {
        const update = await check();
        if (update?.available) {
          pendingUpdateRef.current = update;
          setUpdateState({
            checking: false,
            available: true,
            version: update.version,
            body: update.body ?? "发现新版本，建议更新以获取最新功能与修复。",
          });
          notify(`发现新版本 v${update.version}，可前往设置一键更新！`);
        } else {
          setUpdateState({ checking: false, available: false, upToDate: !silent });
          if (!silent) notify("当前已是最新版本");
        }
      } catch (err) {
        setUpdateState({
          checking: false,
          available: false,
          error: silent ? undefined : `检查更新暂不可用（离线或尚未发布 Release）：${String(err)}`,
        });
      }
    },
    [notify]
  );

  const handleInstallUpdate = useCallback(async () => {
    const update = pendingUpdateRef.current;
    if (!update) return;
    setUpdateState((prev) => ({ ...prev, downloading: true, progress: 0 }));
    try {
      let downloaded = 0;
      let total = 1;
      await update.downloadAndInstall((event) => {
        if (event.event === "Started") {
          total = event.data.contentLength ?? 1;
        } else if (event.event === "Progress") {
          downloaded += event.data.chunkLength;
          setUpdateState((prev) => ({
            ...prev,
            progress: Math.min(100, Math.round((downloaded / total) * 100)),
          }));
        }
      });
      await relaunch();
    } catch (err) {
      setUpdateState((prev) => ({
        ...prev,
        downloading: false,
        error: `更新安装失败：${String(err)}`,
      }));
    }
  }, []);

  useEffect(() => {
    api.getSettings().then(setSettings).catch(() => {});
    refreshStats();
    const timer = setInterval(refreshStats, 4000);
    // Silent background update check shortly after launch
    const updateTimer = setTimeout(() => {
      handleCheckUpdate(true);
    }, 3500);
    return () => {
      clearInterval(timer);
      clearTimeout(updateTimer);
    };
  }, [refreshStats, handleCheckUpdate]);

  useEffect(() => {
    const t = setTimeout(refreshSearch, 45);
    return () => clearTimeout(t);
  }, [refreshSearch]);

  useEffect(() => {
    if (!isTauriEnv()) return;
    const unlistenFocus = listen("flashfind:focus", () => {
      inputRef.current?.focus();
      inputRef.current?.select();
      refreshSearch();
    });
    const unlistenUpdate = listen("flashfind:check-update", () => {
      setShowSettings(true);
      handleCheckUpdate(false);
    });
    return () => {
      unlistenFocus.then((fn) => fn());
      unlistenUpdate.then((fn) => fn());
    };
  }, [refreshSearch, handleCheckUpdate]);

  const unified: UnifiedResult[] = useMemo(() => {
    const list: UnifiedResult[] = [];
    results.quickItems.forEach((item) => list.push({ type: "quick", item }));
    results.files.forEach((item) => list.push({ type: "file", item }));
    results.clipboard.forEach((item) => list.push({ type: "clipboard", item }));
    return list;
  }, [results]);

  const selected = unified[selectedIdx] ?? null;

  const executePrimary = useCallback(
    async (entry: UnifiedResult | null) => {
      if (!entry) return;
      if (entry.type === "quick") {
        await api.recordQuickUse(entry.item.id);
        if (entry.item.kind === "url") {
          await api.openPath(entry.item.value);
          notify(`已打开：${entry.item.title}`);
        } else {
          await api.copyText(entry.item.value);
          notify(`已复制：${entry.item.title}`);
          if (settings.hideAfterCopy) {
            setTimeout(() => api.hideWindow(), 180);
          }
        }
        refreshSearch();
      } else if (entry.type === "file") {
        await api.openPath(entry.item.path);
        notify(`已打开文件：${entry.item.name}`);
      } else {
        await api.copyText(entry.item.content);
        notify("已复制到剪贴板");
        if (settings.hideAfterCopy) {
          setTimeout(() => api.hideWindow(), 180);
        }
      }
    },
    [notify, refreshSearch, settings.hideAfterCopy]
  );

  // Global keyboard navigation inside launcher
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (editingQuick !== undefined || showSettings) {
        if (e.key === "Escape") {
          setEditingQuick(undefined);
          setShowSettings(false);
        }
        return;
      }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIdx((i) => Math.min(unified.length - 1, i + 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIdx((i) => Math.max(0, i - 1));
      } else if (e.key === "Enter") {
        e.preventDefault();
        executePrimary(selected);
      } else if (e.key === "Escape") {
        e.preventDefault();
        if (query) {
          setQuery("");
        } else {
          api.hideWindow();
        }
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "n") {
        e.preventDefault();
        setEditingQuick(null);
      } else if ((e.metaKey || e.ctrlKey) && e.key === ",") {
        e.preventDefault();
        setShowSettings(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editingQuick, showSettings, unified.length, selected, executePrimary, query]);

  const handleSaveQuick = async (item: QuickItem) => {
    await api.upsertQuickItem(item);
    notify(item.id ? "速查项已更新" : "已添加新速查项");
    refreshSearch();
    refreshStats();
  };

  const handleDeleteQuick = async (id: string) => {
    await api.deleteQuickItem(id);
    notify("已删除速查项");
    refreshSearch();
    refreshStats();
  };

  const handleDeliverVdi = async (path: string) => {
    try {
      const dst = await api.deliverToVdiDir(path);
      notify(`已合规投递至导入目录：${dst}`);
    } catch (err) {
      notify(String(err));
    }
  };

  return (
    <div className="h-full w-full flex flex-col bg-[#0d1117] text-zinc-100 border border-zinc-800/90 overflow-hidden">
      {/* Frameless Draggable Header */}
      <header
        data-tauri-drag-region
        className="flex items-center justify-between px-3.5 py-2 bg-[#161b22] border-b border-zinc-800 shrink-0"
      >
        <div data-tauri-drag-region className="flex items-center gap-2.5">
          <div className="w-6 h-6 rounded-lg bg-gradient-to-br from-sky-400 to-indigo-500 flex items-center justify-center shadow">
            <Zap className="w-3.5 h-3.5 text-slate-950 fill-slate-950" />
          </div>
          <span data-tauri-drag-region className="text-xs font-bold tracking-wide text-zinc-100">
            闪找 FlashFind
          </span>
          <span className="text-[11px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 font-mono">
            Rust · 离线速查
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {/* Role Quick Filter */}
          <div className="hidden sm:flex items-center bg-[#0d1117] rounded-lg p-0.5 border border-zinc-800 text-[11px]">
            {(["all", "rd", "marketing", "finance"] as RoleScope[]).map((r) => (
              <button
                key={r}
                onClick={() => setRole(r)}
                className={`px-2 py-0.5 rounded-md transition-colors ${
                  role === r
                    ? "bg-sky-500/20 text-sky-300 font-medium"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {ROLE_LABELS[r]}
              </button>
            ))}
          </div>

          <button
            onClick={() => setEditingQuick(null)}
            title="新增常用 IP / 网址 / 开票 / 命令 (⌘/Ctrl+N)"
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500 text-slate-950 text-xs font-semibold hover:bg-sky-400 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>新增速查</span>
          </button>

          <button
            onClick={() => {
              api.triggerReindex();
              notify("正在后台增量刷新本地文件与截图索引...");
              setTimeout(refreshStats, 400);
            }}
            title="立即刷新本地索引"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${stats?.indexing ? "animate-spin text-sky-400" : ""}`} />
          </button>

          {updateState.available && (
            <button
              onClick={() => setShowSettings(true)}
              className="flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[11px] font-medium"
            >
              <CloudDownload className="w-3.5 h-3.5" />
              v{updateState.version}
            </button>
          )}

          <button
            onClick={() => setShowSettings(true)}
            title="设置与自动更新 (⌘/Ctrl+,)"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
          >
            <Settings className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={() => api.hideWindow()}
            title="隐藏到托盘 (Esc)"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      {/* Hero Search Bar */}
      <div className="px-4 pt-3 pb-2.5 border-b border-zinc-800/80 space-y-2.5 shrink-0">
        <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-[#161b22] border border-zinc-700/80 focus-within:border-sky-500 transition-colors">
          <Search className="w-4 h-4 text-sky-400 shrink-0" />
          <input
            ref={inputRef}
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜常用 IP / 网址 / 开票信息、本地 PDF/Excel/PPT/截图内容、或剪贴板历史（支持拼音如 kp、cd）..."
            className="flex-1 bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none select-text"
          />
          {query && (
            <button
              onClick={() => setQuery("")}
              className="text-xs text-zinc-400 hover:text-zinc-200 px-1.5"
            >
              清空
            </button>
          )}
          <span className="text-[11px] font-mono text-zinc-500 shrink-0">
            {results.elapsedMs} ms
          </span>
        </div>

        {/* Scope Tabs */}
        <div className="flex items-center justify-between text-xs">
          <div className="flex items-center gap-1.5">
            {(
              [
                ["all", `全部 (${unified.length})`],
                ["quick", `常用速查 (${results.quickItems.length})`],
                ["files", `本地文档/截图 (${results.files.length})`],
                ["clipboard", `剪贴板 (${results.clipboard.length})`],
              ] as [SearchScope, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setScope(key)}
                className={`px-2.5 py-1 rounded-lg transition-colors ${
                  scope === key
                    ? "bg-zinc-800 text-zinc-100 font-medium border border-zinc-700"
                    : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/50"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {toast && (
            <span className="text-emerald-400 font-medium truncate max-w-[300px]">
              {toast}
            </span>
          )}
        </div>
      </div>

      {/* Main Split Pane */}
      <div className="flex-1 min-h-0 grid grid-cols-12">
        {/* Left Results List */}
        <div className="col-span-7 border-r border-zinc-800/80 overflow-y-auto p-2 space-y-1">
          {unified.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center p-6 text-zinc-500 space-y-2">
              <Sparkles className="w-7 h-7 text-zinc-600" />
              <div className="text-sm text-zinc-300 font-medium">没有找到匹配项</div>
              <p className="text-xs max-w-xs leading-relaxed">
                试试换个关键词或拼音首字母；也可以点右上角「新增速查」存入常用 IP、网址、开票信息，或在设置里添加企微/桌面目录建立本地全文索引。
              </p>
            </div>
          ) : (
            unified.map((entry, idx) => {
              const active = idx === selectedIdx;
              const baseClass = `w-full text-left px-3 py-2 rounded-xl flex items-center justify-between gap-2.5 transition-colors cursor-pointer ${
                active
                  ? "bg-sky-500/15 border border-sky-500/40"
                  : "border border-transparent hover:bg-zinc-800/60"
              }`;

              if (entry.type === "quick") {
                const meta = KIND_META[entry.item.kind] ?? KIND_META.snippet;
                return (
                  <div
                    key={`q-${entry.item.id}`}
                    onClick={() => setSelectedIdx(idx)}
                    onDoubleClick={() => executePrimary(entry)}
                    className={baseClass}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-7 h-7 rounded-lg bg-[#161b22] border border-zinc-800 flex items-center justify-center shrink-0">
                        {meta.icon}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          {entry.item.pinned && (
                            <Pin className="w-3 h-3 text-amber-400 shrink-0" />
                          )}
                          <span className="text-xs font-semibold text-zinc-100 truncate">
                            {entry.item.title}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-zinc-400 truncate mt-0.5">
                          {entry.item.value.replace(/\n/g, " · ")}
                        </div>
                      </div>
                    </div>
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded border shrink-0 ${meta.badge}`}
                    >
                      {meta.label}
                    </span>
                  </div>
                );
              }

              if (entry.type === "file") {
                return (
                  <div
                    key={`f-${entry.item.id}`}
                    onClick={() => setSelectedIdx(idx)}
                    onDoubleClick={() => executePrimary(entry)}
                    className={baseClass}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-7 h-7 rounded-lg bg-[#161b22] border border-zinc-800 flex items-center justify-center shrink-0">
                        <FileText className="w-3.5 h-3.5 text-cyan-400" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-semibold text-zinc-100 truncate">
                            {entry.item.name}
                          </span>
                          {entry.item.ocrUsed && (
                            <span className="text-[10px] px-1.5 py-0.2 rounded bg-violet-500/20 text-violet-300 border border-violet-500/30 shrink-0">
                              OCR
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-zinc-400 truncate mt-0.5">
                          {entry.item.snippet}
                        </div>
                      </div>
                    </div>
                    <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 shrink-0">
                      {entry.item.ext}
                    </span>
                  </div>
                );
              }

              return (
                <div
                  key={`c-${entry.item.id}`}
                  onClick={() => setSelectedIdx(idx)}
                  onDoubleClick={() => executePrimary(entry)}
                  className={baseClass}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-7 h-7 rounded-lg bg-[#161b22] border border-zinc-800 flex items-center justify-center shrink-0">
                      <Clipboard className="w-3.5 h-3.5 text-emerald-400" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        {entry.item.pinned && (
                          <Pin className="w-3 h-3 text-amber-400 shrink-0" />
                        )}
                        <span className="text-xs text-zinc-100 truncate">
                          {entry.item.content.replace(/\n/g, " ")}
                        </span>
                      </div>
                      <div className="text-[11px] text-zinc-500 mt-0.5">
                        剪贴板 · {formatTime(entry.item.createdAt)}
                      </div>
                    </div>
                  </div>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 shrink-0">
                    {entry.item.kind}
                  </span>
                </div>
              );
            })
          )}
        </div>

        {/* Right Detail & Quick Actions Pane */}
        <div className="col-span-5 bg-[#11161d] p-4 flex flex-col justify-between overflow-y-auto">
          {!selected ? (
            <div className="h-full flex items-center justify-center text-xs text-zinc-500">
              选择左侧条目查看详情与快捷操作
            </div>
          ) : selected.type === "quick" ? (
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-zinc-100">
                    {selected.item.title}
                  </div>
                  <div className="text-[11px] text-zinc-400 mt-0.5">
                    角色：{ROLE_LABELS[selected.item.role]} · 已用 {selected.item.useCount} 次
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => setEditingQuick(selected.item)}
                    title="编辑"
                    className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => handleDeleteQuick(selected.item.id)}
                    title="删除"
                    className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-zinc-800"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-[#0d1117] border border-zinc-800 font-mono text-xs text-sky-300 whitespace-pre-wrap break-all select-text">
                {selected.item.value}
              </div>

              {selected.item.note && (
                <p className="text-xs text-zinc-400 leading-relaxed">
                  {selected.item.note}
                </p>
              )}

              {selected.item.tags.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {selected.item.tags.map((t) => (
                    <span
                      key={t}
                      className="text-[11px] px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-300"
                    >
                      #{t}
                    </span>
                  ))}
                </div>
              )}

              <div className="pt-2 space-y-2">
                <button
                  onClick={() => executePrimary(selected)}
                  className="w-full flex items-center justify-center gap-2 py-2 rounded-xl bg-sky-500 text-slate-950 text-xs font-semibold hover:bg-sky-400"
                >
                  {selected.item.kind === "url" ? (
                    <>
                      <ExternalLink className="w-3.5 h-3.5" />
                      回车在浏览器打开
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      回车秒复制
                    </>
                  )}
                </button>
                {selected.item.kind === "url" && (
                  <button
                    onClick={async () => {
                      await api.copyText(selected.item.value);
                      notify("已复制网址链接");
                    }}
                    className="w-full py-1.5 rounded-xl bg-zinc-800 text-zinc-200 text-xs hover:bg-zinc-700"
                  >
                    仅复制链接
                  </button>
                )}
              </div>
            </div>
          ) : selected.type === "file" ? (
            <div className="space-y-3">
              <div>
                <div className="text-sm font-semibold text-zinc-100 break-all">
                  {selected.item.name}
                </div>
                <div className="text-[11px] text-zinc-400 mt-1 font-mono break-all">
                  {selected.item.path}
                </div>
                <div className="flex items-center gap-2 text-[11px] text-zinc-500 mt-1">
                  <span>{formatBytes(selected.item.size)}</span>
                  <span>·</span>
                  <span>{formatTime(selected.item.modifiedAt)}</span>
                  {selected.item.ocrUsed && (
                    <span className="text-violet-300">· 离线 OCR 提取</span>
                  )}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-[#0d1117] border border-zinc-800 text-xs text-zinc-300 max-h-48 overflow-y-auto whitespace-pre-wrap leading-relaxed select-text">
                {selected.item.contentPreview || "（该文件暂未提取到纯文本内容）"}
              </div>

              <div className="space-y-2 pt-1">
                <button
                  onClick={() => executePrimary(selected)}
                  className="w-full flex items-center justify-center gap-2 py-2 rounded-xl bg-sky-500 text-slate-950 text-xs font-semibold hover:bg-sky-400"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  回车直接打开文件
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => api.revealInFolder(selected.item.path)}
                    className="flex items-center justify-center gap-1.5 py-1.5 rounded-xl bg-zinc-800 text-zinc-200 text-xs hover:bg-zinc-700"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    定位文件夹
                  </button>
                  <button
                    onClick={async () => {
                      await api.copyText(selected.item.path);
                      notify("已复制文件完整路径");
                    }}
                    className="flex items-center justify-center gap-1.5 py-1.5 rounded-xl bg-zinc-800 text-zinc-200 text-xs hover:bg-zinc-700"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    复制路径
                  </button>
                </div>
                <button
                  onClick={() => handleDeliverVdi(selected.item.path)}
                  className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-xl bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-xs hover:bg-emerald-500/25"
                >
                  <Send className="w-3.5 h-3.5" />
                  合规一键投递至 VDI 导入目录
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-xs font-semibold text-zinc-200">
                  剪贴板历史 · {selected.item.kind}
                </div>
                <span className="text-[11px] text-zinc-500">
                  {formatTime(selected.item.createdAt)}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-[#0d1117] border border-zinc-800 font-mono text-xs text-zinc-200 max-h-52 overflow-y-auto whitespace-pre-wrap break-all select-text">
                {selected.item.content}
              </div>

              <div className="space-y-2 pt-1">
                <button
                  onClick={() => executePrimary(selected)}
                  className="w-full flex items-center justify-center gap-2 py-2 rounded-xl bg-sky-500 text-slate-950 text-xs font-semibold hover:bg-sky-400"
                >
                  <Copy className="w-3.5 h-3.5" />
                  回车再次复制
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() =>
                      setEditingQuick({
                        id: "",
                        title: selected.item.content.slice(0, 18),
                        kind:
                          selected.item.kind === "url"
                            ? "url"
                            : selected.item.kind === "ip"
                            ? "ip"
                            : selected.item.kind === "code"
                            ? "command"
                            : "snippet",
                        value: selected.item.content,
                        note: "从剪贴板一键沉淀",
                        tags: [],
                        role: "all",
                        pinned: false,
                        useCount: 0,
                        updatedAt: 0,
                      })
                    }
                    className="py-1.5 rounded-xl bg-zinc-800 text-zinc-200 text-xs hover:bg-zinc-700"
                  >
                    存为常用速查
                  </button>
                  <button
                    onClick={async () => {
                      await api.togglePinClipboard(selected.item.id);
                      refreshSearch();
                    }}
                    className="py-1.5 rounded-xl bg-zinc-800 text-zinc-200 text-xs hover:bg-zinc-700"
                  >
                    {selected.item.pinned ? "取消置顶" : "置顶该条"}
                  </button>
                </div>
                <button
                  onClick={async () => {
                    await api.deleteClipboardEntry(selected.item.id);
                    notify("已删除该条剪贴板记录");
                    refreshSearch();
                    refreshStats();
                  }}
                  className="w-full py-1.5 rounded-xl text-rose-400 hover:bg-rose-500/10 text-xs"
                >
                  删除此条记录
                </button>
              </div>
            </div>
          )}

          {/* Footer quick stats inside preview pane */}
          <div className="pt-3 mt-3 border-t border-zinc-800/80 text-[11px] text-zinc-500 flex items-center justify-between">
            <span>
              已索引 {stats?.totalFiles ?? 0} 文档 · {stats?.totalQuickItems ?? 0} 速查 ·{" "}
              {stats?.totalClipboard ?? 0} 剪贴板
            </span>
            {stats?.indexing && <span className="text-sky-400">索引扫描中...</span>}
          </div>
        </div>
      </div>

      {/* Bottom Keyboard Legend Bar */}
      <footer className="px-4 py-1.5 bg-[#161b22] border-t border-zinc-800 flex items-center justify-between text-[11px] text-zinc-400 shrink-0">
        <div className="flex items-center gap-3">
          <span>
            <kbd className="px-1 py-0.5 rounded bg-zinc-800 text-zinc-200">↑↓</kbd> 选择
          </span>
          <span>
            <kbd className="px-1 py-0.5 rounded bg-zinc-800 text-zinc-200">↵</kbd> 执行
          </span>
          <span>
            <kbd className="px-1 py-0.5 rounded bg-zinc-800 text-zinc-200">⌘/Ctrl+N</kbd> 新增速查
          </span>
          <span>
            <kbd className="px-1 py-0.5 rounded bg-zinc-800 text-zinc-200">Esc</kbd> 隐藏
          </span>
        </div>
        <span className="font-mono text-zinc-500">v0.1.0 · Alt+Space 呼出</span>
      </footer>

      {editingQuick !== undefined && (
        <QuickItemModal
          initial={editingQuick}
          onClose={() => setEditingQuick(undefined)}
          onSave={handleSaveQuick}
        />
      )}

      {showSettings && (
        <SettingsModal
          settings={settings}
          stats={stats}
          updateState={updateState}
          onClose={() => setShowSettings(false)}
          onSaveSettings={async (s) => {
            await api.saveSettings(s);
            setSettings(s);
          }}
          onCheckUpdate={() => handleCheckUpdate(false)}
          onInstallUpdate={handleInstallUpdate}
          onNotify={notify}
          onImported={() => {
            refreshSearch();
            refreshStats();
          }}
        />
      )}
    </div>
  );
}

export default App;
