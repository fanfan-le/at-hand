import { invoke } from "@tauri-apps/api/core";
import type {
  AppSettings,
  IndexStats,
  QuickItem,
  QuickKind,
  SearchResponse,
  SearchScope,
} from "./types";

export const isTauriEnv = (): boolean =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const mockQuickItems: QuickItem[] = [
  {
    id: "demo-1",
    title: "内网测试 DNS 服务器",
    kind: "ip",
    value: "10.20.12.13:8080",
    note: "研发联调与内网域名解析常用 IP（回车秒复制）",
    tags: ["DNS", "内网", "研发"],
    role: "all",
    pinned: true,
    useCount: 8,
    updatedAt: Math.floor(Date.now() / 1000),
  },
  {
    id: "demo-2",
    title: "AI Space 创新成果展",
    kind: "url",
    value: "https://aispace.oyknowledge.site/activity",
    note: "公司内部 AI 作品协作与参赛投稿入口",
    tags: ["AI", "内网系统"],
    role: "all",
    pinned: true,
    useCount: 5,
    updatedAt: Math.floor(Date.now() / 1000),
  },
  {
    id: "demo-3",
    title: "公司标准开票信息模板",
    kind: "invoice",
    value: "名称：XX科技有限公司\n税号：91XXXXXXXXXXXXXXXX\n开户行：招商银行XX支行",
    note: "财务/市场高频开票信息，回车直接复制",
    tags: ["开票", "财务", "税号"],
    role: "all",
    pinned: true,
    useCount: 4,
    updatedAt: Math.floor(Date.now() / 1000),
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

const mockFiles = ["项目说明.pdf", "项目计划.xlsx", "项目预览.png", "会议记录.docx", "测试记录.log"].map(
  (name, i) => ({
    id: "sample-" + i,
    name,
    ext: name.split(".").pop()!,
    path: "/示例/" + name,
    size: 2048,
    modifiedAt: 0,
    snippet: "",
    contentPreview: "演示文件",
    ocrUsed: false,
  }),
);

export const api = {
  takeDroppedFiles() {
    return invoke<{ paths: string[]; skipped: number }>("take_dropped_files");
  },
  captureRegion() {
    return invoke<void>("capture_region");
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
            (!q || it.title.toLowerCase().includes(q) || it.value.toLowerCase().includes(q)),
        ),
        files: mockFiles.filter(
          (file) =>
            (!extensions.length || extensions.includes(file.ext)) && file.name.toLowerCase().includes(q),
        ),
        clipboard: [],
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

  async upsertQuickItem(item: QuickItem): Promise<QuickItem> {
    if (!isTauriEnv()) {
      const saved = { ...item, id: item.id || crypto.randomUUID() };
      const index = mockQuickItems.findIndex((it) => it.id === saved.id);
      if (index < 0) mockQuickItems.unshift(saved);
      else mockQuickItems[index] = saved;
      return saved;
    }
    return invoke<QuickItem>("upsert_quick_item", { item });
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
        vdiDropDir: "",
        shortcut: "Alt+Space",
        hideAfterCopy: true,
      };
    }
    return invoke<AppSettings>("get_settings");
  },

  async saveSettings(settings: AppSettings): Promise<void> {
    if (!isTauriEnv()) return;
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
        totalClipboard: 0,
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

  async revealInFolder(path: string): Promise<void> {
    if (!isTauriEnv()) return;
    return invoke("reveal_in_folder", { path });
  },

  async deliverToVdiDir(sourcePath: string, expectedDir: string): Promise<string> {
    if (!isTauriEnv()) return sourcePath;
    return invoke<string>("deliver_to_vdi_dir", { sourcePath, expectedDir });
  },

  async deleteClipboardEntry(id: string): Promise<void> {
    if (!isTauriEnv()) return;
    return invoke("delete_clipboard_entry", { id });
  },

  async togglePinClipboard(id: string): Promise<void> {
    if (!isTauriEnv()) return;
    return invoke("toggle_pin_clipboard", { id });
  },

  async clearClipboardHistory(): Promise<void> {
    if (!isTauriEnv()) return;
    return invoke("clear_clipboard_history");
  },

  async hideWindow(): Promise<void> {
    if (!isTauriEnv()) return;
    return invoke("hide_main_window");
  },
};
