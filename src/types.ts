export type QuickKind = "ip" | "url" | "invoice" | "command" | "snippet";
export type SearchScope = "all" | "quick" | "files" | "clipboard";

export interface QuickItem {
  id: string;
  title: string;
  kind: QuickKind;
  value: string;
  note: string;
  tags: string[];
  role: string; // Preserve legacy tags when editing or exporting.
  pinned: boolean;
  useCount: number;
  updatedAt: number;
}

export interface MatchedLine {
  line: number;
  text: string;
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
  matchedLines?: MatchedLine[];
  ocrUsed: boolean;
}

export interface DiscoveredDir {
  app: string;
  label: string;
  path: string;
  watched: boolean;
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
  /** Previous confirmed import directories, most recent first. */
  vdiRecentDirs: string[];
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
  fileExtensions: string[];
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
