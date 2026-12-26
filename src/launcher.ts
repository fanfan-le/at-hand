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
