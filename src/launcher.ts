import type { QuickItem, QuickKind, SearchScope, SearchResponse, UnifiedResult } from "./types";

export const scopes: [SearchScope, string][] = [
  ["all", "手边"],
  ["quick", "常用"],
  ["files", "文件"],
  ["clipboard", "剪贴板"],
];

export const isMac = /Mac/i.test(navigator.platform);
export const modifier = isMac ? "⌘" : "Ctrl+";
export const summon = isMac ? "⌥ Space" : "Alt + Space";

export function isSummonDisabled(shortcut?: string): boolean {
  const raw = (shortcut || "").trim().toLowerCase();
  return raw === "none" || raw === "off";
}

export function formatSummonKey(shortcut?: string): string {
  if (isSummonDisabled(shortcut)) return "已关闭";
  const raw = (shortcut || "Alt+Space").trim() || "Alt+Space";
  return raw
    .split("+")
    .filter(Boolean)
    .map((part) => {
      const lower = part.toLowerCase();
      if (lower === "alt" || lower === "option") return isMac ? "⌥" : "Alt";
      if (lower === "super" || lower === "meta" || lower === "command" || lower === "cmd")
        return isMac ? "⌘" : "Win";
      if (lower === "ctrl" || lower === "control") return isMac ? "⌃" : "Ctrl";
      if (lower === "shift") return isMac ? "⇧" : "Shift";
      if (lower === "space") return "Space";
      return part.length === 1 ? part.toUpperCase() : part;
    })
    .join(isMac ? " " : " + ");
}

const summonFunctionKey = /^F([1-9]|1\d|2[0-4])$/;

export function summonChord(e: KeyboardEvent): string {
  let code = summonFunctionKey.test(e.key) ? e.key : e.code;
  if (!code || code === "Unidentified") {
    if (e.key === " ") code = "Space";
    else if (/^[a-z]$/i.test(e.key)) code = "Key" + e.key.toUpperCase();
    else if (/^[0-9]$/.test(e.key)) code = "Digit" + e.key;
  }
  if (
    code !== "Space" &&
    !/^(Key[A-Z]|Digit[0-9]|Numpad[0-9])$/.test(code) &&
    !summonFunctionKey.test(code)
  ) {
    return "";
  }
  return [
    e.ctrlKey && "Ctrl",
    e.metaKey && "Super",
    e.altKey && "Alt",
    e.shiftKey && "Shift",
    code.replace(/^(Key|Digit)/, ""),
  ]
    .filter(Boolean)
    .join("+");
}

export function validateSummonKey(key: string): string {
  if (isSummonDisabled(key)) return "";
  if (!key) return "请按组合键（如 Alt+Space）或 F1–F24。";
  if (key === "Alt+F4") return "Alt+F4 为系统关闭快捷键，请换一组按键。";
  if (!summonFunctionKey.test(key) && !/^(Ctrl|Super|Alt)\+/.test(key)) {
    return "呼出快捷键需包含 Ctrl、Alt 或 Command，或直接使用 F1–F24。";
  }
  return "";
}

export function formatFileSize(bytes: number): string {
  if (!bytes || bytes < 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function folderCompletionPrefix(path: string): string {
  const sep = /^[a-z]:\\/i.test(path) || path.startsWith("\\\\") ? "\\" : "/";
  return path.endsWith("/") || path.endsWith("\\") ? path : path + sep;
}

export function highlightParts(text: string, query: string): { text: string; hit: boolean }[] {
  const cleaned = query.trim().replace(/^["']|["']$/g, "");
  if (!cleaned || !text) return [{ text, hit: false }];
  const terms = Array.from(
    new Set(
      cleaned
        .split(/[\s\\/]+/)
        .map((t) => t.trim().toLowerCase())
        .filter((t) => t.length >= 1),
    ),
  )
    .sort((a, b) => b.length - a.length)
    .slice(0, 8);
  if (!terms.length) return [{ text, hit: false }];

  const lower = text.toLowerCase();
  const spans: [number, number][] = [];
  for (const term of terms) {
    let from = 0;
    while (from < lower.length) {
      const idx = lower.indexOf(term, from);
      if (idx < 0) break;
      spans.push([idx, idx + term.length]);
      from = idx + term.length;
    }
  }
  if (!spans.length) return [{ text, hit: false }];
  spans.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged: [number, number][] = [];
  for (const [start, end] of spans) {
    const prev = merged[merged.length - 1];
    if (!prev || start > prev[1]) merged.push([start, end]);
    else if (end > prev[1]) prev[1] = end;
  }
  const parts: { text: string; hit: boolean }[] = [];
  let cursor = 0;
  for (const [start, end] of merged) {
    if (start > cursor) parts.push({ text: text.slice(cursor, start), hit: false });
    parts.push({ text: text.slice(start, end), hit: true });
    cursor = end;
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor), hit: false });
  return parts;
}

// A blank form uses null, and a clipboard import has an empty id. Undefined means closed.
export function isQuickDraft(item: QuickItem | null | undefined) {
  return item !== undefined && !item?.id;
}

export function primaryLabel(entry: UnifiedResult) {
  if (entry.type === "file") return entry.item.ext === "dir" ? "打开文件夹" : "打开文件";
  if (entry.type === "clipboard") return "复制内容";
  return (
    { url: "打开网址", command: "复制命令", ip: "复制地址", invoice: "复制全部", snippet: "复制文本" }[
      entry.item.kind
    ] ?? "复制内容"
  );
}

export function invoiceFields(value: string) {
  return value.split(/\r?\n/).flatMap((line) => {
    const pair = line.match(/^\s*([^:：]{1,16}?)\s*[:：]\s*(.+)$/);
    return pair && pair[2].trim() ? [{ name: pair[1], value: pair[2].trim() }] : [];
  });
}

export const kindNames: Record<QuickKind, string> = {
  url: "网址",
  ip: "IP 地址",
  command: "命令",
  invoice: "开票资料",
  snippet: "话术",
};

/** Preserve native ranking within a source while keeping other sources visible.
 * For explicit searches prefer direct title matches over incidental body hits.
 */
export function arrangeResults(
  results: SearchResponse,
  scope: SearchScope,
  query: string,
  clipboardEnabled: boolean,
): UnifiedResult[] {
  const quick = results.quickItems.map((item) => ({ type: "quick", item }) as const);
  const files = results.files.map((item) => ({ type: "file", item }) as const);
  const clips = clipboardEnabled
    ? results.clipboard.map((item) => ({ type: "clipboard", item }) as const)
    : [];
  if (scope === "quick") return quick;
  if (scope === "files") return files;
  if (scope === "clipboard") return clips;

  const q = query.trim().replace(/^["']|["']$/g, "").replaceAll("\\", "/").toLowerCase();
  if (!q) clips.sort((a, b) => b.item.createdAt - a.item.createdAt);
  const groups: UnifiedResult[][] = [clips, files, quick];
  if (!q) {
    // A just-copied value should win over an old pinned example. Do not let a
    // months-old clipboard entry displace a document someone just edited.
    const time = (entry?: UnifiedResult) =>
      entry?.type === "file"
        ? entry.item.modifiedAt
        : entry?.type === "clipboard"
          ? entry.item.createdAt
          : (entry?.item.updatedAt ?? 0);
    groups.sort((a, b) => time(b[0]) - time(a[0]));
  }
  const mixed: UnifiedResult[] = [];
  const rows = Math.max(...groups.map((group) => group.length));
  for (let i = 0; i < rows; i++) {
    for (const group of groups) if (group[i]) mixed.push(group[i]);
  }
  if (!q) return mixed;
  const buckets: UnifiedResult[][] = [[], [], [], []];
  for (const entry of mixed) {
    const title = (
      entry.type === "quick"
        ? entry.item.title
        : entry.type === "file"
          ? entry.item.name
          : entry.item.content
    ).toLowerCase();
    const filePath = entry.type === "file" ? entry.item.path.replaceAll("\\", "/").toLowerCase() : "";
    const rank =
      title === q || filePath === q
        ? 0
        : title.startsWith(q) || (filePath && (filePath.startsWith(q) || filePath.endsWith("/" + q)))
          ? 1
          : title.includes(q) || (filePath && filePath.includes(q))
            ? 2
            : 3;
    buckets[rank].push(entry);
  }
  return buckets.flat();
}

export function relativeTime(timestamp: number) {
  if (!timestamp) return "";
  const age = Math.max(0, Math.floor(Date.now() / 1000) - timestamp);
  if (age < 60) return "刚刚";
  if (age < 3600) return Math.floor(age / 60) + " 分钟前";
  if (age < 86400) return Math.floor(age / 3600) + " 小时前";
  if (age < 604800) return Math.floor(age / 86400) + " 天前";
  const d = new Date(timestamp * 1000);
  return d.getMonth() + 1 + " 月 " + d.getDate() + " 日";
}
