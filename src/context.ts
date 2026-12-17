import type { QuickItem, QuickKind, UnifiedResult } from "./types";

export type ContextMode = "dev" | "chat" | "browser" | "vdi";

export interface AppContext {
  mode: ContextMode;
  appName: string;
  label: string;
  hint: string;
  priority: QuickKind[];
  highlightVdi?: boolean;
}

const RULES: Array<{
  mode: ContextMode;
  label: string;
  hint: string;
  priority: QuickKind[];
  highlightVdi?: boolean;
  match: RegExp;
}> = [
  {
    mode: "vdi",
    label: "远程模式",
    hint: "地址与投递优先",
    priority: ["ip", "command", "url"],
    highlightVdi: true,
    match:
      /parallels|todesk|sunlogin|向日葵|vmware|citrix|remote\s*desktop|mstsc|tscshellcontainer|easyconnect|atrust|rdp|vnc/i,
  },
  {
    mode: "dev",
    label: "编程模式",
    hint: "命令与地址优先",
    priority: ["command", "ip", "url"],
    match:
      /visual studio code|\bcode\b|cursor|xcode|terminal|终端|iterm|warp|jetbrains|intellij|pycharm|webstorm|goland|rustrover|finalshell|termius|antigravity|trae|windsurf|powershell|cascadia_hosting|wezterm|alacritty|kitty|zed|sublime/i,
  },
  {
    mode: "chat",
    label: "沟通模式",
    hint: "话术与开票优先",
    priority: ["snippet", "invoice", "url"],
    match:
      /wechat|微信|wework|企业微信|feishu|lark|飞书|dingtalk|钉钉|slack|telegram|\bqq\b|mail|邮件|outlook|foxmail|teams|discord/i,
  },
  {
    mode: "browser",
    label: "浏览模式",
    hint: "网址与开票优先",
    priority: ["url", "invoice", "ip"],
    match: /chrome|safari|edge|firefox|arc|brave|quark|夸克|opera|vivaldi|browser|浏览器/i,
  },
];

export function classifyAppContext(name: string, id = ""): AppContext | null {
  const haystack = `${name} ${id}`.trim();
  if (!haystack) return null;
  for (const rule of RULES) {
    if (rule.match.test(haystack)) {
      return {
        mode: rule.mode,
        appName: name.trim() || id.trim(),
        label: rule.label,
        hint: rule.hint,
        priority: rule.priority,
        highlightVdi: rule.highlightVdi,
      };
    }
  }
  return null;
}

export function prioritizeQuickItems(items: QuickItem[], ctx: AppContext | null): QuickItem[] {
  if (!ctx || items.length < 2) return items;
  const rank = (kind: QuickKind) => {
    const idx = ctx.priority.indexOf(kind);
    return idx === -1 ? ctx.priority.length : idx;
  };
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const ra = rank(a.item.kind);
      const rb = rank(b.item.kind);
      if (ra !== rb) return ra - rb;
      return a.index - b.index;
    })
    .map(({ item }) => item);
}

export function prioritizeUnified(results: UnifiedResult[], ctx: AppContext | null): UnifiedResult[] {
  if (!ctx || results.length < 2) return results;
  const primary = new Set<QuickKind>(ctx.priority.slice(0, 2));
  const boosted: UnifiedResult[] = [];
  const rest: UnifiedResult[] = [];
  for (const entry of results) {
    if (entry.type === "quick" && primary.has(entry.item.kind) && boosted.length < 3) {
      boosted.push(entry);
    } else {
      rest.push(entry);
    }
  }
  return [...boosted, ...rest];
}
