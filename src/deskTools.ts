import type { QuickItem } from "./types";

export interface Workspace {
  name: string;
  note: string;
  template: string;
}
export interface Archive {
  version: 1;
  spaces: Workspace[];
  items: QuickItem[];
}
export interface Delivery {
  paths: string[];
  folder: string;
  mode: "pack" | "copy" | "extract";
  ok: boolean;
  time: number;
}
export const emptySpace = (name: string): Workspace => ({
  name,
  note: "",
  template: "{{客户}}，您好！{{日期}} 提交的工单已{{状态|受理|完成}}。",
});
export const today = (date: Date) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((n) => String(n).padStart(2, "0"))
    .join("-");

// Repeated variables share a value. Only named placeholders are expanded, never expressions.
export function renderTemplate(source: string, values: Map<string, string>, date = new Date()) {
  const fields = new Map<string, string[]>();
  const text = source.replace(/\{\{([^{}\n]+)\}\}/g, (raw: string, body: string) => {
    const [label, ...options] = body.split("|").map((s) => s.trim());
    if (!label) return raw;
    if (label === "日期") return today(date);
    if (label === "当前时间") return date.toLocaleString();
    if (!fields.has(label)) fields.set(label, options);
    return values.get(label) ?? options[0] ?? raw;
  });
  return { text, fields };
}

export const transforms = {
  去空行: (s: string) =>
    s
      .split(/\r?\n/)
      .filter((line) => line.trim())
      .join("\n"),
  行去重: (s: string) => Array.from(new Set(s.split(/\r?\n/))).join("\n"),
  去首尾空格: (s: string) =>
    s
      .split(/\r?\n/)
      .map((line) => line.trim())
      .join("\n"),
  "JSON 美化": (s: string) => JSON.stringify(JSON.parse(s), null, 2),
  "URL 解码": decodeURIComponent,
  "URL 编码": encodeURIComponent,
  "Base64 编码": (s: string) =>
    btoa(Array.from(new TextEncoder().encode(s), (b) => String.fromCharCode(b)).join("")),
  "Base64 解码": (s: string) =>
    new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0))),
  时间戳转换: (s: string) => {
    if (/^\d{10}(\d{3})?$/.test(s.trim()))
      return new Date(+s * (s.trim().length === 10 ? 1000 : 1)).toLocaleString();
    const ms = Date.parse(s);
    if (!Number.isFinite(ms)) throw Error("请输入日期时间或 10、13 位时间戳");
    return String(ms);
  },
};

// Validate the complete backup before showing a restore action. New IDs protect existing records.
export function readBackup(data: string): Archive {
  const a = JSON.parse(data);
  if (
    a?.version !== 1 ||
    !Array.isArray(a.spaces) ||
    !Array.isArray(a.items) ||
    !a.spaces.every(
      (s: Workspace) =>
        s &&
        typeof s.name === "string" &&
        !!s.name.trim() &&
        typeof s.note === "string" &&
        typeof s.template === "string",
    ) ||
    !a.items.every(
      (q: QuickItem) =>
        q &&
        [q.title, q.note, q.value, q.role].every((s) => typeof s === "string") &&
        Array.isArray(q.tags) &&
        q.tags.every((t) => typeof t === "string") &&
        typeof q.pinned === "boolean" &&
        ["url", "command", "ip", "snippet", "invoice"].includes(q.kind),
    )
  )
    throw Error("无效的手边备份");
  return {
    version: 1,
    spaces: a.spaces,
    items: a.items.map((item: QuickItem) => ({
      ...item,
      id: crypto.randomUUID(),
      updatedAt: Date.now(),
      useCount: 0,
    })),
  };
}
