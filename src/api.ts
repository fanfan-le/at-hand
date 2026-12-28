import type { DropBatch } from "./pocket";
import { Channel, invoke } from "@tauri-apps/api/core";
import type {
  AppSettings,
  ClipboardEntry,
  DiscoveredDir,
  IndexStats,
  QuickItem,
  QuickKind,
  SearchResponse,
  SearchScope,
} from "./types";

export const isTauriEnv = (): boolean =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

let pickerCount=0;
export const pickerActive=()=>pickerCount>0;

// A native chooser takes focus from the webview but belongs to this transfer.
export async function withPicker<T>(choose:()=>Promise<T>):Promise<T>{
  pickerCount++;
  try { return await choose(); }
  finally { pickerCount--; }
}

const now = Math.floor(Date.now() / 1000);
const mockClipboard: ClipboardEntry[] = [
  {
    id: "copy-1",
    content: "周四 14:30，三楼山茶会议室",
    createdAt: now - 15,
    kind: "text",
    pinned: false,
  },
  {
    id: "copy-2",
    content: "https://example.com/notes/june",
    createdAt: now - 1350,
    kind: "url",
    pinned: false,
  },
  {
    id: "copy-3",
    content: "快递请放在一楼前台，谢谢。",
    createdAt: now - 3600 * 2,
    kind: "text",
    pinned: false,
  },
];
const mockQuickItems: QuickItem[] = [
  {
    id: "demo-3",
    title: "公司开票信息",
    kind: "invoice",
    value: "名称：山谷设计工作室（示例）\n税号：91XXXXXXXXXXXXXXXX\n开户行：示例银行南山支行",
    note: "按字段复制抬头或税号",
    tags: ["开票", "财务", "税号"],
    role: "all",
    pinned: true,
    useCount: 4,
    updatedAt: now - 86400,
  },
  {
    id: "demo-1",
    title: "测试环境 DNS",
    kind: "ip",
    value: "10.20.12.13:8080",
    note: "可单独复制主机或端口",
    tags: ["DNS", "内网", "研发"],
    role: "all",
    pinned: true,
    useCount: 8,
    updatedAt: now - 86400,
  },
  {
    id: "demo-2",
    title: "设计资料库",
    kind: "url",
    value: "https://example.com/library",
    note: "设计参考与素材",
    tags: ["AI", "内网系统"],
    role: "all",
    pinned: true,
    useCount: 5,
    updatedAt: now - 86400,
  },
  {
    id: "demo-4",
    title: "查看最近 100 行日志",
    kind: "command",
    value: "tail -n 100 app.log",
    note: "快速检查应用日志",
    tags: ["日志"],
    role: "all",
    pinned: false,
    useCount: 2,
    updatedAt: 0,
  },
  {
    id: "demo-5",
    title: "客户方案回复",
    kind: "snippet",
    value: "您好，已收到您的需求，今天下班前会发您详细报价。",
    note: "发送前可按客户需求调整措辞",
    tags: ["报价"],
    role: "all",
    pinned: false,
    useCount: 2,
    updatedAt: 0,
  },
];

const mockFiles = [
  "春季展览 · 项目提案.pdf",
  "项目预算.xlsx",
  "项目预览.png",
  "会议记录.docx",
  "测试记录.log",
].map((name, i) => ({
  id: "sample-" + i,
  name,
  ext: name.split(".").pop()!,
  path: "/示例/文档/春季展览/" + name,
  size: 2048,
  modifiedAt: now - 240 - i * 610,
  snippet: "",
  contentPreview: "春季展览的时间、场地与设计安排。此为演示文件。",
  ocrUsed: false,
}));

const mockVdiInbox: { name: string; folder: boolean; size: number; modifiedAt: number }[] = [
  { name: "auto_input(11)", folder: true, size: 0, modifiedAt: now - 120 },
  { name: "上周简报.pdf", folder: false, size: 184320, modifiedAt: now - 180 },
];

// Switching targets is explicit. Keep the old target first and never infer a replacement.
export function withVdiHistory(next: AppSettings, previous: string): AppSettings {
  const target = next.vdiDropDir;
  const paths = target ? [previous, ...next.vdiRecentDirs] : next.vdiRecentDirs;
  const seen = new Set<string>();
  const key = (dir: string) => /^[a-z]:[\\/]|^\\\\/i.test(dir)
    ? dir.replaceAll("/", "\\").replace(/\\+$/, "").toLowerCase()
    : dir.replace(/\/+$/, "") || "/";
  if (target) seen.add(key(target));
  const vdiRecentDirs = paths.filter((path) => {
    if (!path || seen.has(key(path))) return false;
    seen.add(key(path));
    return true;
  }).slice(0, 5);
  return { ...next, vdiRecentDirs };
}

// The demo stores only its own destination preferences, never desktop settings.
const demoVdi = "at-hand-demo-vdi";
function previewDirectories() {
  try {
    const value = JSON.parse(localStorage.getItem(demoVdi) || "null");
    if (typeof value?.vdiDropDir === "string" && Array.isArray(value.vdiRecentDirs)
      && value.vdiRecentDirs.every((p:unknown) => typeof p === "string"))
      return { vdiDropDir: value.vdiDropDir as string, vdiRecentDirs: value.vdiRecentDirs as string[] };
  } catch { /* Local storage may be unavailable. */ }
  return { vdiDropDir: "", vdiRecentDirs: [] };
}

export const api = {
  vdiPointerHeld() {
    return invoke<boolean>("vdi_pointer_held");
  },
  // A clipboard file list is read only when the user asks to paste into the pocket.
  pastePocketFiles() {
    return invoke<DropBatch>("paste_pocket_files");
  },
  takeDroppedFiles(zones: number[][], courier: number[] | null) {
    return invoke<DropBatch[]>("take_dropped_files", { zones, courier });
  },
  captureRegion(quick: boolean, clearPanel: boolean) {
    return invoke<void>("capture_region", { quick, clearPanel });
  },
  resizeLauncher(compact: boolean) {
    return invoke<void>("resize_launcher", { compact });
  },
  async searchAll(
    query: string,
    scope: SearchScope,
    kind: QuickKind | "all",
    extensions: string[],
  ): Promise<SearchResponse> {
    if (!isTauriEnv()) {
      const q = query.trim().toLowerCase();
      return {
        quickItems: mockQuickItems.filter(
          (it) =>
            (kind === "all" || it.kind === kind) &&
            (!q || [it.title, it.value, it.note, ...it.tags].join(" ").toLowerCase().includes(q)),
        ),
        files: mockFiles.filter((file) => {
          const clean = q.replace(/^["']|["']$/g, "").replaceAll("\\", "/");
          return (
            (!extensions.length || extensions.includes(file.ext)) &&
            (file.name.toLowerCase().includes(clean) || file.path.toLowerCase().includes(clean))
          );
        }),
        clipboard: mockClipboard
          .filter((item) => item.content.toLowerCase().includes(q))
          .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt - a.createdAt),
        elapsedMs: 1,
      };
    }
    return invoke<SearchResponse>("search_all", {
      query,
      scope,
      kind: kind === "all" ? null : kind,
      extensions,
    });
  },

  // The title arrives before the image. Background refreshes are checked against the saved record.
  async previewWebsite(page: string, onTitle: (title: string) => void, savedId?: string) {
    if (!isTauriEnv()) return new ArrayBuffer(0);
    const title = new Channel<string>();
    title.onmessage = onTitle;
    return invoke<ArrayBuffer>("preview_website", { page, title, savedId: savedId ?? null });
  },

  savedSites() {
    return invoke<[id: string, value: string, title: string][]>("saved_sites");
  },

  fillSiteTitle(id: string, value: string, previous: string, title: string) {
    return invoke<boolean>("fill_site_title", { id, value, previous, title });
  },

  async upsertQuickItem(item: QuickItem): Promise<QuickItem> {
    if (!isTauriEnv()) {
      const saved = {
        ...item,
        id: item.id || crypto.randomUUID(),
        updatedAt: Math.floor(Date.now() / 1000),
      };
      const index = mockQuickItems.findIndex((it) => it.id === saved.id);
      if (index < 0) mockQuickItems.unshift(saved);
      else mockQuickItems[index] = saved;
      mockQuickItems.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);
      return saved;
    }
    return invoke<QuickItem>("upsert_quick_item", { item });
  },

  // Match the desktop transaction in preview. Never interpret a record ID as a file path.
  async deleteRecords(scope: "quick" | "clipboard", ids: string[]): Promise<number> {
    if (!ids.length) return 0;
    if (isTauriEnv()) return invoke<number>("delete_records", { scope, ids });
    const rows = scope === "quick" ? mockQuickItems : mockClipboard;
    const selected = new Set(ids);
    const before = rows.length;
    for (let i = rows.length - 1; i >= 0; i--) {
      if (selected.has(rows[i].id)) rows.splice(i, 1);
    }
    return before - rows.length;
  },

  async deleteQuickItem(id: string): Promise<void> {
    if (!isTauriEnv()) {
      const index = mockQuickItems.findIndex((it) => it.id === id);
      if (index >= 0) mockQuickItems.splice(index, 1);
      return;
    }
    return invoke("delete_quick_item", { id });
  },

  async recordQuickUse(id: string): Promise<void> {
    if (!isTauriEnv()) return;
    return invoke("record_quick_use", { id });
  },

  async exportQuickItems(): Promise<string> {
    if (!isTauriEnv()) return JSON.stringify(mockQuickItems, null, 2);
    return invoke<string>("export_quick_items");
  },

  async importQuickItems(jsonStr: string): Promise<number> {
    if (!isTauriEnv()) return 0;
    return invoke<number>("import_quick_items", { jsonStr });
  },

  async getSettings(): Promise<AppSettings> {
    if (!isTauriEnv()) {
      return {
        watchedDirs: ["~/Desktop", "~/Downloads"],
        enableOcr: true,
        enableClipboard: true,
        ...previewDirectories(),
        shortcut: "Alt+Space",
        hideAfterCopy: true,
      };
    }
    return invoke<AppSettings>("get_settings");
  },

  async saveSettings(settings: AppSettings): Promise<void> {
    if (!isTauriEnv()) {
      const { vdiDropDir, vdiRecentDirs } = settings;
      localStorage.setItem(demoVdi, JSON.stringify({ vdiDropDir, vdiRecentDirs }));
      return;
    }
    return invoke("save_settings", { settings });
  },

  async triggerReindex(): Promise<void> {
    if (!isTauriEnv()) return;
    return invoke("trigger_reindex");
  },

  async getStats(): Promise<IndexStats> {
    if (!isTauriEnv()) {
      return {
        fileExtensions: mockFiles.map((file) => file.ext).sort(),
        totalFiles: mockFiles.length,
        totalQuickItems: mockQuickItems.length,
        totalClipboard: mockClipboard.length,
        indexing: false,
        lastIndexedAt: null,
        dbPath: "browser-preview",
      };
    }
    return invoke<IndexStats>("get_stats");
  },

  async copyText(text: string): Promise<void> {
    if (!isTauriEnv()) {
      await navigator.clipboard?.writeText(text);
      return;
    }
    return invoke("copy_text", { text });
  },

  async openPath(target: string): Promise<void> {
    if (!isTauriEnv()) {
      window.open(target, "_blank", "noopener,noreferrer");
      return;
    }
    return invoke("open_path", { target });
  },

  async revealInFolder(path: string, enterDirectory = false): Promise<void> {
    if (!isTauriEnv()) return;
    return invoke("reveal_in_folder", { path, enterDirectory });
  },

  async pickVdiFolder(target: boolean): Promise<string | null> {
    if (!isTauriEnv()) return target ? "/示例/VDI-Inbox" : "/示例/文档";
    return withPicker(()=>invoke<string|null>("pick_vdi_folder", { target }));
  },

  // The demo displays names only. Native folder access is checked against the picker or VDI history.
  async listVdiFolder(
    root: string,
    path: string,
    target: boolean,
  ): Promise<{ path: string; folder: boolean; size?: number; modifiedAt?: number }[]> {
    if (isTauriEnv()) return invoke("list_vdi_folder", { root, path, target });
    if (target)
      return mockVdiInbox.map((item) => ({
        path: path + "/" + item.name,
        folder: item.folder,
        size: item.size,
        modifiedAt: item.modifiedAt,
      }));
    if (path === root)
      return [
        { path: path + "/春季展览", folder: true, size: 0, modifiedAt: now - 600 },
        { path: path + "/项目说明.pdf", folder: false, size: 42100, modifiedAt: now - 1200 },
        { path: path + "/需求清单.xlsx", folder: false, size: 18400, modifiedAt: now - 3600 },
      ];
    return mockFiles.map(({ path, size, modifiedAt }) => ({ path, folder: false, size, modifiedAt }));
  },

  // Permanently remove a direct file or folder inside an authorized VDI import directory.
  async deleteVdiEntry(root: string, path: string): Promise<void> {
    if (isTauriEnv()) return invoke("delete_vdi_entry", { root, path });
    const name = path.split(/[\\/]/).pop() || path;
    const idx = mockVdiInbox.findIndex((item) => item.name === name);
    if (idx >= 0) mockVdiInbox.splice(idx, 1);
  },

  // A compressed batch has one shared destination. Each ZIP extraction gets its own folder.
  async deliverVdiArchive(paths: string[], expectedDir: string, extract: boolean): Promise<string> {
    if (!isTauriEnv()) return expectedDir + (extract ? "/解压目录" : "/手边.zip");
    return invoke<string>("deliver_vdi_archive", { paths, expectedDir, extract });
  },

  async deliverToVdiDir(sourcePath: string, expectedDir: string): Promise<string> {
    if (!isTauriEnv()) return sourcePath;
    return invoke<string>("deliver_to_vdi_dir", { sourcePath, expectedDir });
  },

  async deleteClipboardEntry(id: string): Promise<void> {
    if (!isTauriEnv()) {
      const index = mockClipboard.findIndex((item) => item.id === id);
      if (index >= 0) mockClipboard.splice(index, 1);
      return;
    }
    return invoke("delete_clipboard_entry", { id });
  },

  async togglePinClipboard(id: string): Promise<void> {
    if (!isTauriEnv()) {
      const item = mockClipboard.find((item) => item.id === id);
      if (item) item.pinned = !item.pinned;
      return;
    }
    return invoke("toggle_pin_clipboard", { id });
  },

  async clearClipboardHistory(): Promise<void> {
    if (!isTauriEnv()) {
      mockClipboard.splice(0, mockClipboard.length, ...mockClipboard.filter((item) => item.pinned));
      return;
    }
    return invoke("clear_clipboard_history");
  },

  async hideWindow(): Promise<void> {
    if (!isTauriEnv()) return;
    return invoke("hide_main_window");
  },

  async getAutostart(): Promise<boolean> {
    if (!isTauriEnv()) return false;
    return invoke<boolean>("get_autostart");
  },

  async setAutostart(enabled: boolean): Promise<boolean> {
    if (!isTauriEnv()) return enabled;
    return invoke<boolean>("set_autostart", { enabled });
  },

  async getSummonStatus(): Promise<string | null> {
    if (!isTauriEnv()) return null;
    return invoke<string | null>("get_summon_status");
  },

  async bindSummonKey(shortcut: string): Promise<string> {
    if (!isTauriEnv()) return shortcut;
    return invoke<string>("bind_summon_key", { shortcut });
  },

  async setSummonRecording(active: boolean): Promise<void> {
    if (!isTauriEnv()) return;
    return invoke("set_summon_recording", { active });
  },

  async setSensePref(enabled: boolean): Promise<void> {
    if (!isTauriEnv()) return;
    return invoke("set_sense_pref", { enabled });
  },

  async discoverChatDirs(): Promise<DiscoveredDir[]> {
    if (!isTauriEnv()) {
      return [
        { app: "微信", label: "微信接收文件（示例）", path: "~/Documents/WeChat Files/FileStorage/File", watched: false },
        { app: "企业微信", label: "企业微信接收文件（示例）", path: "~/Documents/WXWork/Cache/File", watched: false },
        { app: "飞书", label: "飞书下载目录（示例）", path: "~/Downloads/Feishu", watched: false },
      ];
    }
    return invoke<DiscoveredDir[]>("discover_chat_dirs");
  },
};
