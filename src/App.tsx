import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  History,
  Bookmark,
  Clipboard,
  Pin,
  PinOff,
  Minimize2,
  Maximize2,
  Scissors,
  Video,
  X,
  CornerDownLeft,
  ChevronLeft,
  Plus,
  Power,
  Settings, LayoutGrid,
  RefreshCw,
  Check,
  Copy,
  FolderOpen,
  Image as ImageIcon,
  ListOrdered,
  Send,
  Trash2,
  ListChecks,
  Pencil,
  CloudDownload,
  Rocket,
  ArrowRight,
  ChevronsRight,
  Search,
  Rewind,
  Ellipsis,
  Sparkles,
  Briefcase,
} from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { bindKey, listenForCapture, labelKey, readKeys, saveKeys } from "./shot/keys";
import { mountMainOcrHost } from "./shot/ocrHost";
import {
  classifyAppContext,
  describeContextHint,
  prioritizeQuickItems,
  prioritizeUnified,
  readContextHabits,
  recordContextUsage,
  type AppContext,
} from "./context";
import { overPocket, pocketZones, previewDrop } from "./pocket";
import { usePocket } from "./usePocket";
import {
  CARE_WHISPERS,
  readCareMinutes,
  readOpenMode,
  type OpenMode,
  readWeekStats,
  recordCompanionActivity,
  saveCareMinutes,
  saveOpenMode,
  type CompanionWeekStats,
} from "./companionCare";
import { dockSide, useDock } from "./dock";
import { Island } from "./components/Island";
import { VdiPanel } from "./components/VdiPanel";
import { RecordPreview } from "./record/RecordPreview";
import type { RecordedAsset } from "./record/encode";
import { outsideClick } from "./vdiBlur";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { listen } from "@tauri-apps/api/event";
import { useDeskIntake } from "./useDeskIntake";
import { useUpdates } from "./useUpdates";
import { withVdiHistory, api, isTauriEnv, pickerActive } from "./api";
import { QuickTags } from "./components/QuickTags";
import { QuickItemModal } from "./components/QuickItemModal";
import { SettingsModal } from "./components/SettingsModal";
import type {
  AppSettings,
  ClipboardEntry,
  IndexStats,
  QuickItem,
  QuickKind,
  SearchResponse,
  SearchScope,
  UnifiedResult,
} from "./types";

import { CompanionFace } from "../assets/CompanionFace";
import { dockShapes } from "../assets/Greeter";
import { PixelIcon } from "./components/PixelIcon";
import { useLauncherMotion } from "./useLauncherMotion";
import { AddressCopies } from "./components/AddressCopies";
import { BatchDelete, type Batch } from "./components/BatchDelete";
import { RecordMenu, type RecordAction, type Target } from "./components/RecordMenu";
import { PocketPanel } from "./components/PocketPanel";
import { ClipboardImages } from "./components/ClipboardImages";
import { Workbench, type DeskTab } from "./components/Workbench";
import { ResultList } from "./components/ResultList";
import {
  detectClipboardSense,
  readSenseEnabled,
  saveSenseEnabled,
} from "./clipboardSense";
import {
  arrangeResults,
  folderCompletionPrefix,
  formatSummonKey,
  isSummonDisabled,
  highlightParts,
  kindNames,
  invoiceFields,
  isQuickDraft,
  primaryLabel,
  scopes,
  modifier,
} from "./launcher";

const clipboardLabels: Record<ClipboardEntry["kind"], string> = {
  text: "文本",
  url: "网址",
  ip: "IP 地址",
  code: "代码",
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
    d.getHours(),
  )}:${pad(d.getMinutes())}`;
}

function HighlightInline({ text, query }: { text: string; query?: string }) {
  const q = query?.trim();
  if (!q) return <>{text}</>;
  const parts = highlightParts(text, q);
  if (parts.length === 1 && !parts[0].hit) return <>{text}</>;
  return (
    <>
      {parts.map((part, i) =>
        part.hit ? (
          <mark key={i} className="match-hit">
            {part.text}
          </mark>
        ) : (
          <span key={i}>{part.text}</span>
        ),
      )}
    </>
  );
}

const fileGroups = [
  ["表格", "xlsx,xls,ods,csv,tsv"],
  ["图片", "png,jpg,jpeg,webp,bmp"],
  ["文本文档", "txt,md,markdown,log"],
  ["代码", "sql,sh,bash,zsh,ps1,rs,ts,tsx,js,jsx,py,go,java,vue,css,html,htm"],
  ["配置", "json,yaml,yml,toml,xml,ini,conf,cfg"],
];
export function App() {
  const dock = useDock();
  const arcade = dock.shape === "bitbot";
  const side = dockSide(dock);
  const [shotKeys, setShotKeys] = useState(readKeys);
  const [capturing, setCapturing] = useState(false);
  const [localShortcuts, setLocalShortcuts] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<SearchScope>("all");
  const [active, setActive] = useState(false);
  const [preview, setPreview] = useState(false);
  // Keep the queue mounted independently of the selected tab, even while the launcher is collapsed.
  const [vdiSelected, setVdiOpen] = useState(false);
  // Pocket temporarily replaces the current page. Escape restores the previous search or VDI draft.
  const [pocketOpen, setPocketOpen] = useState(false);
  const [pocketFilter, setPocketFilter] = useState("");
  const vdiOpen = vdiSelected && !pocketOpen;
  const [incoming, setIncoming] = useState(false);
  const [fileFilter, setFileFilter] = useState("");
  const [vdiPending, setVdiPending] = useState(0);
  const [delivering, setDelivering] = useState(false);
  const [vdi, setVdi] = useState<string[] | null>(null);
  const [format, setFormat] = useState("");
  const [popup,setPopup]=useState<Target>();
  const [desk,setDesk]=useState<DeskTab>();
  // A shortcut can arrive while the launcher is collapsed. Keep other editor drafts mounted.
  const showTool = useCallback((tab: DeskTab) => {
    setActive(true);
    setPopup(undefined);
    if (tab === "文件") {
      setDesk(undefined);
      setPocketFilter("");
      setPocketOpen(true);
    } else setDesk(tab);
  }, []);
  const intake = useDeskIntake(showTool);
  useEffect(() => {
    if (!desk) intake.clearSelection();
  }, [desk]);
  const [template,setTemplate]=useState("");
  const { snapshot, add, remove, limit } = usePocket();
  const { paths: basket, limit: pocketLimit } = snapshot;
  const folders = useMemo(() => new Set(snapshot.folders), [snapshot]);
  const [careMinutes, setCareMinutesState] = useState(readCareMinutes);
  const [openMode, setOpenMode] = useState(readOpenMode);
  const [senseEnabled, setSenseEnabled] = useState(readSenseEnabled);
  const [clipTab, setClipTab] = useState<"text" | "images">("text");
  const [clipImageCount, setClipImageCount] = useState(0);
  const [weekStats, setWeekStats] = useState<CompanionWeekStats>(() => readWeekStats());
  const [hiddenFiles,setHiddenFiles]=useState<string[]>(()=>{
    try { return JSON.parse(localStorage.getItem("hidden-recent") || "[]"); } catch {return [];}
  });
  const emitMood = useCallback((mood: "happy" | "care" | "catch", text?: string) => {
    if (isTauriEnv()) void invoke("companion_mood", { mood, text }).catch(() => {});
  }, []);
  const bumpStats = useCallback((delta: { actions?: number; savedChars?: number; pocketCatches?: number }) => {
    setWeekStats(recordCompanionActivity(delta));
  }, []);
  const updateCareMinutes = useCallback((next: number) => {
    setCareMinutesState(saveCareMinutes(next));
  }, []);
  const updateOpenMode = useCallback((next: OpenMode) => setOpenMode(saveOpenMode(next)), []);
  const updateSenseEnabled = useCallback((next: boolean) => {
    setSenseEnabled(saveSenseEnabled(next));
  }, []);
  const addFiles = useCallback((paths: string[]) => {
    if (!paths.length) return;
    setPocketOpen(false);
    setVdiOpen(true);
    setVdi((prev) => Array.from(new Set([...(prev ?? []), ...paths])));
    setActive(true);
  }, []);
  // The browser demonstration uses the same secondary action as the native island.
  const openPocket = useCallback(() => showTool("文件"), [showTool]);
  const [wide, setWide] = useState(false);
  const vdiQuery = scope === "all" && /^(vdi|vid|投递|云桌面)(\s*投递)?$/i.test(query.trim());
  const collapse = useCallback(() => {
    if (isTauriEnv()) void api.hideWindow();
    else if (!document.querySelector(".shot")) {
      setPreview(false);
      setActive(false);
    }
  }, []);
  const [filter, setFilter] = useState<QuickKind | "all">("all");
  const [detail, setDetail] = useState(false);
  const [smallScreen, setSmallScreen] = useState(() => window.innerWidth < 700);
  const narrow = smallScreen || (!isTauriEnv() && !wide);
  const [error, setError] = useState(false);
  const request = useRef(0);
  const [resolved, setResolved] = useState("");
  const searchKey = JSON.stringify([query, scope, filter, format]);
  const pending = searchKey !== resolved;
  const [draft, setDraft] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState("");
  const [confirmClearClip, setConfirmClearClip] = useState(false);
  const [changingClip, setChangingClip] = useState(false);
  const [batch, setBatch] = useState<Batch | null>(null);
  const [summonConflict, setSummonConflict] = useState<string | null>(null);
  // A previous confirmation must not remain armed when reopening the preview.
  useEffect(() => {
    if (!active || (narrow && !detail)) setConfirmId("");
    if (!active) {setDraft(null);setPocketOpen(false);setBatch(null);setPopup(undefined);setDesk(undefined);setTemplate("");setConfirmClearClip(false);}
  }, [active, narrow, detail]);
  useEffect(() => {
    const resize = () => {
      setSmallScreen(window.innerWidth < 700);
      if (window.innerWidth >= 700) setDetail(false);
    };
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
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
    vdiRecentDirs: [],
    shortcut: "Alt+Space",
    hideAfterCopy: true,
  });
  const [toast, setToast] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState("");
  const copyHideTimer = useRef<number | null>(null);
  const copiedKeyTimer = useRef<number | null>(null);
  const [recordedAsset, setRecordedAsset] = useState<RecordedAsset | null>(null);
  const [editingQuick, setEditingQuick] = useState<QuickItem | null | undefined>(undefined);
  const [showSettings, setShowSettings] = useState(false);
  const [focusUpdate, setFocusUpdate] = useState(false);
  const closeSettings = useCallback(() => {
    setShowSettings(false);
    setFocusUpdate(false);
  }, []);
  // A confirmed collapse dismisses editors. Native pickers can temporarily take focus.
  useEffect(() => {
    if (!active) {
      if (showSettings) closeSettings();
      if (editingQuick !== undefined) setEditingQuick(undefined);
    }
  }, [active, showSettings, editingQuick, closeSettings]);
  const [appContext, setAppContext] = useState<AppContext | null>(null);
  const [contextHabits, setContextHabits] = useState(readContextHabits);
  const [contextEnabled, setContextEnabled] = useState(() => {
    try {
      return localStorage.getItem("at-hand-context-sort") !== "0";
    } catch {
      return true;
    }
  });
  const { launcher, collapse: fold, cancelExit, copyFeedback } = useLauncherMotion(
    active, pocketOpen ? "pocket" : vdiOpen ? "vdi" : scope + detail, dock.shape, collapse,
  );
  const cancelPendingCopyHide = useCallback(() => {
    if (copyHideTimer.current !== null) {
      window.clearTimeout(copyHideTimer.current);
      copyHideTimer.current = null;
    }
  }, []);
  const hideAfterCopyFeedback = useCallback(
    (moodText?: string) => {
      cancelPendingCopyHide();
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        collapse();
        if (moodText) emitMood("happy", moodText);
        return;
      }
      // Clipboard is already populated at 0ms; keep panel visible 420ms so row sheen + ✓ burst are clearly seen,
      // then smoothly fold out and trigger the floating pet hop right after the pet becomes visible.
      copyHideTimer.current = window.setTimeout(() => {
        copyHideTimer.current = null;
        fold();
        if (moodText) {
          window.setTimeout(() => emitMood("happy", moodText), 135);
        }
      }, 420);
    },
    [cancelPendingCopyHide, collapse, fold, emitMood],
  );
  useEffect(() => {
    if (!active) cancelPendingCopyHide();
  }, [active, cancelPendingCopyHide]);
  useEffect(() => () => {
    cancelPendingCopyHide();
    if (copiedKeyTimer.current !== null) window.clearTimeout(copiedKeyTimer.current);
  }, [cancelPendingCopyHide]);
  const flashCopiedRow = useCallback((key: string) => {
    setCopiedKey(key);
    if (copiedKeyTimer.current !== null) window.clearTimeout(copiedKeyTimer.current);
    copiedKeyTimer.current = window.setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? "" : prev));
    }, 1100);
  }, []);
  const openPanel = useCallback((peek = false) => {
    cancelPendingCopyHide();
    cancelExit();
    setPreview(peek);
    setActive(true);
  }, [cancelPendingCopyHide, cancelExit]);
  const moreTools = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (!active) {
      if (moreTools.current) moreTools.current.open = false;
      return;
    }
    const dismiss = (e: Event) => {
      if (moreTools.current && !moreTools.current.contains(e.target as Node)) moreTools.current.open = false;
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
    };
  }, [active]);
  const inputRef = useRef<HTMLInputElement>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, msg.length > 36 ? 6000 : 2400);
  }, []);

  // Native Cmd/Ctrl+C inside the launcher (e.g., selecting text in detail preview) also shows visual feedback.
  useEffect(() => {
    if (!active) return;
    const onNativeCopy = (e: ClipboardEvent) => {
      const target = e.target instanceof HTMLElement ? e.target : null;
      copyFeedback({ label: "已复制", target });
      notify("已复制到剪贴板");
    };
    document.addEventListener("copy", onNativeCopy);
    return () => document.removeEventListener("copy", onNativeCopy);
  }, [active, copyFeedback, notify]);

  // Native drops are committed before either window hears about them.
  const stash = useCallback(async (paths: string[], directories: string[] = []) => {
    const result = await add(paths, directories);
    if (!isTauriEnv() && result.added) {
      setPocketFilter("");
      bumpStats({ actions: 1, pocketCatches: result.added });
    }
    return result;
  }, [add, bumpStats]);
  const updatePocketLimit = useCallback((value: number) => {
    void limit(value).catch((err) => notify(String(err)));
  }, [limit, notify]);
  const removePaths = useCallback((paths: string[]) => {
    void remove(paths).catch(() => notify("移出失败，请重试"));
  }, [remove, notify]);
  const stashInPanel = useCallback(async (paths: string[], directories: string[], skipped = 0) => {
    try {
      const { added, overflow } = await stash(paths, directories);
      // The badge acknowledges successful drops without obscuring the current result.
      if (overflow || skipped || !added) {
        notify(overflow ? "口袋已满" : skipped ? "有项目未能收取" : "已在随手口袋中");
      }
    } catch { notify("收取失败，请重新拖入"); }
  }, [stash, notify]);

  const { updateState, handleCheckUpdate, handleInstallUpdate, banner, dismiss } = useUpdates(notify);
  const desktop = isTauriEnv();
  // Keep tray and panel exit behavior consistent while the main WebView is hidden.
  useEffect(() => {
    if (!desktop) return;
    void invoke("set_exit_activity", { updating: !!updateState.downloading, delivering })
      .catch(() => notify("无法同步退出状态"));
  }, [desktop, updateState.downloading, delivering, notify]);
  const requestExit = () => {
    void invoke("request_exit").catch(() => notify("无法打开退出确认，请重试"));
  };

  // The tray and banner jump directly to the upgrade control, including in compact windows.
  const openUpdates = useCallback(() => {
    setFocusUpdate(true);
    setShowSettings(true);
  }, []);

  function closeDetail() {
    setDetail(false);
    inputRef.current?.focus();
  }

  // Search scopes retain the launcher query and leave the transfer draft untouched.
  function changeScope(next: SearchScope) {
    // Returning to the same search keeps its filters and any temporary text edit.
    if (pocketOpen && !vdiSelected && next === scope) {
      setPocketOpen(false);
      return;
    }
    setPocketOpen(false);
    setVdiOpen(false);
    setDraft(null);
    setScope(next);
    setFilter("all");
    setFormat("");
    setConfirmClearClip(false);
    if (next !== "clipboard") setClipTab("text");
    setSelectedIdx(0);
    closeDetail();
  }

  // Shortcuts keep the current view. Only the scissors button clears the panel.
  const capture = useCallback(async (quick = false, clearPanel = false) => {
    if (!isTauriEnv()) {
      window.dispatchEvent(new CustomEvent("preview-shot", { detail: quick }));
      return;
    }
    try {
      setCapturing(true);
      await api.captureRegion(quick, clearPanel);
    } catch (e) {
      setCapturing(false);
      notify("无法截图 · " + String(e));
    }
  }, [notify]);

  // Launch the screen recording region/fullscreen picker (or preview simulation in browser).
  const startRecording = useCallback(async () => {
    if (!isTauriEnv()) {
      window.dispatchEvent(new CustomEvent("preview-record"));
      return;
    }
    try {
      setCapturing(true);
      await invoke("start_record_picker", { clearPanel: true });
    } catch (e) {
      setCapturing(false);
      notify("无法启动录屏 · " + String(e));
    }
  }, [notify]);

  // Listen for completed recordings in both desktop and browser preview modes.
  useEffect(() => {
    if (!isTauriEnv()) {
      const onDemo = (e: Event) => {
        const asset = (e as CustomEvent<RecordedAsset>).detail;
        if (asset) {
          setRecordedAsset(asset);
          setActive(true);
        }
      };
      window.addEventListener("preview-record-ready", onDemo);
      return () => window.removeEventListener("preview-record-ready", onDemo);
    }
    const ready = listen<RecordedAsset>("record:ready", ({ payload }) => {
      setCapturing(false);
      setRecordedAsset(payload);
      setActive(true);
    });
    return () => {
      void ready.then((off) => off());
    };
  }, []);

  useEffect(() => {
    if (isTauriEnv()) return;
    const onPocketAdd = (e: Event) => {
      const name = (e as CustomEvent<{ name?: string }>).detail?.name || "手边截图-示例.png";
      void stashInPanel([name], []);
    };
    window.addEventListener("preview-pocket-add", onPocketAdd);
    return () => window.removeEventListener("preview-pocket-add", onPocketAdd);
  }, [stashInPanel]);

  // Keep the persistent PP-OCRv4 worker host ready in `main` for relayed screenshot OCR jobs.
  useEffect(() => mountMainOcrHost(), []);

  // Keep global capture available while browsing either file pane.
  useEffect(() => {
    if (!isTauriEnv()) return;
    const queueError=listen("queue-error",()=>notify("粘贴失败，当前项已保留，请检查目标应用权限"));
    const started = listen("capture-started", () => setCapturing(true));
    const ended = listen("capture-ended", () => setCapturing(false));
    const errors = listen<string>("capture-error", ({ payload }) =>
      notify(payload.includes("录屏") ? payload : "无法截图 · " + payload),
    );
    const ctxListener = listen<[string, string]>("flashfind:context", ({ payload }) => {
      setAppContext(classifyAppContext(payload[0], payload[1]));
    });
    void invoke<[string, string] | null>("get_active_context")
      .then((pair) => {
        if (pair) setAppContext(classifyAppContext(pair[0], pair[1]));
      })
      .catch(() => {});
    void api
      .getSummonStatus()
      .then((msg) => {
        if (msg) {
          setSummonConflict(msg);
          notify(msg);
        }
      })
      .catch(() => {});
    // Leave healthy OS shortcuts alone when just one of the two is occupied.
    const initial = readKeys();
    void bindKey(initial).then(local => {
      setLocalShortcuts(local);
      if (local.length) notify(local.map(labelKey).join("、") + " 全局不可用，可在面板内使用或前往设置更换");
    }).catch(() => {
      setLocalShortcuts([initial.keys.capture, initial.keys.quick]);
      notify("全局快捷键注册失败，可在面板内使用截图和识字");
    }).finally(intake.start);
    return () => {
      for (const event of [errors, started, ended, queueError, ctxListener]) void event.then(off => off());
    };
  }, [notify]);

  useEffect(() => {
    if (!isTauriEnv()) return;
    // A catch on the companion must not switch away from a pending delivery.
    const added = listen<number>("pocket-added", ({ payload: count }) => {
      // A newly added file must not disappear behind the previous filter.
      setPocketFilter("");
      bumpStats({ actions: 1, pocketCatches: count });
    });
    const feedback = listen<string>("pocket-feedback", ({ payload }) => notify(payload));
    return () => {
      for (const event of [added, feedback]) void event.then((stop) => stop());
    };
  }, [bumpStats, notify]);

  useEffect(() => {
    if (!isTauriEnv()) return;
    void invoke("desk_hover_open", { mode: openMode }).catch(() => {});
  }, [openMode]);

  useEffect(() => {
    if (!isTauriEnv()) return;
    void api.setSensePref(senseEnabled).catch(() => {});
  }, [senseEnabled]);

  // Enable in-memory clipboard image capture unless the user explicitly opted out, and keep count live.
  useEffect(() => {
    if (!isTauriEnv()) return;
    let savedImages = true;
    try {
      savedImages = localStorage.getItem("at-hand-clip-images") !== "0";
    } catch {
      savedImages = true;
    }
    const syncImages = (images: boolean | null = null) =>
      void invoke<[number, boolean, string[]]>("history_options", {
        minutes: null,
        images,
        clear: false,
      })
        .then((res) => setClipImageCount(res[2].length))
        .catch(() => {});
    syncImages(savedImages);
    const off = listen("clipboard-image-added", () => syncImages(null));
    return () => {
      void off.then((fn) => fn());
    };
  }, []);

  useEffect(() => {
    if (!active || !isTauriEnv()) return;
    void invoke<[number, boolean, string[]]>("history_options", {
      minutes: null,
      images: null,
      clear: false,
    })
      .then((res) => setClipImageCount(res[2].length))
      .catch(() => {});
  }, [active]);

  // Gentle break / eye-care whisper on the floating companion while main launcher is collapsed.
  useEffect(() => {
    if (!isTauriEnv() || !careMinutes) return;
    let tipIdx = 0;
    const timer = window.setInterval(() => {
      if (!active) {
        const text = CARE_WHISPERS[tipIdx % CARE_WHISPERS.length];
        tipIdx++;
        emitMood("care", text);
      }
    }, careMinutes * 60_000);
    return () => clearInterval(timer);
  }, [careMinutes, active, emitMood]);

  const openReplay = useCallback(async () => {
    if (!isTauriEnv()) {
      notify("30 秒闪过报错回看仅在桌面版可用");
      return;
    }
    try {
      await invoke("open_replay");
    } catch (e) {
      const msg = String(e);
      notify(msg);
      if (msg.includes("开启")) setDesk("隐私");
    }
  }, [notify]);

  const toggleContextSort = useCallback(() => {
    setContextEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("at-hand-context-sort", next ? "1" : "0");
      } catch {
        /* Ignore storage quota errors. */
      }
      return next;
    });
  }, []);
  useEffect(() => {
    // The current tab, form draft and download state never own screenshot or OCR shortcuts.
    if (!active || capturing) return;
    return listenForCapture(shotKeys, localShortcuts, capture);
  }, [active, capturing, capture, shotKeys, localShortcuts]);

  async function resize() {
    if (!isTauriEnv()) {
      setWide(narrow);
      setDetail(false);
      return;
    }
    try {
      await api.resizeLauncher(!narrow);
    } catch {
      notify("窗口调整失败，可拖动边缘调整大小");
    }
  }

  const refreshSearch = useCallback(async () => {
    const id = ++request.current;
    try {
      const res = await api.searchAll(query, scope, filter, format ? format.split(",") : []);
      if (id !== request.current) return;
      setResolved(searchKey);
      setResults(res);
      setError(false);
      setSelectedIdx(0);
    } catch {
      if (id !== request.current) return;
      setResolved(searchKey);
      setError(true);
    }
  }, [query, scope, filter, format, searchKey]);

  const refreshStats = useCallback(async () => {
    try {
      const s = await api.getStats();
      setStats(s);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    api
      .getSettings()
      .then(setSettings)
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!active) return;
    refreshStats();
  }, [active, refreshStats]);

  // Poll only while indexing. Refresh an empty view as its first hits arrive,
  // but do not change a selection out from under someone browsing results.
  useEffect(() => {
    if (!active || !stats?.indexing) return;
    const timer = setTimeout(refreshStats, 1500);
    return () => clearTimeout(timer);
  }, [active, stats, refreshStats]);

  useEffect(() => {
    ++request.current;
    setToast(null);
    if (!active) {
      if (draft === null) {
        setResolved("");
        setResults({ quickItems: [], files: [], clipboard: [], elapsedMs: 0 });
        setSelectedIdx(0);
      }
      return;
    }
    if (draft !== null) return;
    setDetail(false);
    setConfirmId("");
    const t = setTimeout(refreshSearch, query ? 32 : 0);
    return () => clearTimeout(t);
  }, [active, refreshSearch]);

  useEffect(() => {
    if (!isTauriEnv()) return;
    const focus = listen("flashfind:focus", () => openPanel());
    const peek = listen("flashfind:preview", () => openPanel(true));
    const tools = listen("desk-tools", () => showTool("文件"));
    const rest = listen("flashfind:rest", () => {
      setActive(false);
      setPreview(false);
    });
    const update = listen("flashfind:check-update", () => {
      openUpdates();
      void handleCheckUpdate(false);
    });
    getCurrentWindow().isVisible().then(setActive);
    return () => {
      for (const event of [focus, peek, rest, update, tools]) event.then((off) => off());
    };
  }, [handleCheckUpdate, openUpdates, showTool]);

  useEffect(() => {
    if (!isTauriEnv()) return;
    let disposed = false;
    const receive = async () => {
      if (disposed) return;
      try {
        // Wry uses WebView2 client pixels on Windows and AppKit points on macOS.
        const scale = /Win/i.test(navigator.platform) ? window.devicePixelRatio : 1;
        const { zones, courier } = pocketZones(scale);
        if (pocketOpen) zones.push([0, 0, innerWidth * scale, innerHeight * scale]);
        for (const batch of await api.takeDroppedFiles(zones, courier)) {
          if (batch.pocket) stashInPanel(batch.paths, batch.folders, batch.skipped);
          else {
            addFiles(batch.paths);
            if (batch.skipped) notify("VDI 仅接收文件，文件夹请拖到灵宠或随手口袋");
          }
        }
      } catch {
        notify("无法接收文件，请重新拖入");
      }
    };
    const listener = listen("flashfind:drop-ready", receive);
    listener.then(receive);
    return () => {
      disposed = true;
      listener.then((off) => off());
    };
  }, [addFiles, notify, pocketOpen, stashInPanel]);

  // Keep a new item open while the user switches apps to copy fields into it.
  const addingQuick = isQuickDraft(editingQuick);
  const modal = !!desk || !!popup || showSettings || editingQuick !== undefined || batch !== null || !!recordedAsset;
  // Enable the native Windows OLE drop overlay while pocket or VDI owns the main panel.
  const mainDropMode = !modal && active ? (pocketOpen ? "pocket" : vdiOpen ? "vdi" : "") : "";
  useEffect(() => {
    if (!isTauriEnv() || !/Win/i.test(navigator.platform)) return;
    if (!mainDropMode) {
      void invoke("pocket_drop_mode", { enabled: false }).catch(() => {});
      return;
    }
    const error = listen<string>("pocket-error", ({ payload }) => notify(payload));
    void invoke("pocket_drop_mode", { enabled: true, mode: mainDropMode }).catch(() =>
      notify(mainDropMode === "pocket" ? "请选取或粘贴文件" : "请点击添加文件或从左侧拖入"),
    );
    return () => {
      void error.then((off) => off());
    };
  }, [mainDropMode, notify]);

  // Hover previews do not own focus, so blur alone cannot tell when the user has left.
  useEffect(() => {
    if (!active || !preview || capturing || addingQuick) return;
    let disposed = false;
    let check: number;
    let leave: number | undefined;
    const cancel = () => {
      clearTimeout(leave);
      leave = undefined;
    };
    const inspect = async () => {
      const inside = isTauriEnv()
        ? await invoke<boolean>("preview_contains_cursor").catch(() => false)
        : launcher.current?.matches(":hover");
      if (disposed) return;
      if (inside) cancel();
      else if (leave === undefined) leave = window.setTimeout(collapse, 450);
      check = window.setTimeout(inspect, 90);
    };
    // Entering again just before the deadline should cancel immediately, between two checks.
    const panel = launcher.current;
    panel?.addEventListener("pointerenter", cancel);
    void inspect();
    return () => {
      disposed = true;
      cancel();
      clearTimeout(check);
      panel?.removeEventListener("pointerenter", cancel);
    };
  }, [active, preview, capturing, addingQuick, collapse]);

  // The first interaction upgrades this same window, retaining the selected tab and drafts.
  function activatePreview() {
    if (!preview) return;
    setPreview(false);
    if (isTauriEnv()) void invoke("open_launcher");
  }

  // Keep the visible launcher strictly topmost so browsers never cover it.
  useEffect(() => {
    if (!active || preview || capturing || !isTauriEnv()) return;
    void getCurrentWindow().setAlwaysOnTop(true).catch(() => {});
  }, [active, preview, capturing]);
  useEffect(() => {
    if (vdiOpen && vdi?.length && modal)
      notify("已暂存拖入的文件，关闭当前编辑窗口后可投递");
  }, [vdi]);
  useEffect(() => {
    // VDI stays mounted when collapsed. The pending files and delivery progress survive reopening.
    // Settings accepts outside clicks but never expires just because the user stopped typing.
    if (!active || preview || capturing || addingQuick || updateState.downloading) return;
    if (!showSettings && editingQuick === undefined && modal && !popup) return;
    let composing = false;
    let idle: number;
    const reset = () => {
      clearTimeout(idle);
      if (!composing && !modal && draft === null && !vdiOpen && !pocketOpen) idle = window.setTimeout(collapse, 45000);
    };
    // The preview desktop shares the panel's browser window, so clicking it won't trigger blur.
    const onOutsidePress = (event: PointerEvent) => {
      // Dialogs are siblings of the launcher and dismiss their own backdrops.
      const surface = showSettings || editingQuick !== undefined ? launcher.current?.parentElement : launcher.current;
      if (surface && !pickerActive() && !event.composedPath().includes(surface)) collapse();
    };
    // Native focus changes also fire when Windows switches away from a WebView2 child.
    let disposed = false;
    let hovering = false;
    const outside = outsideClick({
      inspect: async () => {
        if (pickerActive() || hovering) return "focused";
        if (!isTauriEnv()) return document.hasFocus() ? "focused" : "outside";
        if ((vdiOpen || pocketOpen) && await api.vdiPointerHeld().catch(() => false)) return "held";
        return await getCurrentWindow().isFocused().catch(() => document.hasFocus()) ? "focused" : "outside";
      },
      collapse: () => { if (!pickerActive()) collapse(); },
    });
    const onFocus = outside.cancel;
    const onBlur = () => {
      if (!disposed && !pickerActive() && !hovering) outside.start();
    };
    // Sync external drag hover state for both Tauri's handler and the Windows OLE drop overlay.
    const updateDropHover = (inside: boolean, left: boolean) => {
      if (disposed) return;
      if (inside === hovering && !left) return;
      hovering = inside;
      if (vdiOpen) setIncoming(inside);
      if (left) onBlur();
      else outside.cancel();
    };
    // Native Tauri drop events carry the visual state only. Rust checks and queues the full paths once.
    const dropListener = isTauriEnv() && (vdiOpen || pocketOpen) && !popup && !showSettings
      ? getCurrentWindow().onDragDropEvent(({ payload }) => {
          const inside = payload.type === "enter" || payload.type === "over";
          updateDropHover(inside, payload.type === "leave");
        })
      : null;
    // Windows OLE overlay drops bypass Wry's DragDropEvent and emit vdi-drag / pocket-drag directly.
    const overlayDropListener = isTauriEnv() && (vdiOpen || pocketOpen) && !popup && !showSettings
      ? listen<boolean>(vdiOpen ? "vdi-drag" : "pocket-drag", ({ payload }) => {
          updateDropHover(payload, !payload);
        })
      : null;
    const nativeFocus = isTauriEnv()
      ? getCurrentWindow().onFocusChanged(({payload}) => payload ? onFocus() : onBlur())
      : null;
    window.addEventListener("focus", onFocus);
    const events = ["keydown", "pointerdown", "pointermove", "wheel", "input"];
    reset();
    events.forEach((name) => window.addEventListener(name, reset));
    const resume = () => {
      composing = false;
      reset();
    };
    window.addEventListener("compositionend", resume);
    window.addEventListener("compositionstart", pause);
    function pause() {
      composing = true;
      clearTimeout(idle);
    }
    if (!isTauriEnv() && !popup) window.addEventListener("pointerdown", onOutsidePress, true);
    window.addEventListener("blur", onBlur);
    return () => {
      clearTimeout(idle);
      outside.cancel();
      if (dropListener) {
        setIncoming(false);
        void dropListener.then(off => off()).catch(() => {});
      }
      if (overlayDropListener) {
        setIncoming(false);
        void overlayDropListener.then(off => off()).catch(() => {});
      }
      events.forEach((name) => window.removeEventListener(name, reset));
      window.removeEventListener("compositionstart", pause);
      window.removeEventListener("compositionend", resume);
      window.removeEventListener("pointerdown", onOutsidePress, true);
      disposed = true;
      nativeFocus?.then(off => off());
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
    };
  }, [active, preview, capturing, addingQuick, modal, popup, showSettings, editingQuick, vdiOpen, pocketOpen, draft, collapse, updateState.downloading]);

  const unified = useMemo(
    () => {
      if(error) return [];
      const activeCtx = contextEnabled && !query.trim() ? appContext : null;
      const source =
        activeCtx && scope === "quick"
          ? { ...results, quickItems: prioritizeQuickItems(results.quickItems, activeCtx, contextHabits) }
          : results;
      const rows = arrangeResults(source, scope, query, settings.enableClipboard);
      // Hiding is local to the recent list. Explicit searches still include the indexed file.
      const filtered = scope==="all" && !query.trim() ? rows.filter(row=>row.type!=="file"||!hiddenFiles.includes(row.item.path)) : rows;
      return activeCtx && scope === "all" ? prioritizeUnified(filtered, activeCtx, contextHabits) : filtered;
    },
    [results, scope, query, settings.enableClipboard, error, hiddenFiles, contextEnabled, appContext, contextHabits],
  );
  const visibleTags = useMemo(() => [...new Set(results.quickItems.flatMap(item => item.tags))], [results.quickItems]);

  // Reuse the existing title, content and tag search so keyboard navigation follows the same results.
  function searchTag(tag: string) {
    changeScope("quick");
    setQuery(tag);
    inputRef.current?.focus();
  }

  // Expand a matched directory path directly into the search field so users can drill down seamlessly.
  const enterFolder = useCallback((dirPath: string) => {
    const next = folderCompletionPrefix(dirPath);
    setDraft(null);
    setDetail(false);
    setSelectedIdx(0);
    setQuery(next);
    window.requestAnimationFrame(() => {
      const el = inputRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(next.length, next.length);
      }
    });
  }, []);

  const createQuickFromQuery = useCallback(() => {
    const raw = query.trim();
    if (!raw) return;
    const kind: QuickKind = /^https?:\/\//i.test(raw)
      ? "url"
      : /^(?:\d{1,3}\.){3}\d{1,3}(?::\d{1,5})?$/.test(raw)
        ? "ip"
        : "snippet";
    setEditingQuick({
      id: "",
      title: kind === "url" ? "" : raw.slice(0, 24),
      kind,
      value: raw,
      note: "",
      tags: [],
      role: "all",
      pinned: false,
      useCount: 0,
      updatedAt: 0,
    });
  }, [query]);

  const contextHint = useMemo(
    () => (appContext ? describeContextHint(appContext, results.quickItems, contextHabits) : ""),
    [appContext, results.quickItems, contextHabits],
  );
  const lastIndex = useRef<IndexStats | null>(null);
  useEffect(() => {
    const previous = lastIndex.current;
    lastIndex.current = stats;
    if (
      !active ||
      !stats ||
      !previous ||
      pending ||
      modal ||
      draft !== null ||
      (scope !== "files" && scope !== "all")
    )
      return;
    if (
      (previous.indexing && !stats.indexing && selectedIdx === 0 && !detail) ||
      (!unified.length && stats.totalFiles > previous.totalFiles)
    )
      void refreshSearch();
  }, [active, stats, pending, modal, draft, scope, selectedIdx, detail, unified.length, refreshSearch]);
  const home = scope === "all" && !query.trim() && !error;
  const selected = unified[selectedIdx] ?? null;
  const clipSense = useMemo(
    () => (selected?.type === "clipboard" ? detectClipboardSense(selected.item.content) : null),
    [selected],
  );
  const invoice =
    selected?.type === "quick" && selected.item.kind === "invoice" ? selected.item.value : "";
  const fields = invoiceFields(invoice);
  const showOriginal =
    !invoice || fields.length !== invoice.split(/\r?\n/).filter((line) => line.trim()).length;
  const endpoint =
    selected?.type === "quick" && selected.item.kind === "ip"
      ? selected.item.value.match(/^([\w.-]+):(\d{1,5})$/)
      : null;
  useEffect(() => {
    setConfirmId("");
    setDraft(null);
    document.getElementById("result-" + selectedIdx)?.scrollIntoView({ block: "nearest" });
    if (!selected) setDetail(false);
  }, [selected, selectedIdx]);

  useEffect(() => {
    if (launcher.current) launcher.current.inert = modal;
    // Start on the list so Ctrl+V pastes files. Ctrl+K explicitly focuses the filter.
    if (active && !preview && !modal && pocketOpen) {
      document.getElementById("pocket-list")?.focus();
    } else if (active && !preview && !modal && draft === null) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [active, preview, modal, vdiOpen, pocketOpen]);

  // Tab navigation never queues the first (automatically highlighted) result.
  function openVdi() {
    setPocketOpen(false);
    setVdi((prev) => prev ?? []);
    setVdiOpen(true);
    setDetail(false);
  }

  // The file detail action and Ctrl/Command+5 explicitly stage the selected file.
  function sendSelected() {
    if (!vdiOpen && !pocketOpen && selected?.type === "file" && !pending) addFiles([selected.item.path]);
    else openVdi();
  }

  async function copyPart(value: string, label: string, target?: HTMLElement | null) {
    try {
      await api.copyText(value);
      copyFeedback({ label: "已复制" + label, target });
      bumpStats({ actions: 1, savedChars: value.length });
      emitMood("happy", "已复制");
      notify("已复制" + label);
    } catch {
      notify("复制失败，请重试");
    }
  }

  const executePrimary = useCallback(
    async (
      entry: UnifiedResult | null,
      action: "primary" | "copy" = "primary",
      targetEl?: HTMLElement | null,
    ) => {
      try {
        if (!entry || pending) return;
        const rowKey = entry.type + entry.item.id;
        const rowTarget =
          targetEl ??
          (entry === selected ? document.getElementById("result-" + selectedIdx) : null);
        if (entry.type === "quick") {
          const text =
            entry === selected && entry.item.kind === "snippet" && draft !== null
              ? draft
              : entry.item.value;
          if (!text.trim()) return;
          // Explicit copying keeps template placeholders intact instead of opening the fill-in tool.
          if (action === "primary" && entry.item.kind === "snippet" && /\{\{[^{}\n]+\}\}/.test(text)) {
            setTemplate(text);
            setDesk("模板");
            return;
          }

          if (entry.item.kind === "url") {
            await api.openPath(entry.item.value);
            bumpStats({ actions: 1 });
            notify(`已打开：${entry.item.title}`);
          } else {
            await api.copyText(text);
            flashCopiedRow(rowKey);
            copyFeedback({ label: "已复制", target: rowTarget });
            bumpStats({ actions: 1, savedChars: text.length });
            notify(`已复制：${entry.item.title}`);
            if (settings.hideAfterCopy) {
              hideAfterCopyFeedback("已递给你");
            } else {
              emitMood("happy", "已递给你");
            }
          }
          setDraft(null);
          if (appContext && contextEnabled) {
            setContextHabits((prev) => recordContextUsage(appContext.mode, entry.item.kind, prev));
          }
          // Usage accounting must not block copying or opening a link.
          await api.recordQuickUse(entry.item.id).catch(() => {});
          if (!settings.hideAfterCopy || entry.item.kind === "url") refreshSearch();
        } else if (entry.type === "file") {
          if (!isTauriEnv()) return notify("演示文件只用于预览");
          await api.openPath(entry.item.path);
          bumpStats({ actions: 1 });
          notify(`已打开文件：${entry.item.name}`);
        } else {
          await api.copyText(entry.item.content);
          flashCopiedRow(rowKey);
          copyFeedback({ label: "已复制", target: rowTarget });
          bumpStats({ actions: 1, savedChars: entry.item.content.length });
          notify("已复制到剪贴板");
          if (settings.hideAfterCopy) {
            hideAfterCopyFeedback("已复制");
          } else {
            emitMood("happy", "已复制");
          }
        }
      } catch (e) {
        notify("操作失败 · " + String(e));
      }
    },
    [
      hideAfterCopyFeedback,
      flashCopiedRow,
      copyFeedback,
      notify,
      refreshSearch,
      settings.hideAfterCopy,
      pending,
      draft,
      selected,
      selectedIdx,
    ],
  );

  const secondary = useCallback(async () => {
    if (!selected || pending) return;
    if (selected.type === "clipboard") {
      const clip = selected.item;
      setEditingQuick({
        id: "",
        title: clip.kind === "url" ? "" : clip.content.split(/\r?\n/, 1)[0].slice(0, 24),
        kind: clip.kind === "code" ? "command" : clip.kind === "text" ? "snippet" : clip.kind,
        value: clip.content,
        note: "来自剪贴板",
        tags: [],
        role: "all",
        pinned: true,
        useCount: 0,
        updatedAt: 0,
      });
      return;
    }
    try {
      if (selected.type === "file") {
        if (!isTauriEnv()) return notify("演示文件只用于预览");
        await api.revealInFolder(selected.item.path);
        return;
      }
      await api.upsertQuickItem({ ...selected.item, pinned: !selected.item.pinned });
      notify(selected.item.pinned ? "已取消置顶" : "已置顶到常用");
      refreshSearch();
    } catch (e) {
      notify("操作失败 · " + String(e));
    }
  }, [selected, pending, refreshSearch, notify]);
  const secondaryLabel =
    selected?.type === "file"
      ? "定位文件"
      : selected?.type === "clipboard"
        ? "存为常用"
        : selected?.item.pinned
          ? "取消置顶"
          : "置顶";

  // Global keyboard navigation inside launcher
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229 || e.defaultPrevented) return;
      if (!isTauriEnv() && (document.querySelector(".shot") || (e.target instanceof Element && e.target.closest(".shot-pin")))) return;
      if (!isTauriEnv() && e.altKey && e.code === "Space" && !e.repeat) {
        e.preventDefault();
        if (active && !preview) collapse();
        else openPanel();
        return;
      }
      if (!active) return;
      if (moreTools.current?.open && e.key === "Escape") {
        moreTools.current.open = false;
        inputRef.current?.focus();
        return;
      }
      // Return on the disclosure belongs to the menu, never the selected search result.
      if (moreTools.current?.contains(e.target as Node) && e.key === "Enter") return;
      // Batch selection handles Escape and confirmation without firing row actions.
      if (batch) return;
      if (popup || desk) {
        if (e.key==="Escape"){setPopup(undefined);setDesk(undefined);setTemplate("");}
        return;
      }
      if (editingQuick !== undefined || showSettings) {
        if (e.key === "Escape") {
          setEditingQuick(undefined);
          closeSettings();
        }
        return;
      }
      if (e.target instanceof HTMLTextAreaElement) {
        if (e.key === "Escape") inputRef.current?.focus();
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      if (pocketOpen && key === "escape") {
        if (e.defaultPrevented) return;
        if (pocketFilter) setPocketFilter("");
        else setPocketOpen(false);
      } else if (vdiOpen && key === "escape") {
        // Let the panel close its history or folder preview before returning to search.
        return;
      } else if (e.key === "Escape") {
        if (confirmClearClip) {
          setConfirmClearClip(false);
          inputRef.current?.focus();
        } else if (confirmId) {
          setConfirmId("");
          inputRef.current?.focus();
        } else if (detail) closeDetail();
        else if (query) {
          setDraft(null);
          setQuery("");
        } else if (format) changeScope("files");
        else if (filter !== "all") changeScope("all");
        else fold();
      } else if (mod && key === "n") setEditingQuick(null);
      else if (mod && key === ",") setShowSettings(true);
      else if (mod && key === "k") {
        closeDetail();
        inputRef.current?.select();
      } else if (mod && key === "5") sendSelected();
      else if (mod && key === "6") showTool("文件");
      else if (mod && /^[1-4]$/.test(key)) changeScope(scopes[Number(key) - 1][0]);
      else if (vdiOpen || pocketOpen) return;
      else if (
        e.key === "Tab" &&
        !mod &&
        !e.altKey &&
        !e.shiftKey &&
        selected?.type === "file" &&
        selected.item.ext === "dir"
      ) {
        enterFolder(selected.item.path);
      } else if (mod && key === "d") {
        if (!e.repeat) void secondary();
      } else if (
        e.altKey &&
        !mod &&
        !e.shiftKey &&
        /^Digit[1-9]$/.test(e.code) &&
        !detail &&
        !(e.target instanceof HTMLSelectElement)
      ) {
        const item = unified[Number(e.code.slice(-1)) - 1];
        if (!item) return;
        if (!e.repeat) void executePrimary(item);
      } else if (((mod && key === "enter") || key === "f1") && selected && narrow) {
        if (detail) closeDetail();
        else setDetail(true);
      } else if (e.target instanceof HTMLButtonElement || e.target instanceof HTMLSelectElement) return;
      else if (key === "enter" && vdiQuery && !e.repeat && !selected) openVdi();
      else if (key === "arrowdown" || key === "arrowup") {
        setSelectedIdx((i) =>
          Math.max(0, Math.min(unified.length - 1, i + (key === "arrowdown" ? 1 : -1))),
        );
      } else if (key === "enter" && !e.repeat) executePrimary(selected);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    active,
    preview,
    vdiOpen,
    pocketOpen, pocketFilter,
    collapse, fold,
    vdiQuery,
    format,
    scope, vdiSelected,
    selectedIdx,
    pending,
    editingQuick,
    showSettings, closeSettings,
    batch, popup, desk,
    unified,
    secondary,
    selected,
    executePrimary,
    query,
    detail,
    filter,
    narrow,
    confirmId,
    confirmClearClip,
    enterFolder,
  ]);

  const handleSaveQuick = async (item: QuickItem) => {
    await api.upsertQuickItem(item);
    notify(item.id ? "常用内容已更新" : "已存到常用");
    refreshSearch();
    refreshStats();
  };

  const handleDeleteQuick = async (id: string) => {
    try {
      await api.deleteQuickItem(id);
    } catch (e) {
      notify("删除失败 · " + String(e));
      return;
    }
    notify("已删除常用内容");
    refreshSearch();
    refreshStats();
  };

  // Match the quick-item delete confirmation so adjacent icon buttons are safe to click.
  async function changeClipboard(id: string, action: "pin" | "delete") {
    if (changingClip) return;
    if (action === "delete" && confirmId !== id) {
      setConfirmId(id);
      return;
    }
    setChangingClip(true);
    setConfirmId("");
    try {
      if (action === "pin") await api.togglePinClipboard(id);
      else {
        await api.deleteClipboardEntry(id);
        notify("已删除该条剪贴板记录");
        refreshStats();
      }
      refreshSearch();
    } catch (e) {
      notify(String(e));
    } finally {
      setChangingClip(false);
    }
  }

  async function clearUnpinnedClips() {
    if (changingClip) return;
    setChangingClip(true);
    setConfirmClearClip(false);
    try {
      await api.clearClipboardHistory();
      notify("已清空未置顶剪贴板记录");
      refreshSearch();
      refreshStats();
    } catch (e) {
      notify("清空失败 · " + String(e));
    } finally {
      setChangingClip(false);
    }
  }

  const hasUnpinnedClips = useMemo(
    () => results.clipboard.some((item) => !item.pinned),
    [results.clipboard],
  );
  const summonLabel = formatSummonKey(settings.shortcut);

  if (!active && !modal && draft === null && vdi === null)
    return isTauriEnv() ? null : <Island onPocket={openPocket} onFiles={stashInPanel} onRemove={remove} onOpen={openPanel} previewPaths={basket} previewFolders={folders} />;

  const searchText = pocketOpen ? pocketFilter : vdiOpen ? fileFilter : query;
  // Leave room for the separate exit action, even with an update button on screen.
  const compactHint = pocketOpen || vdiOpen ? "筛选" : "搜索";
  // Filtering local names must not trigger a global search or change the previous tab's query.
  function changeSearch(text: string) {
    cancelPendingCopyHide();
    if (pocketOpen) setPocketFilter(text);
    else if (vdiOpen) setFileFilter(text);
    else {
      setDraft(null);
      if (text.trim() && clipTab === "images") setClipTab("text");
      setQuery(text);
    }
  }

  async function startInvoiceQueue(values: string[]) {
    if (!values.length) return;
    if (!isTauriEnv()) {
      notify("F8 顺序填入仅在桌面版可用");
      return;
    }
    try {
      await invoke("paste_queue", { values, skip: false });
      notify(`已开启 F8 顺序填入（共 ${values.length} 项）：切到表单按 F8 逐项粘贴`);
      collapse();
    } catch (e) {
      notify("无法开启顺序填入 · " + String(e));
    }
  }

  return (
    <>
      {!active && !isTauriEnv() && <Island onPocket={openPocket} onFiles={stashInPanel} onRemove={remove} onOpen={openPanel} previewPaths={basket} previewFolders={folders} />}
      <div hidden={!active} className="frame" data-win={desktop && /Win/i.test(navigator.platform)} data-wide={wide} data-companion={dock.shape}>
        <div ref={launcher} className="launcher" data-detail={!pocketOpen && !vdiOpen && detail && narrow}
          // The desktop receives paths through Tauri. Only the browser preview handles DOM files.
          onDragOver={(e) => {
            if (!isTauriEnv() && e.dataTransfer.types.includes("Files") && overPocket(e.clientX, e.clientY, false)) {
              e.preventDefault();
            }
          }}
          onDrop={(e) => {
            if (isTauriEnv() || e.defaultPrevented || !overPocket(e.clientX, e.clientY, false)) return;
            e.preventDefault();
            const { paths, folders } = previewDrop(e.dataTransfer);
            if (paths.length) stashInPanel(paths, folders);
          }}
          onPointerDownCapture={activatePreview} onWheelCapture={activatePreview}
          onKeyDownCapture={activatePreview} onInputCapture={activatePreview}>
          <header data-tauri-drag-region>
            <div className="brand" data-copy-face data-pocket-drop data-tauri-drag-region
              role="img" aria-label={dockShapes[dock.shape].name} title="拖动窗口 · 拖文件或文件夹到这里暂存">
              <CompanionFace shape={dock.shape} pixel={{
                ...dock.pixel,
                panel: pocketOpen ? "pocket" : vdiOpen ? (delivering ? "delivery" : "vdi") : scope,
                busy: delivering || (!pocketOpen && !vdiOpen && pending),
              }}
                loaded={basket.length > 0} paused={!active || modal} />
            </div>
            <div className="searchbar glass-search">
              {arcade ? <PixelIcon name="search" /> : <Search size={18} aria-hidden="true" />}
              <input
                ref={inputRef}
                autoFocus={active && !preview}
                value={searchText}
                onChange={(e) => changeSearch(e.target.value)}
                role={pocketOpen || vdiOpen ? "searchbox" : "combobox"}
                aria-label={pocketOpen ? "筛选口袋文件" : vdiOpen ? "筛选本机文件" : "搜索"}
                aria-controls={pocketOpen ? "pocket-list" : vdiOpen ? "vdi-source-list" : "results"}
                aria-expanded={pocketOpen || vdiOpen ? undefined : !!selected}
                aria-activedescendant={!pocketOpen && !vdiOpen && selected ? "result-" + selectedIdx : undefined}
                placeholder={
                  desktop && narrow ? compactHint :
                  pocketOpen ? "筛选口袋文件" : vdiOpen ? "筛选左右两侧文件" :
                  scope === "all"
                    ? "搜索文件、常用和剪贴板"
                    : scope === "quick"
                      ? "搜名称、内容、标签或拼音"
                      : scope === "files"
                        ? "搜文件名、路径、文档正文或截图文字"
                        : "搜索复制过的内容"
                }
              />
              {searchText ? (
                <button
                  aria-label="清空搜索"
                  title="清空搜索 (Esc)"
                  onClick={() => {
                    changeSearch("");
                    inputRef.current?.focus();
                  }}
                >
                  <X size={16} />
                </button>
              ) : (
                <kbd>{modifier}K</kbd>
              )}
            </div>

            <div className="tools">
              <button
                className="capture"
                onClick={() => capture(false, true)}
                title={`点击截图 · 保留当前画面按 (${labelKey(shotKeys.keys.capture)}) · 框选识字 (${labelKey(shotKeys.keys.quick)})`}
                aria-label="区域截图"
              >
                <Scissors size={17} />
                <span>截图</span>
              </button>
              <button
                className="record-trigger"
                onClick={() => void startRecording()}
                title="区域或全屏屏幕录制（支持 MP4 与 GIF）"
                aria-label="屏幕录制"
              >
                <Video size={16} />
                <span>录屏</span>
              </button>
              <button
                className="add"
                onClick={() => setEditingQuick(null)}
                title={`添加常用内容 (${modifier}N)`}
                aria-label="新增速查"
              >
                {arcade ? <PixelIcon name="add" /> : <Plus size={16} />}
                <span>新增</span>
              </button>
              <button
                className="update-trigger"
                data-available={updateState.available}
                data-checking={updateState.checking}
                disabled={updateState.checking}
                onClick={() => {
                  if (updateState.available || updateState.downloading) openUpdates();
                  else void handleCheckUpdate(false);
                }}
                title={
                  updateState.downloading
                    ? `正在下载更新 ${updateState.progress ?? 0}%`
                    : updateState.checking
                      ? "正在检查更新…"
                      : updateState.available && updateState.version
                        ? `发现新版本 v${updateState.version} · 点击查看并更新`
                        : "检查更新"
                }
                aria-label={
                  updateState.available
                    ? "查看可用更新"
                    : updateState.checking
                      ? "正在检查更新"
                      : "检查更新"
                }
              >
                {updateState.checking ? (
                  <RefreshCw size={15} className="animate-spin" aria-hidden="true" />
                ) : (
                  <CloudDownload size={16} aria-hidden="true" />
                )}
                {updateState.available && <i className="update-dot" aria-hidden="true" />}
              </button>
              {(isTauriEnv() || !smallScreen) && (
                <button
                  onClick={resize}
                  title={narrow ? "展开双栏" : "切换到紧凑窗口"}
                  aria-label="切换窗口大小"
                >
                  {narrow ? <Maximize2 size={15} /> : <Minimize2 size={15} />}
                </button>
              )}
              <details ref={moreTools} className="more-tools">
                <summary aria-label="更多工具" title="更多工具"><Ellipsis size={17}/></summary>
                <div onClick={() => { if (moreTools.current) moreTools.current.open = false; }}>
                  <button onClick={() => setDesk("便笺")}><LayoutGrid size={15}/>工具箱</button>
                  <button onClick={() => void openReplay()} title="需先在工具箱的隐私设置开启"><Rewind size={15}/>30 秒回看</button>
                  {desktop && (
                    <>
                      <hr />
                      <button className="quit-app" title="退出手边（停止后台运行）" onClick={requestExit}>
                        <Power size={15} aria-hidden="true" />退出手边
                      </button>
                    </>
                  )}
                </div>
              </details>
              <button
                onClick={() => setShowSettings(true)}
                title={`偏好设置 (${modifier},)`}
                aria-label="偏好设置"
              >
                <Settings size={16} />
              </button>
              <button className="dock-close" onClick={fold} title="收起到悬浮入口 (Esc)" aria-label="收起">
                <span>收起</span> <ChevronsRight size={16} aria-hidden="true" className={{left:"rotate-180",right:"",top:"-rotate-90",bottom:"rotate-90",free:""}[side]} />
              </button>
            </div>
          </header>
          {banner && !updateState.downloading && (
            <div className="update-banner" role="status">
              <span className="update-symbol" aria-hidden="true"><Rocket size={18} /></span>
              <strong>发现新版本</strong>
              <span className="update-version" title={`v${banner}`}>v{banner}</span>
              <button className="update-details" onClick={openUpdates} aria-label="查看更新内容">
                查看更新<span>内容</span><ArrowRight size={15} aria-hidden="true" />
              </button>
              <button className="update-dismiss" aria-label="稍后提醒" title="本次运行不再提醒此版本" onClick={() => dismiss(banner)}>
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          )}
          <nav aria-label="搜索范围">
            {scopes.map(([key, label], i) => (
              <button
                key={key}
                aria-pressed={!pocketOpen && !vdiOpen && scope === key}
                title={`${key === "all" ? (query ? "全部结果" : "最近访问") : label} (${modifier}${i + 1})`}
                onClick={() => changeScope(key)}
              >
                <span className="scope-icon" aria-hidden="true">
                  {key === "all" ? (query ? <Search size={15} /> : <History size={15} />)
                    : key === "quick" ? <Bookmark size={15} />
                    : key === "files" ? <FolderOpen size={15} /> : <Clipboard size={15} />}
                </span>
                {key === "all" ? (query ? "全部" : "最近") : label}
              </button>
            ))}
            <button
              className="vdi-entry"
              aria-pressed={vdiOpen}
              data-pending={vdiPending > 0}
              data-boost={Boolean(contextEnabled && appContext?.highlightVdi)}
              title={`VDI 单向投递 (${modifier}5)${vdiPending ? " · 待投递 " + vdiPending + " 个" : ""}`}
              onClick={openVdi}
            >
              <Send size={13} />
              VDI<span className="vdi-suffix">投递</span>
            </button>
            <button className="pocket-entry" data-pocket-drop title={"灵宠随手口袋 · " + modifier + "6"}
              aria-label="灵宠随手口袋" aria-pressed={pocketOpen} onClick={openPocket}>
              <Briefcase size={14} />
              <span><span className="pocket-prefix">随手</span>口袋</span>
              {basket.length > 0 && <b>{basket.length}</b>}
            </button>
            {!pocketOpen && !vdiOpen && (scope === "all" || scope === "files") && (
              <select
                aria-label="文件格式"
                title="按文件格式筛选"
                className="format"
                data-applied={!!format}
                value={format}
                onChange={(e) => {
                  changeScope("files");
                  setFormat(e.target.value);
                }}
              >
                <option value="">{scope === "all" ? "格式" : "全部格式"}</option>
                <optgroup label="常用格式">
                  <option value="pdf">PDF</option>
                  <option value="docx">Word</option>
                  <option value="pptx">PPT</option>
                  {fileGroups.map(([label, types]) => (
                    <option key={types} value={types}>
                      {label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="已索引扩展名">
                  {Array.from(
                    new Set([
                      ...(stats?.fileExtensions ?? []),
                      ...(format && !format.includes(",") ? [format] : []),
                    ]),
                  )
                    .filter((ext) => !["pdf", "docx", "pptx"].includes(ext))
                    .map((ext) => (
                      <option key={ext} value={ext}>
                        {ext.toUpperCase()}
                      </option>
                    ))}
                </optgroup>
              </select>
            )}
            {pocketOpen ? (
              <span className="vdi-hint">仅暂存 · 保留原件</span>
            ) : vdiOpen ? (
              <span className="vdi-hint">{isTauriEnv() ? "单向复制 · 保留原件" : "演示模式 · 仅模拟文件名"}</span>
            ) : scope === "quick" ? (
              <select
                aria-label="速查类型"
                value={filter}
                onChange={(e) => {
                  setDraft(null);
                  setFilter(e.target.value as typeof filter);
                  closeDetail();
                }}
              >
                <option value="all">全部类型</option>
                {Object.entries(kindNames).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            ) : scope === "clipboard" ? (
              confirmClearClip ? (
                <span className="nav-clear-confirm">
                  <button
                    className="nav-clear-danger"
                    disabled={changingClip}
                    onClick={() => void clearUnpinnedClips()}
                  >
                    确认清空
                  </button>
                  <button onClick={() => setConfirmClearClip(false)}>取消</button>
                </span>
              ) : (
                <button
                  className="nav-clear-clip"
                  disabled={!hasUnpinnedClips || changingClip}
                  title="清空未置顶剪贴板记录（保留已置顶）"
                  onClick={() => setConfirmClearClip(true)}
                >
                  <Trash2 size={13} />
                  <span>清空未置顶</span>
                </button>
              )
            ) : (
              <button
                className="refresh"
                title="刷新本地文件索引"
                aria-label="刷新本地文件索引"
                onClick={async () => {
                  try {
                    await api.triggerReindex();
                    notify("正在刷新本地索引");
                    refreshStats();
                    refreshSearch();
                  } catch (e) {
                    notify(String(e));
                  }
                }}
              >
                <RefreshCw size={13} className={stats?.indexing ? "animate-spin" : ""} />
                {stats?.indexing && <span>索引中</span>}
              </button>
            )}
          </nav>
          {appContext && !pocketOpen && !vdiOpen && !desk && !query.trim() && (scope === "all" || scope === "quick") && (
            <div className="context-strip">
              <Sparkles size={13} />
              <span>
                当前：{appContext.appName} · <strong>{appContext.label}</strong>
                {contextEnabled ? `（${contextHint}）` : "（已暂停排序）"}
              </span>
              <button onClick={toggleContextSort}>{contextEnabled ? "暂停" : "开启"}</button>
            </div>
          )}
          {scope === "quick" && !pocketOpen && !vdiOpen && !query.trim() && visibleTags.length > 0 && (
            <div className="quick-tag-bar" aria-label="按标签查找">
              <span>标签</span><QuickTags tags={visibleTags} onSelect={searchTag}/>
            </div>
          )}
          {scope === "clipboard" && !pocketOpen && !vdiOpen && (
            <div className="clip-subtabs" role="group" aria-label="剪贴板内容类型">
              <button
                type="button"
                aria-pressed={clipTab === "text"}
                onClick={() => setClipTab("text")}
              >
                <Clipboard size={13} />
                文本记录
              </button>
              <button
                type="button"
                aria-pressed={clipTab === "images"}
                onClick={() => setClipTab("images")}
              >
                <ImageIcon size={13} />
                图片历史
                {clipImageCount > 0 && <b>{clipImageCount}</b>}
              </button>
            </div>
          )}
          {vdi !== null && (
            <VdiPanel
              shape={dock.shape}
              files={vdi}
              visible={vdiOpen}
              interactive={active && vdiOpen && !modal}
              incoming={incoming}
              filter={fileFilter}
              clearFilter={() => setFileFilter("")}
              pendingChanged={setVdiPending}
              onBusyChange={setDelivering}
              addFiles={addFiles}
              stash={stashInPanel}
              editQueue={edit => setVdi(prev => prev && edit(prev))}
              directory={settings.vdiDropDir}
              recent={settings.vdiRecentDirs}
              onBack={() => setVdiOpen(false)}
              saveDirectory={async (path) => {
                const latest = isTauriEnv() ? await api.getSettings() : settings;
                const next = withVdiHistory({ ...latest, vdiDropDir: path }, latest.vdiDropDir);
                await api.saveSettings(next);
                setSettings(next);
              }}
            />
          )}
          {pocketOpen && (
            <PocketPanel shape={dock.shape} onCopied={copyFeedback} paths={basket} folders={folders} filter={pocketFilter} clearFilter={() => setPocketFilter("")}
              stash={stash} removePaths={removePaths} pocketLimit={pocketLimit} onChangePocketLimit={updatePocketLimit}
              send={addFiles} restore={() => { localStorage.removeItem("hidden-recent"); setHiddenFiles([]); }} />
          )}
          {!pocketOpen && !vdiOpen && scope === "clipboard" && clipTab === "images" && (
            <ClipboardImages
              notify={notify}
              onCopied={copyFeedback}
              onCountChange={setClipImageCount}
              onToggleImages={(enabled) => {
                try {
                  localStorage.setItem("at-hand-clip-images", enabled ? "1" : "0");
                } catch {
                  /* Ignore storage errors. */
                }
              }}
            />
          )}
          {!pocketOpen && !vdiOpen && !(scope === "clipboard" && clipTab === "images") && <>
          {vdiQuery && selected && (
            <button className="vdi-shortcut" onClick={openVdi}>
              <Send size={14} />
              VDI 投递 · 选择文件和导入目录 <kbd>{modifier}5</kbd>
            </button>
          )}
          <main aria-busy={pending} className={selected ? "" : "no-result"}>
            <ResultList
              arcade={arcade}
              entries={unified}
              query={query}
              enterFolder={enterFolder}
              createFromQuery={
                query.trim() && !error && !vdiQuery && (scope === "all" || scope === "quick")
                  ? createQuickFromQuery
                  : undefined
              }
              searchTag={searchTag}
              context={(entry,i,x,y)=>{
                if(pending || changingClip || draft!==null) return;
                setSelectedIdx(i);
                setConfirmId("");
                setPopup({entry,x,y});
              }}
              pending={pending}
              searching={!!query.trim()}
              home={home}
              configure={() => setShowSettings(true)}
              index={selectedIdx}
              select={(i) => {
                setSelectedIdx(i);
                inputRef.current?.focus();
              }}
              execute={executePrimary}
              copiedKey={copiedKey}
              copy={(entry, targetEl) => {
                // Use the clicked row's full value, regardless of selection or truncated display.
                if (pending) return;
                const rowKey = entry.type + entry.item.id;
                if (entry.type === "file") {
                  flashCopiedRow(rowKey);
                  void copyPart(entry.item.path, "文件路径", targetEl);
                } else if (entry.type === "quick" && entry.item.kind === "url") {
                  flashCopiedRow(rowKey);
                  void copyPart(entry.item.value, "链接", targetEl);
                } else {
                  void executePrimary(entry, "copy", targetEl);
                }
              }}
              empty={
                vdiQuery
                  ? "将本地文件复制到授权导入目录"
                  : error
                    ? "暂时无法搜索"
                    : query
                      ? format
                        ? "所选格式中没有匹配的文件"
                        : "没有匹配的结果"
                      : scope === "files"
                        ? format
                          ? "索引中没有这种格式的文件"
                          : "还没有索引文件"
                        : scope === "clipboard"
                          ? settings.enableClipboard
                            ? "暂无剪贴板记录"
                            : "剪贴板记录已关闭"
                          : home
                            ? stats?.indexing
                              ? "正在整理本地文件"
                              : "把常用的东西放在手边"
                            : "还没有常用内容"
              }
              resetLabel={
                vdiQuery
                  ? "打开 VDI 投递 ↵"
                  : error
                    ? "重新搜索"
                    : format
                      ? "查看全部格式"
                      : query
                        ? "清空搜索"
                        : scope === "files" || scope === "clipboard"
                          ? "打开偏好设置"
                          : "添加常用内容"
              }
              reset={() => {
                if (vdiQuery) openVdi();
                else if (error) refreshSearch();
                else if (format) changeScope("files");
                else if (query) {
                  setQuery("");
                  changeScope("all");
                } else if (scope === "files" || scope === "clipboard") setShowSettings(true);
                else setEditingQuick(null);
              }}
            />
            {selected && (!narrow || detail) && (
              <aside key={selected.type + selected.item.id} className="detail">
                <button className="back" onClick={closeDetail}>
                  <ChevronLeft size={15} /> 返回结果
                </button>
                {selected.type === "quick" ? (
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-950">{selected.item.title}</div>
                        <div className="text-[11px] text-slate-600 mt-0.5">
                          已用 {selected.item.useCount} 次
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          onClick={() => setEditingQuick(selected.item)}
                          title="编辑"
                          className="detail-icon-btn"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() =>
                            confirmId === selected.item.id
                              ? handleDeleteQuick(selected.item.id)
                              : setConfirmId(selected.item.id)
                          }
                          title="删除"
                          className="detail-icon-btn detail-icon-danger"
                        >
                          {confirmId === selected.item.id ? (
                            "确认删除"
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>

                    {selected.item.kind === "snippet" ? (
                      <div className="space-y-2">
                        <label className="text-xs text-slate-600" htmlFor="reply">
                          临时改写，不修改原话术
                        </label>
                        <textarea
                          id="reply"
                          className="w-full bg-white/85 rounded-lg p-3 select-text"
                          rows={4}
                          value={draft ?? selected.item.value}
                          onChange={(e) =>
                            setDraft(e.target.value === selected.item.value ? null : e.target.value)
                          }
                        />
                        {draft !== null && (
                          <button className="field" onClick={() => setDraft(null)}>
                            恢复原文
                          </button>
                        )}
                      </div>
                    ) : (
                      showOriginal && (
                        <div className="p-3 rounded-xl bg-white/85 border border-slate-300/60 font-mono text-xs text-accent whitespace-pre-wrap break-all select-text">
                          {selected.item.value}
                        </div>
                      )
                    )}
                    {endpoint && (
                      <div className="flex gap-2">
                        <button className="field" onClick={(e) => copyPart(endpoint[1], "主机地址", e.currentTarget)}>
                          <Copy size={13} /> 只复制主机
                        </button>
                        <button className="field" onClick={(e) => copyPart(endpoint[2], "端口", e.currentTarget)}>
                          <Copy size={13} /> 只复制端口
                        </button>
                      </div>
                    )}
                    {fields.length >= 2 && (
                      <button
                        type="button"
                        className="field field-f8"
                        title="按字段顺序进入 F8 逐项粘贴队列，切回网页/开票表单连按 Tab + F8 快速填完"
                        onClick={() => void startInvoiceQueue(fields.map((f) => f.value))}
                      >
                        <ListOrdered size={14} />
                        <strong>顺序填入表单 (F8) · {fields.length} 项</strong>
                      </button>
                    )}
                    {fields.map((field, i) => (
                      <button
                        key={i}
                        className="field"
                        title={field.value}
                        onClick={(e) => copyPart(field.value, field.name, e.currentTarget)}
                      >
                        <span>{field.name}</span>
                        <strong>{field.value}</strong>
                        <Copy size={13} />
                      </button>
                    ))}
                    {selected.item.note && (
                      <p className="text-xs text-slate-600 leading-relaxed">{selected.item.note}</p>
                    )}

                    {selected.item.tags.length > 0 && <QuickTags tags={selected.item.tags} onSelect={searchTag}/>}

                    {selected.item.kind === "url" && (
                      <button className="field" onClick={(e) => copyPart(selected.item.value, "链接", e.currentTarget)}>
                        <Copy size={14} /> 仅复制链接
                      </button>
                    )}
                  </div>
                ) : selected.type === "file" ? (
                  <div className="space-y-3">
                    <div>
                      <div className="text-sm font-semibold text-slate-950 break-all">
                        {selected.item.name}
                      </div>
                      <div className="text-[11px] text-slate-600 mt-1 font-mono break-all">
                        {selected.item.path}
                      </div>
                      <div className="flex items-center gap-2 text-[11px] text-slate-600 mt-1">
                        <span>{selected.item.ext === "dir" ? "文件夹" : formatBytes(selected.item.size)}</span>
                        <span>·</span>
                        <span>{formatTime(selected.item.modifiedAt)}</span>
                        {selected.item.ocrUsed && (
                          <span className="text-violet-700">· 离线 OCR 提取</span>
                        )}
                      </div>
                    </div>

                    {query.trim() && selected.item.matchedLines && selected.item.matchedLines.length > 0 && (
                      <div className="doc-hits">
                        <div className="doc-hits-head">
                          <span>命中内容（{selected.item.matchedLines.length} 处 · 点击整行复制）</span>
                        </div>
                        <div className="doc-hits-list">
                          {selected.item.matchedLines.map((hit) => (
                            <button
                              key={hit.line + ":" + hit.text}
                              type="button"
                              className="doc-hit-row"
                              title="点击复制这行命中内容"
                              onClick={(e) => void copyPart(hit.text, "命中内容", e.currentTarget)}
                            >
                              <span className="doc-hit-line">L{hit.line}</span>
                              <span className="doc-hit-text">
                                <HighlightInline text={hit.text} query={query} />
                              </span>
                              <Copy size={13} />
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="p-3 rounded-xl bg-white/85 border border-slate-300/60 text-xs text-slate-700 max-h-48 overflow-y-auto whitespace-pre-wrap leading-relaxed select-text">
                      {selected.item.contentPreview ? (
                        <HighlightInline text={selected.item.contentPreview} query={query} />
                      ) : (
                        "（该文件暂未提取到纯文本内容）"
                      )}
                    </div>

                    <div className="detail-actions">
                      <div className="detail-actions-row">
                        <button
                          onClick={() => api.revealInFolder(selected.item.path)}
                          className="detail-action"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                          定位文件夹
                        </button>
                        <button
                          onClick={async (e) => {
                            await copyPart(selected.item.path, "文件路径", e.currentTarget);
                          }}
                          className="detail-action"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          复制路径
                        </button>
                      </div>
                      {selected.item.ext === "dir" ? (
                        <button
                          onClick={() => void stashInPanel([selected.item.path], [selected.item.path])}
                          className="detail-action detail-action-primary"
                        >
                          <Briefcase className="w-3.5 h-3.5" />
                          放入随手口袋
                        </button>
                      ) : (
                        <button
                          onClick={sendSelected}
                          className="detail-action detail-action-primary"
                        >
                          <Send className="w-3.5 h-3.5" />
                          VDI 投递
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="clip-preview">
                    <div className="flex items-center gap-2">
                      <span className="type-icon clip"><Clipboard size={17} /></span>
                      <div className="flex-1">
                        <h3 className="text-sm font-semibold">{clipboardLabels[selected.item.kind]}</h3>
                        <p className="text-xs text-slate-500">复制于 {formatTime(selected.item.createdAt)}</p>
                      </div>
                      <button
                        aria-label={selected.item.pinned ? "取消置顶" : "置顶该条"}
                        title={selected.item.pinned ? "取消置顶" : "置顶该条"}
                        aria-pressed={selected.item.pinned}
                        disabled={changingClip}
                        onClick={() => changeClipboard(selected.item.id, "pin")}
                      >
                        {selected.item.pinned ? <PinOff size={16} /> : <Pin size={16} />}
                      </button>
                      <button
                        className="clip-delete"
                        title="删除此条记录"
                        aria-label={confirmId === selected.item.id ? "确认删除" : "删除此条记录"}
                        disabled={changingClip}
                        onClick={() => changeClipboard(selected.item.id, "delete")}
                      >
                        {confirmId === selected.item.id ? "确认删除" : <Trash2 size={16} />}
                      </button>
                    </div>
                    {clipSense && (
                      <div className="sense-inline-card">
                        <div className="min-w-0 flex-1">
                          <div className="sense-inline-head">
                            <Sparkles size={13} />
                            <span>{clipSense.badge}</span>
                            <strong>{clipSense.title}</strong>
                          </div>
                          <div className="sense-inline-preview truncate" title={clipSense.preview}>
                            {clipSense.preview}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="sense-inline-btn"
                          onClick={(e) => void copyPart(clipSense.output, clipSense.badge, e.currentTarget)}
                        >
                          {clipSense.actionLabel}
                        </button>
                      </div>
                    )}
                    <AddressCopies text={selected.item.content} copy={copyPart} />
                    <div className={selected.item.kind === "code" ? "clip-content font-mono" : "clip-content"}>
                      {selected.item.content}
                    </div>
                  </div>
                )}
              </aside>
            )}
          </main>
          <footer>
            {selected && (
              <button
                aria-label={secondaryLabel}
                className="secondary"
                onClick={secondary}
                disabled={pending}
                title={secondaryLabel + " · " + modifier + "D"}
              >
                {selected.type === "file" ? (
                  <FolderOpen size={14} />
                ) : (
                  <Bookmark
                    size={14}
                    fill={selected.type === "quick" && selected.item.pinned ? "currentColor" : "none"}
                  />
                )}
                {secondaryLabel}
                <kbd>{modifier}D</kbd>
              </button>
            )}
            {selected && (scope === "quick" || scope === "clipboard") && (
              <button
                className="secondary batch-open"
                title={draft !== null ? "请先结束临时改写" : "多选 · 合并复制、对比、顺序粘贴或删除"}
                disabled={pending || changingClip || draft !== null}
                onClick={() => {
                  // Capture the displayed results, not later arrivals or another scope's matches.
                  setConfirmId("");
                  const entries = unified.filter((entry): entry is Batch["entries"][number] => entry.type === scope);
                  setBatch({ scope, entries });
                }}
              >
                <ListChecks size={15} /> 多选
              </button>
            )}
            {selected && arcade && (
              <span className="copy-meter" aria-hidden="true">
                <PixelIcon name="heart" /><i /><i /><i /><i /><i />
              </span>
            )}
            {selected?.type === "file" && selected.item.ext === "dir" && (
              <span className="legend">
                <kbd>Tab</kbd> 展开目录
              </span>
            )}
            <span className="legend">
              <kbd>↑ ↓</kbd> 选择
            </span>
            <span className="legend">
              <kbd>Esc</kbd>
              {confirmClearClip ? "取消清空" : confirmId ? "取消删除" : query ? "清空" : format || filter !== "all" ? "取消筛选" : "收起"}
            </span>
            {!selected && !isSummonDisabled(settings.shortcut) && (
              <span>
                <kbd>{summonLabel}</kbd> 呼出手边
              </span>
            )}
            {selected && (
              <>
                {narrow && (
                  <button className="preview" onClick={() => (detail ? closeDetail() : setDetail(true))}>
                    {detail ? "返回列表" : "查看详情"} <kbd>{modifier}↵</kbd>
                  </button>
                )}
                <button
                  className="action primary-glass"
                  disabled={pending || draft?.trim() === ""}
                  onClick={() => executePrimary(selected)}
                >
                  {draft !== null ? "复制改写内容" : primaryLabel(selected)} {arcade ? <PixelIcon name="enter" /> : <CornerDownLeft size={14} />}
                </button>
              </>
            )}
          </footer>
          </>}
        </div>
        {toast && (
          <div
            key={toast}
            className="toast"
            data-kind={toast.startsWith("已复制") ? "copy" : undefined}
            role="status"
          >
            {toast.startsWith("已复制") && <Check size={14} className="toast-check" aria-hidden="true" />}
            <span>{toast}</span>
          </div>
        )}
        {popup && (
          <RecordMenu
            target={popup}
            cancel={() => setPopup(undefined)}
            finish={(action: RecordAction) => {
              const { entry } = popup;
              setPopup(undefined);
              if (action === "open") {
                void executePrimary(entry);
                return;
              }
              if (action === "reveal" && entry.type === "file") {
                if (!isTauriEnv()) notify("演示文件只用于预览");
                else void api.revealInFolder(entry.item.path).catch((e) => notify("操作失败 · " + String(e)));
                return;
              }
              if (action === "copy" && entry.type === "file") {
                void copyPart(entry.item.path, "文件完整路径");
                return;
              }
              if (action === "copyUrl" && entry.type === "quick") {
                void copyPart(entry.item.value, "链接");
                return;
              }
              if (action === "basket" && entry.type === "file") {
                const dirs = entry.item.ext === "dir" ? [entry.item.path] : [];
                void stashInPanel([entry.item.path], dirs);
                return;
              }
              if (action === "vdi" && entry.type === "file" && entry.item.ext !== "dir") {
                addFiles([entry.item.path]);
                return;
              }
              if (action === "edit" && entry.type === "quick") {
                setEditingQuick(entry.item);
                return;
              }
              if (action === "pin") {
                if (entry.type === "quick") {
                  void api
                    .upsertQuickItem({ ...entry.item, pinned: !entry.item.pinned })
                    .then(() => {
                      notify(entry.item.pinned ? "已取消置顶" : "已置顶到常用");
                      refreshSearch();
                    })
                    .catch((e) => notify("操作失败 · " + String(e)));
                } else if (entry.type === "clipboard") {
                  void changeClipboard(entry.item.id, "pin");
                }
                return;
              }
              if (action === "saveQuick" && entry.type === "clipboard") {
                const clip = entry.item;
                setEditingQuick({
                  id: "",
                  title: clip.kind === "url" ? "" : clip.content.split(/\r?\n/, 1)[0].slice(0, 24),
                  kind: clip.kind === "code" ? "command" : clip.kind === "text" ? "snippet" : clip.kind,
                  value: clip.content,
                  note: "来自剪贴板",
                  tags: [],
                  role: "all",
                  pinned: true,
                  useCount: 0,
                  updatedAt: 0,
                });
                return;
              }
              if (action === "hide" && entry.type === "file") {
                const list = Array.from(new Set([entry.item.path, ...hiddenFiles])).slice(0, 500);
                localStorage.setItem("hidden-recent", JSON.stringify(list));
                setHiddenFiles(list);
                notify("已从最近移除，原文件保留");
                setSelectedIdx(0);
                closeDetail();
                return;
              }
              if (action === "delete") {
                notify("已删除记录");
                void refreshSearch();
                void refreshStats();
                setSelectedIdx(0);
                closeDetail();
              }
            }}
          />
        )}
        {desk && <Workbench intake={intake} screenshot={() => capture(false, true)} start={desk} change={showTool} template={template}
          send={paths => { setDesk(undefined); setTemplate(""); addFiles(paths); }}
          close={()=>{setDesk(undefined);setTemplate("");void refreshSearch();void refreshStats();}}/>}
        {batch && (
          <BatchDelete
            batch={batch}
            queued={()=>{setBatch(null);collapse();}}
            onClose={() => setBatch(null)}
            onDeleted={count => {
              setBatch(null);
              setSelectedIdx(0);
              closeDetail();
              notify(count ? "已删除 " + count + " 条记录" : "选中的记录已不存在");
              void refreshSearch();
              void refreshStats();
            }}
          />
        )}
        {recordedAsset && (
          <RecordPreview
            asset={recordedAsset}
            onClose={() => setRecordedAsset(null)}
            notify={notify}
            onAddPocket={async (path) => {
              await stash([path], []);
            }}
            onSendVdi={(path) => {
              addFiles([path]);
            }}
          />
        )}
        {editingQuick !== undefined && (
          <QuickItemModal
            initial={editingQuick}
            defaultKind={filter === "all" ? "url" : filter}
            onClose={() => setEditingQuick(undefined)}
            onSave={handleSaveQuick}
          />
        )}

        {showSettings && (
          <SettingsModal
            dock={dock}
            shotKeys={shotKeys}
            localShortcuts={localShortcuts}
            summonConflict={summonConflict}
            onClearSummonConflict={() => setSummonConflict(null)}
            pocketLimit={pocketLimit}
            pocketCount={basket.length}
            onChangePocketLimit={limit}
            careMinutes={careMinutes}
            onChangeCareMinutes={updateCareMinutes}
            openMode={openMode}
            onChangeOpenMode={updateOpenMode}
            senseEnabled={senseEnabled}
            onChangeSenseEnabled={updateSenseEnabled}
            weekStats={weekStats}
            onSaveKeys={async (next, restore) => {
              const local = await saveKeys(next, restore);
              setShotKeys(next);
              if (local) setLocalShortcuts(local);
            }}
            settings={settings}
            stats={stats}
            updateState={updateState}
            focusUpdate={focusUpdate}
            onClose={closeSettings}
            onSaveSettings={async (s) => {
              const next = withVdiHistory(s, settings.vdiDropDir);
              await api.saveSettings(next);
              setSettings(next);
              refreshStats();
              refreshSearch();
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
    </>
  );
}

export default App;
