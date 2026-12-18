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
  X,
  CornerDownLeft,
  ChevronLeft,
  Plus,
  Settings, LayoutGrid,
  RefreshCw,
  Copy,
  FolderOpen,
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
  Sparkles,
  Briefcase,
} from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { bindKey, listenForCapture, labelKey, readKeys, saveKeys } from "./shot/keys";
import { classifyAppContext, prioritizeQuickItems, prioritizeUnified, type AppContext } from "./context";
import { overPocket, pocketImagePaths, pocketZones, previewDrop, type DropBatch } from "./pocket";
import { EntryIcon } from "./components/VdiBrowser";
import {
  CARE_WHISPERS,
  mergePocketPaths,
  readCareMinutes,
  readOpenMode,
  type OpenMode,
  readPocketLimit,
  readWeekStats,
  recordCompanionActivity,
  saveCareMinutes,
  saveOpenMode,
  savePocketLimit,
  type CompanionWeekStats,
} from "./companionCare";
import { dockSide, useDock } from "./dock";
import { Island } from "./components/Island";
import { VdiPanel } from "./components/VdiPanel";
import { outsideClick } from "./vdiBlur";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { listen } from "@tauri-apps/api/event";
import { useDeskIntake } from "./useDeskIntake";
import { useUpdates } from "./useUpdates";
import { loadSiteIcon, setAutoSiteIcons, type WebsitePreview } from "./siteIcons";
import { withVdiHistory, api, isTauriEnv, pickerActive } from "./api";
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

import { Greeter } from "../assets/Greeter";
import { AddressCopies } from "./components/AddressCopies";
import { BatchDelete, type Batch } from "./components/BatchDelete";
import { RecordMenu, type Target } from "./components/RecordMenu";
import { Workbench, type DeskTab } from "./components/Workbench";
import { ResultList } from "./components/ResultList";
import {
  arrangeResults,
  kindNames,
  invoiceFields,
  primaryLabel,
  scopes,
  modifier,
  summon,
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

const fileGroups = [
  ["表格", "xlsx,xls,ods,csv,tsv"],
  ["图片", "png,jpg,jpeg,webp,bmp"],
  ["文本文档", "txt,md,markdown,log"],
  ["代码", "sql,sh,bash,zsh,ps1,rs,ts,tsx,js,jsx,py,go,java,vue,css,html,htm"],
  ["配置", "json,yaml,yml,toml,xml,ini,conf,cfg"],
];
export function App() {
  const dock = useDock();
  const side = dockSide(dock);
  const [shotKeys, setShotKeys] = useState(readKeys);
  const [capturing, setCapturing] = useState(false);
  const [shortcutError, setShortcutError] = useState("");
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<SearchScope>("all");
  const [active, setActive] = useState(false);
  const [preview, setPreview] = useState(false);
  const openPanel = useCallback((peek = false) => {
    setPreview(peek);
    setActive(true);
  }, []);
  // Keep the queue mounted independently of the selected tab, even while the launcher is collapsed.
  const [vdiOpen, setVdiOpen] = useState(false);
  const [incoming, setIncoming] = useState(false);
  const [fileFilter, setFileFilter] = useState("");
  const [vdiPending, setVdiPending] = useState(0);
  const [vdi, setVdi] = useState<string[] | null>(null);
  const [format, setFormat] = useState("");
  const [popup,setPopup]=useState<Target>();
  const [desk,setDesk]=useState<DeskTab>();
  // A shortcut can arrive while the launcher is collapsed. Keep other editor drafts mounted.
  const showTool = useCallback((tab: DeskTab) => {
    setActive(true);
    setPopup(undefined);
    setDesk(tab);
  }, []);
  const intake = useDeskIntake(showTool);
  useEffect(() => {
    if (!desk) intake.clearSelection();
  }, [desk]);
  const [template,setTemplate]=useState("");
  // Native drops can arrive before React renders the previous one. Merge against the latest queue.
  const [basket, renderBasket] = useState<string[]>([]);
  const [folders, setFolders] = useState<ReadonlySet<string>>(() => new Set());
  const pocketImages = pocketImagePaths(basket, folders);
  const basketRef = useRef<string[]>([]);
  // Keep folder metadata only for accepted paths, including after removal, overflow or clearing.
  const setBasket = useCallback((next: React.SetStateAction<string[]>, incoming: string[] = []) => {
    const paths = typeof next === "function" ? next(basketRef.current) : next;
    basketRef.current = paths;
    setFolders((previous) => new Set(paths.filter((path) => previous.has(path) || incoming.includes(path))));
    renderBasket(paths);
  }, []);
  const [pocketLimit, setPocketLimitState] = useState(readPocketLimit);
  const [careMinutes, setCareMinutesState] = useState(readCareMinutes);
  const [openMode, setOpenMode] = useState(readOpenMode);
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
  const updatePocketLimit = useCallback((next: number) => {
    const saved = savePocketLimit(next);
    setPocketLimitState(saved);
    setBasket((old) => (old.length > saved ? old.slice(0, saved) : old));
  }, []);
  const updateCareMinutes = useCallback((next: number) => {
    setCareMinutesState(saveCareMinutes(next));
  }, []);
  const updateOpenMode = useCallback((next: OpenMode) => setOpenMode(saveOpenMode(next)), []);
  const stash = useCallback(
    (paths: string[], directories: string[] = []) => {
      const { next, added, overflow } = mergePocketPaths(basketRef.current, paths, pocketLimit);
      if (added > 0) {
        setBasket(next, directories);
        bumpStats({ actions: 1, pocketCatches: added });
      }
      return { added, overflow };
    },
    [pocketLimit, bumpStats, setBasket],
  );
  // Reveal the pocket on the next open without sending files to a previously selected VDI tab.
  const catchFiles = useCallback((paths: string[], skipped = 0, directories: string[] = []) => {
    const { added, overflow } = stash(paths, directories);
    if (added) setVdiOpen(false);
    const text = overflow ? "口袋已满" : skipped ? (added ? "部分未收取" : "请先下载再拖入")
      : added ? "叼住 +" + added : "已在口袋";
    emitMood("catch", text);
  }, [stash, emitMood]);
  const addFiles = useCallback((paths: string[]) => {
    if (!paths.length) return;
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
  const [changingClip, setChangingClip] = useState(false);
  const [batch, setBatch] = useState<Batch | null>(null);
  // A previous confirmation must not remain armed when reopening the preview.
  useEffect(() => {
    if (!active || (narrow && !detail)) setConfirmId("");
    if (!active) {setBatch(null);setPopup(undefined);setDesk(undefined);setTemplate("");}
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
  const [editingQuick, setEditingQuick] = useState<QuickItem | null | undefined>(undefined);
  const [showSettings, setShowSettings] = useState(false);
  const [appContext, setAppContext] = useState<AppContext | null>(null);
  const [contextEnabled, setContextEnabled] = useState(() => {
    try {
      return localStorage.getItem("at-hand-context-sort") !== "0";
    } catch {
      return true;
    }
  });
  const launcher = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, msg.length > 36 ? 6000 : 2400);
  }, []);

  // A drop on the panel pet must not switch tabs or discard an existing delivery draft.
  const stashInPanel = useCallback((paths: string[], directories: string[], skipped = 0) => {
    const { added, overflow } = stash(paths, directories);
    notify(overflow ? "口袋已满" : skipped ? "有项目未能收取" : added ? "已加入随手口袋" : "已在随手口袋中");
  }, [stash, notify]);

  const { updateState, handleCheckUpdate, handleInstallUpdate, banner, dismiss } = useUpdates(notify);
  const [focusUpdate, setFocusUpdate] = useState(false);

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
    setVdiOpen(false);
    setDraft(null);
    setScope(next);
    setFilter("all");
    setFormat("");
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

  // Keep global capture available while browsing either file pane.
  useEffect(() => {
    if (!isTauriEnv()) return;
    const queueError=listen("queue-error",()=>notify("粘贴失败，当前项已保留，请检查目标应用权限"));
    const ended = listen("capture-ended", () => setCapturing(false));
    const errors = listen<string>("capture-error", ({ payload }) => notify("无法截图 · " + payload));
    const ctxListener = listen<[string, string]>("flashfind:context", ({ payload }) => {
      setAppContext(classifyAppContext(payload[0], payload[1]));
    });
    void invoke<[string, string] | null>("get_active_context")
      .then((pair) => {
        if (pair) setAppContext(classifyAppContext(pair[0], pair[1]));
      })
      .catch(() => {});
    void bindKey(readKeys()).catch(e => {
      setShortcutError(String(e));
      notify("全局快捷键不可用，请在偏好设置中更换或点击面板截图");
    }).finally(intake.start);
    return () => {
      for (const event of [errors, ended, queueError, ctxListener]) void event.then(off => off());
    };
  }, [notify]);

  useEffect(() => {
    if (!isTauriEnv()) return;
    // Same-size replacements also change the shortcuts shown by the companion.
    const recent = basket.slice(-6).reverse();
    void invoke("desk_pocket_snapshot", { count: basket.length, recent,
      folders: recent.filter((path) => folders.has(path)) }).catch(() => {});
  }, [basket, folders]);

  useEffect(() => {
    if (!isTauriEnv()) return;
    void invoke("desk_hover_open", { mode: openMode }).catch(() => {});
  }, [openMode]);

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
    // Settings is a capture target too. Keep the quick-item and updater guards.
    if (!active || capturing || editingQuick !== undefined || updateState.downloading) return;
    const stop = listenForCapture(shotKeys, !!shortcutError, capture);
    return () => { void stop(); };
  }, [active, capturing, capture, shotKeys, shortcutError, editingQuick, updateState.downloading]);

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
        if (desk === "文件") zones.push([0, 0, innerWidth * scale, innerHeight * scale]);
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
  }, [addFiles, notify, desk, stashInPanel]);

  // Enable the native Windows drop target only while the pocket owns the main panel.
  useEffect(() => {
    if (!isTauriEnv() || !/Win/i.test(navigator.platform) || desk !== "文件") return;
    const error = listen<string>("pocket-error", ({ payload }) => notify(payload));
    void invoke("pocket_drop_mode", { enabled: true }).catch(() => notify("请选取或粘贴文件"));
    return () => {
      void invoke("pocket_drop_mode", { enabled: false }).catch(() => {});
      void error.then((off) => off());
    };
  }, [desk, notify]);

  // Files dropped directly onto the floating companion stay hanging in the pocket without popping VDI.
  useEffect(() => {
    if (!isTauriEnv()) return;
    let disposed = false;
    const receivePocket = async () => {
      if (disposed) return;
      try {
        const { paths, skipped, folders } = await invoke<DropBatch>("take_pocket_drops");
        if (!paths.length && !skipped) return;
        if (desk === "文件") stashInPanel(paths, folders, skipped);
        else catchFiles(paths, skipped, folders);
      } catch {
        emitMood("catch", "收取失败，请重试");
      }
    };
    const listener = listen("flashfind:pocket-ready", receivePocket);
    listener.then(receivePocket);
    return () => {
      disposed = true;
      listener.then((off) => off());
    };
  }, [catchFiles, emitMood, desk, stashInPanel]);
  const modal = !!desk || !!popup || showSettings || editingQuick !== undefined || batch !== null;
  // Hover previews do not own focus, so blur alone cannot tell when the user has left.
  useEffect(() => {
    if (!active || !preview || capturing) return;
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
  }, [active, preview, capturing, collapse]);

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
    if (!active || preview || capturing || (modal && !popup) || draft !== null || updateState.downloading) return;
    let composing = false;
    let idle: number;
    const reset = () => {
      clearTimeout(idle);
      if (!composing && !vdiOpen) idle = window.setTimeout(collapse, 45000);
    };
    // The preview desktop shares the panel's browser window, so clicking it won't trigger blur.
    const onOutsidePress = (event: PointerEvent) => {
      if (launcher.current && !event.composedPath().includes(launcher.current)) collapse();
    };
    // Native focus changes also fire when Windows switches away from a WebView2 child.
    let disposed = false;
    let hovering = false;
    const outside = outsideClick({
      inspect: async () => {
        if (pickerActive() || hovering) return "focused";
        if (!isTauriEnv()) return document.hasFocus() ? "focused" : "outside";
        if (vdiOpen && await api.vdiPointerHeld().catch(() => false)) return "held";
        return await getCurrentWindow().isFocused().catch(() => document.hasFocus()) ? "focused" : "outside";
      },
      collapse: () => { if (!pickerActive()) collapse(); },
    });
    const onFocus = outside.cancel;
    const onBlur = () => {
      if (!disposed && !pickerActive() && !hovering) outside.start();
    };
    // Native Tauri drop events carry the visual state only. Rust checks and queues the full paths once.
    const dropListener = isTauriEnv() && vdiOpen && !popup
      ? getCurrentWindow().onDragDropEvent(({ payload }) => {
          if (disposed) return;
          const inside = payload.type === "enter" || payload.type === "over";
          if (inside === hovering && payload.type === "over") return;
          hovering = inside;
          setIncoming(inside);
          if (payload.type === "leave") onBlur();
          else outside.cancel();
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
      events.forEach((name) => window.removeEventListener(name, reset));
      window.removeEventListener("compositionstart", pause);
      window.removeEventListener("compositionend", resume);
      window.removeEventListener("pointerdown", onOutsidePress, true);
      disposed = true;
      nativeFocus?.then(off => off());
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
    };
  }, [active, preview, capturing, modal, popup, vdiOpen, draft, collapse, updateState.downloading]);

  const unified = useMemo(
    () => {
      if(error) return [];
      const activeCtx = contextEnabled && !query.trim() ? appContext : null;
      const source =
        activeCtx && scope === "quick"
          ? { ...results, quickItems: prioritizeQuickItems(results.quickItems, activeCtx) }
          : results;
      const rows = arrangeResults(source, scope, query, settings.enableClipboard);
      // Hiding is local to the recent list. Explicit searches still include the indexed file.
      const filtered = scope==="all" && !query.trim() ? rows.filter(row=>row.type!=="file"||!hiddenFiles.includes(row.item.path)) : rows;
      return activeCtx && scope === "all" ? prioritizeUnified(filtered, activeCtx) : filtered;
    },
    [results, scope, query, settings.enableClipboard, error, hiddenFiles, contextEnabled, appContext],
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
    if (active && !preview && !modal && draft === null) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [active, preview, modal, vdiOpen]);

  // Tab navigation never queues the first (automatically highlighted) result.
  function openVdi() {
    setVdi((prev) => prev ?? []);
    setVdiOpen(true);
    setDetail(false);
  }

  // The file detail action and Ctrl/Command+5 explicitly stage the selected file.
  function sendSelected() {
    if (!vdiOpen && selected?.type === "file" && !pending) addFiles([selected.item.path]);
    else openVdi();
  }

  async function copyPart(value: string, label: string) {
    try {
      await api.copyText(value);
      bumpStats({ actions: 1, savedChars: value.length });
      emitMood("happy", "已复制");
      notify("已复制" + label);
    } catch {
      notify("复制失败，请重试");
    }
  }

  const executePrimary = useCallback(
    async (entry: UnifiedResult | null, action: "primary" | "copy" = "primary") => {
      try {
        if (!entry || pending) return;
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
            // Existing bookmarks fill in gradually, without contacting sites during import or search.
            void loadSiteIcon(entry.item);
            bumpStats({ actions: 1 });
            notify(`已打开：${entry.item.title}`);
          } else {
            await api.copyText(text);
            bumpStats({ actions: 1, savedChars: text.length });
            emitMood("happy", "已递给你");
            notify(`已复制：${entry.item.title}`);
            if (settings.hideAfterCopy) {
              collapse();
            }
          }
          setDraft(null);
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
          bumpStats({ actions: 1, savedChars: entry.item.content.length });
          emitMood("happy", "已复制");
          notify("已复制到剪贴板");
          if (settings.hideAfterCopy) {
            collapse();
          }
        }
      } catch (e) {
        notify("操作失败 · " + String(e));
      }
    },
    [collapse, notify, refreshSearch, settings.hideAfterCopy, pending, draft, selected],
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
      // Batch selection handles Escape and confirmation without firing row actions.
      if (batch) return;
      if (popup || desk) {
        if (e.key==="Escape"){setPopup(undefined);setDesk(undefined);setTemplate("");}
        return;
      }
      if (editingQuick !== undefined || showSettings) {
        if (e.key === "Escape") {
          setEditingQuick(undefined);
          setShowSettings(false);
          setFocusUpdate(false);
        }
        return;
      }
      if (e.target instanceof HTMLTextAreaElement) {
        if (e.key === "Escape") inputRef.current?.focus();
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      if (vdiOpen && key === "escape") {
        // Let the panel close its history or folder preview before returning to search.
        return;
      } else if (e.key === "Escape") {
        if (confirmId) {
          setConfirmId("");
          inputRef.current?.focus();
        } else if (detail) closeDetail();
        else if (query) {
          setDraft(null);
          setQuery("");
        } else if (format) changeScope("files");
        else if (filter !== "all") changeScope("all");
        else collapse();
      } else if (mod && key === "n") setEditingQuick(null);
      else if (mod && key === ",") setShowSettings(true);
      else if (mod && key === "k") {
        closeDetail();
        inputRef.current?.select();
      } else if (mod && key === "5") sendSelected();
      else if (mod && key === "6") showTool("文件");
      else if (mod && /^[1-4]$/.test(key)) changeScope(scopes[Number(key) - 1][0]);
      else if (vdiOpen) return;
      else if (mod && key === "d") {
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
    collapse,
    vdiQuery,
    format,
    selectedIdx,
    pending,
    editingQuick,
    showSettings,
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
  ]);

  const handleSaveQuick = async (item: QuickItem, automaticIcons: boolean, previewSite?: WebsitePreview) => {
    const saved = await api.upsertQuickItem(item);
    if (saved.kind === "url") {
      setAutoSiteIcons(automaticIcons);
      if (automaticIcons) void loadSiteIcon(saved, false, previewSite);
    }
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

  if (!active && !modal && draft === null && vdi === null)
    return isTauriEnv() ? null : <Island onPocket={openPocket} onFiles={catchFiles} onOpen={openPanel} previewPaths={basket} previewFolders={folders} />;

  const searchText = vdiOpen ? fileFilter : query;
  // Filtering local names must not trigger a global search or change the previous tab's query.
  function changeSearch(text: string) {
    if (vdiOpen) setFileFilter(text);
    else {
      setDraft(null);
      setQuery(text);
    }
  }

  return (
    <>
      {!active && !isTauriEnv() && <Island onPocket={openPocket} onFiles={catchFiles} onOpen={openPanel} previewPaths={basket} previewFolders={folders} />}
      <div hidden={!active} className="frame" data-win={isTauriEnv() && /Win/i.test(navigator.platform)} data-wide={wide} data-companion={dock.shape}>
        <div ref={launcher} className="launcher" data-detail={!vdiOpen && detail && narrow}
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
            <div className="brand" data-pocket-drop data-tauri-drag-region title="拖动窗口 · 拖文件或文件夹到这里暂存">
              <Greeter shape={dock.shape} />
            </div>
            <div className="searchbar glass-search">
              <Search size={18} aria-hidden="true" />
              <input
                ref={inputRef}
                autoFocus={active && !preview}
                value={searchText}
                onChange={(e) => changeSearch(e.target.value)}
                role={vdiOpen ? "searchbox" : "combobox"}
                aria-label={vdiOpen ? "筛选本机文件" : "搜索"}
                aria-controls={vdiOpen ? "vdi-source-list" : "results"}
                aria-expanded={vdiOpen ? undefined : !!selected}
                aria-activedescendant={!vdiOpen && selected ? "result-" + selectedIdx : undefined}
                placeholder={
                  vdiOpen ? "筛选左侧文件和文件夹" :
                  scope === "all"
                    ? "搜索文件、常用和剪贴板"
                    : scope === "quick"
                      ? "搜名称、内容、标签或拼音"
                      : scope === "files"
                        ? "搜文件名、文档正文或截图文字"
                        : "搜索复制过的内容"
                }
              />
              {searchText ? (
                <button
                  aria-label="清空搜索"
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
                title={`点击暂时隐藏面板截图 · 保留当前画面按 (${labelKey(shotKeys.keys.capture)}) · 框选识字 (${labelKey(shotKeys.keys.quick)})`}
                aria-label="区域截图"
              >
                <Scissors size={17} />
                <span>截图</span>
              </button>
              <button
                onClick={() => void openReplay()}
                title="回看刚才 30 秒闪过的屏幕画面（纯内存，需在工具箱 → 隐私开启）"
                aria-label="30 秒回看"
              >
                <Rewind size={15} />
              </button>
              <button
                className="add"
                onClick={() => setEditingQuick(null)}
                title={`添加常用内容 (${modifier}N)`}
                aria-label="新增速查"
              >
                <Plus size={16} />
                <span>新增</span>
              </button>
              {updateState.available && (
                <button onClick={openUpdates} title="有可用更新" aria-label="查看更新">
                  <CloudDownload size={16} />
                </button>
              )}
              {(isTauriEnv() || !smallScreen) && (
                <button
                  onClick={resize}
                  title={narrow ? "展开双栏" : "切换到紧凑窗口"}
                  aria-label="切换窗口大小"
                >
                  {narrow ? <Maximize2 size={15} /> : <Minimize2 size={15} />}
                </button>
              )}
              <button title="工具箱" aria-label="工具箱" onClick={()=>setDesk("便笺")}><LayoutGrid size={16}/></button>
              <button
                onClick={() => setShowSettings(true)}
                title={`偏好设置 (${modifier},)`}
                aria-label="偏好设置"
              >
                <Settings size={16} />
              </button>
              <button className="dock-close" onClick={collapse} title="收起到悬浮入口 (Esc)" aria-label="收起">
                收起 <ChevronsRight size={16} aria-hidden="true" className={{left:"rotate-180",right:"",top:"-rotate-90",bottom:"rotate-90",free:""}[side]} />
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
                aria-pressed={!vdiOpen && scope === key}
                title={modifier + (i + 1)}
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
              VDI 投递
            </button>
            <button className="pocket-entry" data-pocket-drop title={"灵宠随手口袋 · " + modifier + "6"}
              aria-label="灵宠随手口袋" onClick={() => showTool("文件")}>
              <Briefcase size={14} />
              <span><span className="pocket-prefix">随手</span>口袋</span>
              {basket.length > 0 && <b>{basket.length}</b>}
            </button>
            {!vdiOpen && (scope === "all" || scope === "files") && (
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
                <option value="">{scope === "all" ? "文件格式" : "全部格式"}</option>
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
            {vdiOpen ? (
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
          {appContext && !vdiOpen && !desk && !query.trim() && (scope === "all" || scope === "quick") && (
            <div className="context-strip">
              <Sparkles size={13} />
              <span>
                当前：{appContext.appName} · <strong>{appContext.label}</strong>
                {contextEnabled ? `（${appContext.hint}）` : "（已暂停排序）"}
              </span>
              <button onClick={toggleContextSort}>{contextEnabled ? "暂停" : "开启"}</button>
            </div>
          )}
          {basket.length > 0 && !vdiOpen && !desk && (
            <div className="pocket-card">
              <div className="pocket-card-head">
                <Briefcase size={13} />
                <span>
                  随手口袋 · 灵宠叼住 <strong>{basket.length}/{pocketLimit}</strong> 项
                  {pocketImages.length > 0 ? `（含 ${pocketImages.length} 张图）` : ""}
                </span>
                <button onClick={() => void copyPart(basket.join("\n"), `全部 ${basket.length} 条路径`)}>
                  复制全部路径
                </button>
                {isTauriEnv() && (
                  <button
                    onClick={() =>
                      void invoke<string | null>("desk_files", { paths: basket, zip: false })
                        .then((msg) => {
                          if (msg) {
                            emitMood("happy", "已复制");
                            notify(msg);
                          }
                        })
                        .catch((e) => notify(String(e)))
                    }
                  >
                    复制文件
                  </button>
                )}
                <button onClick={() => setDesk("文件")}>加工</button>
                <button disabled={folders.size > 0} title={folders.size ? "VDI 仅接收文件，请先移出口袋中的文件夹" : undefined}
                  onClick={() => { openVdi(); addFiles(basket); }}>投 VDI</button>
                <button onClick={() => setBasket([])}>清空</button>
              </div>
              <div className="pocket-card-list">
                {basket.map((path) => {
                  const name = path.split(/[\\/]/).pop() || path;
                  return (
                    <div className="pocket-row" key={path}>
                      {folders.has(path) && <EntryIcon path={path} folder />}
                      <span title={path}>{name}</span>
                      <button
                        title={`复制路径：${path}`}
                        onClick={() => void copyPart(path, "文件路径")}
                      >
                        复制路径
                      </button>
                      {isTauriEnv() && (
                        <button
                          title="在访达/资源管理器中定位"
                          onClick={() => void api.revealInFolder(path).catch((e) => notify(String(e)))}
                        >
                          定位
                        </button>
                      )}
                      <button
                        aria-label={`移出 ${name}`}
                        onClick={() => setBasket((old) => old.filter((p) => p !== path))}
                      >
                        <X size={12} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          {vdi !== null && (
            <VdiPanel
              files={vdi}
              visible={vdiOpen}
              interactive={active && vdiOpen && !modal}
              incoming={incoming}
              filter={fileFilter}
              clearFilter={() => setFileFilter("")}
              pendingChanged={setVdiPending}
              addFiles={addFiles}
              stash={stashInPanel}
              clearFiles={() => setVdi([])}
              removeFile={(path) => setVdi((prev) => prev?.filter((p) => p !== path) ?? null)}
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
          {!vdiOpen && <>
          {vdiQuery && selected && (
            <button className="vdi-shortcut" onClick={openVdi}>
              <Send size={14} />
              VDI 投递 · 选择文件和导入目录 <kbd>{modifier}5</kbd>
            </button>
          )}
          <main aria-busy={pending} className={selected ? "" : "no-result"}>
            <ResultList
              entries={unified}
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
              copy={scope === "all" || scope === "quick" ? (entry) => {
                // Use the clicked row's full value, regardless of selection or truncated display.
                if (pending) return;
                if (entry.type === "file") void copyPart(entry.item.path, "文件完整路径");
                else if (entry.type === "quick" && entry.item.kind === "url") void copyPart(entry.item.value, "链接");
                else void executePrimary(entry, "copy");
              } : undefined}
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
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          onClick={() => setEditingQuick(selected.item)}
                          title="编辑"
                          className="p-1.5 rounded-lg text-slate-600 hover:text-slate-950 hover:bg-slate-200/65"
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
                          className="p-1.5 rounded-lg text-slate-600 hover:text-rose-700 hover:bg-slate-200/65"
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
                        <div className="p-3 rounded-xl bg-white/85 border border-slate-300/60 font-mono text-xs text-blue-800 whitespace-pre-wrap break-all select-text">
                          {selected.item.value}
                        </div>
                      )
                    )}
                    {endpoint && (
                      <div className="flex gap-2">
                        <button className="field" onClick={() => copyPart(endpoint[1], "主机地址")}>
                          <Copy size={13} /> 只复制主机
                        </button>
                        <button className="field" onClick={() => copyPart(endpoint[2], "端口")}>
                          <Copy size={13} /> 只复制端口
                        </button>
                      </div>
                    )}
                    {fields.map((field, i) => (
                      <button
                        key={i}
                        className="field"
                        title={field.value}
                        onClick={() => copyPart(field.value, field.name)}
                      >
                        <span>{field.name}</span>
                        <strong>{field.value}</strong>
                        <Copy size={13} />
                      </button>
                    ))}
                    {selected.item.note && (
                      <p className="text-xs text-slate-600 leading-relaxed">{selected.item.note}</p>
                    )}

                    {selected.item.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {selected.item.tags.map((t) => (
                          <span
                            key={t}
                            className="text-[11px] px-2 py-0.5 rounded-full bg-slate-200/65 text-slate-700"
                          >
                            #{t}
                          </span>
                        ))}
                      </div>
                    )}

                    {selected.item.kind === "url" && (
                      <button className="field" onClick={() => copyPart(selected.item.value, "链接")}>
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
                        <span>{formatBytes(selected.item.size)}</span>
                        <span>·</span>
                        <span>{formatTime(selected.item.modifiedAt)}</span>
                        {selected.item.ocrUsed && (
                          <span className="text-violet-700">· 离线 OCR 提取</span>
                        )}
                      </div>
                    </div>

                    <div className="p-3 rounded-xl bg-white/85 border border-slate-300/60 text-xs text-slate-700 max-h-48 overflow-y-auto whitespace-pre-wrap leading-relaxed select-text">
                      {selected.item.contentPreview || "（该文件暂未提取到纯文本内容）"}
                    </div>

                    <div className="space-y-2 pt-1">
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          onClick={() => api.revealInFolder(selected.item.path)}
                          className="flex items-center justify-center gap-1.5 py-1.5 rounded-xl bg-slate-200/65 text-slate-800 text-xs hover:bg-slate-200"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                          定位文件夹
                        </button>
                        <button
                          onClick={async () => {
                            await copyPart(selected.item.path, "文件完整路径");
                          }}
                          className="flex items-center justify-center gap-1.5 py-1.5 rounded-xl bg-slate-200/65 text-slate-800 text-xs hover:bg-slate-200"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          复制路径
                        </button>
                      </div>
                      <button
                        onClick={sendSelected}
                        className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-xl bg-blue-50 text-blue-800 border border-blue-200 text-xs hover:bg-blue-100"
                      >
                        <Send className="w-3.5 h-3.5" />
                        VDI 投递
                      </button>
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
            <span className="legend">
              <kbd>↑ ↓</kbd> 选择
            </span>
            <span className="legend">
              <kbd>Esc</kbd>
              {confirmId ? "取消删除" : query ? "清空" : format || filter !== "all" ? "取消筛选" : "收起"}
            </span>
            {!selected && (
              <span>
                <kbd>{summon}</kbd> 呼出手边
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
                  {draft !== null ? "复制改写内容" : primaryLabel(selected)} <CornerDownLeft size={14} />
                </button>
              </>
            )}
          </footer>
          </>}
        </div>
        {toast && (
          <div className="toast" role="status">
            {toast}
          </div>
        )}
        {popup && <RecordMenu target={popup} cancel={()=>setPopup(undefined)} finish={action=>{
          const {entry}=popup;
          if (action === "icon" && entry.type === "quick") {
            setPopup(undefined);
            void loadSiteIcon(entry.item, true).then((ok) =>
              notify(ok ? "网站图标已更新" : "未获取到本站图标，已保留原图标"));
            return;
          }
          if(entry.type==="file"){
            if (action === "basket") {
              const { added, overflow } = stash([entry.item.path]);
              notify(added ? "已加入随手口袋" : overflow ? "口袋已满" : "文件已在口袋中");
            }
            else {
              const list=Array.from(new Set([entry.item.path,...hiddenFiles])).slice(0,500);
              localStorage.setItem("hidden-recent",JSON.stringify(list));
              setHiddenFiles(list);
              notify("已从最近移除，原文件保留");
            }
          } else {notify("已删除记录");void refreshSearch();void refreshStats();}
          setPopup(undefined);setSelectedIdx(0);closeDetail();
        }}/>}
        {desk && <Workbench intake={intake} stash={stash} screenshot={() => capture(false, true)} start={desk} change={setDesk} basket={basket} folders={folders} setBasket={setBasket} pocketLimit={pocketLimit} onChangePocketLimit={updatePocketLimit} template={template}
          restore={()=>{localStorage.removeItem("hidden-recent");setHiddenFiles([]);}}
          send={paths=>{setDesk(undefined);setTemplate("");addFiles(paths);}}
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
        {editingQuick !== undefined && (
          <QuickItemModal
            initial={editingQuick}
            defaultKind={filter === "all" ? "snippet" : filter}
            onClose={() => setEditingQuick(undefined)}
            onSave={handleSaveQuick}
          />
        )}

        {showSettings && (
          <SettingsModal
            dock={dock}
            shotKeys={shotKeys}
            shortcutError={shortcutError}
            pocketLimit={pocketLimit}
            onChangePocketLimit={updatePocketLimit}
            careMinutes={careMinutes}
            onChangeCareMinutes={updateCareMinutes}
            openMode={openMode}
            onChangeOpenMode={updateOpenMode}
            weekStats={weekStats}
            onSaveKeys={async next => {
              await saveKeys(next);
              setShotKeys(next);
              setShortcutError("");
            }}
            settings={settings}
            stats={stats}
            updateState={updateState}
            focusUpdate={focusUpdate}
            onClose={() => { setShowSettings(false); setFocusUpdate(false); }}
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
