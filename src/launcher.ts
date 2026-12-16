import type { QuickKind, SearchScope, UnifiedResult } from "./types";

export const scopes: [SearchScope, string][] = [
  ["all", "全部"],
  ["quick", "速查"],
  ["files", "文件"],
  ["clipboard", "剪贴板"],
];

export const isMac = /Mac/i.test(navigator.platform);
export const modifier = isMac ? "⌘" : "Ctrl+";
export const summon = isMac ? "⌥ Space" : "Alt + Space";

export function primaryLabel(entry: UnifiedResult) {
  if (entry.type === "file") return "打开文件";
  if (entry.type === "clipboard") return "复制内容";
  return (
    { url: "打开网址", command: "复制命令", ip: "复制地址", invoice: "复制全部", snippet: "复制话术" }[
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
  ip: "IP 地址",
  command: "命令",
  url: "网址",
  invoice: "开票资料",
  snippet: "话术",
};
