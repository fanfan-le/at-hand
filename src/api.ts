import { invoke } from "@tauri-apps/api/core";
import type {
  AppSettings,
  IndexStats,
  QuickItem,
  RoleScope,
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
    value: "10.20.12.13",
    note: "研发联调与内网域名解析常用 IP（回车秒复制）",
    tags: ["DNS", "内网", "研发"],
    role: "rd",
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
    role: "finance",
    pinned: true,
    useCount: 4,
    updatedAt: Math.floor(Date.now() / 1000),
  },
];

export const api = {
  async searchAll(
    query: string,
    scope: SearchScope,
    role: RoleScope
  ): Promise<SearchResponse> {
    if (!isTauriEnv()) {
      const q = query.trim().toLowerCase();
      return {
        quickItems: mockQuickItems.filter(
          (it) =>
            (!q ||
              it.title.toLowerCase().includes(q) ||
              it.value.toLowerCase().includes(q)) &&
            (role === "all" || it.role === "all" || it.role === role)
        ),
        files: [],
        clipboard: [],
        elapsedMs: 1,
      };
    }
    return invoke<SearchResponse>("search_all", {
      query,
      scope,
      role: role === "all" ? null : role,
    });
  },

  async upsertQuickItem(item: QuickItem): Promise<QuickItem> {
    if (!isTauriEnv()) return item;
    return invoke<QuickItem>("upsert_quick_item", { item });
  },

  async deleteQuickItem(id: string): Promise<void> {
    if (!isTauriEnv()) return;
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
        totalFiles: 0,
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

  async deliverToVdiDir(sourcePath: string): Promise<string> {
    if (!isTauriEnv()) return sourcePath;
    return invoke<string>("deliver_to_vdi_dir", { sourcePath });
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
