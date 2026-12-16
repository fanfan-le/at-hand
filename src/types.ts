export type QuickKind = "ip" | "url" | "invoice" | "command" | "snippet";
export type RoleScope = "all" | "rd" | "marketing" | "finance";
export type SearchScope = "all" | "quick" | "files" | "clipboard";

export interface QuickItem {
  id: string;
  title: string;
  kind: QuickKind;
  value: string;
  note: string;
  tags: string[];
  role: RoleScope;
  pinned: boolean;
  useCount: number;
  updatedAt: number;
}

export interface IndexedFile {
  id: string;
  path: string;
  name: string;
  ext: string;
  size: number;
  modifiedAt: number;
  snippet: string;
  contentPreview: string;
  ocrUsed: boolean;
}

export interface ClipboardEntry {
  id: string;
  content: string;
  kind: "text" | "url" | "ip" | "code";
  pinned: boolean;
  createdAt: number;
}

export interface AppSettings {
  watchedDirs: string[];
  enableOcr: boolean;
  enableClipboard: boolean;
  vdiDropDir: string;
  shortcut: string;
  hideAfterCopy: boolean;
}

export interface SearchResponse {
  quickItems: QuickItem[];
  files: IndexedFile[];
  clipboard: ClipboardEntry[];
  elapsedMs: number;
}

export interface IndexStats {
  totalFiles: number;
  totalQuickItems: number;
  totalClipboard: number;
  indexing: boolean;
  lastIndexedAt: number | null;
  dbPath: string;
}

export type UnifiedResult =
  | { type: "quick"; item: QuickItem }
  | { type: "file"; item: IndexedFile }
  | { type: "clipboard"; item: ClipboardEntry };

export interface UpdateState {
  checking: boolean;
  available: boolean;
  version?: string;
  body?: string;
  downloading?: boolean;
  progress?: number;
  error?: string;
  upToDate?: boolean;
}
