import type { QuickItem, QuickKind, UnifiedResult } from "./types";

export type ContextMode = "dev" | "chat" | "browser" | "vdi";
export type ContextHabits = Partial<Record<ContextMode, Partial<Record<QuickKind, number>>>>;

export interface AppContext {
  mode: ContextMode;
  appName: string;
  label: string;
  priority: QuickKind[];
  highlightVdi?: boolean;
}

const HABITS_KEY = "at-hand-context-habits";
const MAX_HABIT_SCORE = 50;
const PRIOR_WEIGHTS = [2.4, 1.5, 0.8] as const;

const KIND_LABELS: Record<QuickKind, string> = {
  url: "网址",
  ip: "地址",
  command: "命令",
  invoice: "开票",
  snippet: "话术",
};

const RULES: Array<{
  mode: ContextMode;
  label: string;
  priority: QuickKind[];
  highlightVdi?: boolean;
  match: RegExp;
}> = [
  {
    mode: "vdi",
    label: "远程模式",
    priority: ["ip", "command", "url"],
    highlightVdi: true,
    match:
      /parallels|todesk|sunlogin|向日葵|vmware|citrix|remote\s*desktop|mstsc|tscshellcontainer|easyconnect|atrust|rdp|vnc/i,
  },
  {
    mode: "dev",
    label: "编程模式",
    priority: ["command", "ip", "url"],
    match:
      /visual studio code|\bcode\b|cursor|xcode|terminal|终端|iterm|warp|jetbrains|intellij|pycharm|webstorm|goland|rustrover|finalshell|termius|antigravity|trae|windsurf|powershell|cascadia_hosting|wezterm|alacritty|kitty|zed|sublime/i,
  },
  {
    mode: "chat",
    label: "沟通模式",
    priority: ["snippet", "invoice", "url"],
    match:
      /wechat|微信|wework|企业微信|feishu|lark|飞书|dingtalk|钉钉|slack|telegram|\bqq\b|mail|邮件|outlook|foxmail|teams|discord/i,
  },
  {
    mode: "browser",
    label: "浏览模式",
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
        priority: rule.priority,
        highlightVdi: rule.highlightVdi,
      };
    }
  }
  return null;
}

// Read persisted per-mode quick-item usage counts safely; ignore malformed storage.
export function readContextHabits(): ContextHabits {
  try {
    const raw = JSON.parse(localStorage.getItem(HABITS_KEY) || "{}");
    if (!raw || typeof raw !== "object") return {};
    const result: ContextHabits = {};
    for (const mode of ["dev", "chat", "browser", "vdi"] as ContextMode[]) {
      const entry = (raw as Record<string, unknown>)[mode];
      if (!entry || typeof entry !== "object") continue;
      const cleaned: Partial<Record<QuickKind, number>> = {};
      for (const kind of Object.keys(KIND_LABELS) as QuickKind[]) {
        const count = Number((entry as Record<string, unknown>)[kind]);
        if (Number.isFinite(count) && count > 0) cleaned[kind] = count;
      }
      if (Object.keys(cleaned).length > 0) result[mode] = cleaned;
    }
    return result;
  } catch {
    return {};
  }
}

// Track actual quick-item actions per context mode with gentle decay so recent habits win.
export function recordContextUsage(
  mode: ContextMode,
  kind: QuickKind,
  current: ContextHabits = readContextHabits(),
): ContextHabits {
  const prev = current[mode] ?? {};
  const nextMode: Partial<Record<QuickKind, number>> = { ...prev, [kind]: (prev[kind] ?? 0) + 1 };
  if ((nextMode[kind] ?? 0) > MAX_HABIT_SCORE) {
    for (const key of Object.keys(nextMode) as QuickKind[]) {
      const value = nextMode[key];
      if (value) nextMode[key] = Math.max(1, Math.floor(value / 2));
    }
  }
  const next: ContextHabits = { ...current, [mode]: nextMode };
  try {
    localStorage.setItem(HABITS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota or sandbox restrictions.
  }
  return next;
}

// Rank only quick-item kinds that actually exist in the user's records using learned habits,
// mode affinity prior, and observed item use counts.
export function resolveContextPriority(
  ctx: AppContext | null,
  items: ReadonlyArray<Pick<QuickItem, "kind"> & { useCount?: number }>,
  habits: ContextHabits = {},
): QuickKind[] {
  if (!ctx || items.length === 0) return [];
  const stats = new Map<QuickKind, { uses: number }>();
  for (const item of items) {
    const prev = stats.get(item.kind) ?? { uses: 0 };
    prev.uses += Math.max(0, Number(item.useCount) || 0);
    stats.set(item.kind, prev);
  }
  const modeHabits = habits[ctx.mode] ?? {};
  return Array.from(stats.entries())
    .map(([kind, stat]) => {
      const habit = Math.max(0, Number(modeHabits[kind]) || 0);
      const priorIdx = ctx.priority.indexOf(kind);
      const prior = priorIdx === -1 ? 0 : (PRIOR_WEIGHTS[priorIdx] ?? 0);
      const useBonus = stat.uses > 0 ? Math.min(0.6, Math.log1p(stat.uses) * 0.15) : 0;
      return { kind, score: habit * 3 + prior + useBonus, priorIdx };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return (a.priorIdx === -1 ? 99 : a.priorIdx) - (b.priorIdx === -1 ? 99 : b.priorIdx);
    })
    .map((entry) => entry.kind);
}

// Derive the context-strip hint dynamically from the actual ranked kinds rather than hardcoding.
export function describeContextHint(
  ctx: AppContext,
  items: ReadonlyArray<Pick<QuickItem, "kind"> & { useCount?: number }>,
  habits: ContextHabits = {},
): string {
  const ranked = resolveContextPriority(ctx, items, habits);
  const labels = ranked.slice(0, ctx.highlightVdi ? 1 : 2).map((kind) => KIND_LABELS[kind]);
  if (ctx.highlightVdi) labels.push("投递");
  if (labels.length === 0) return "按使用习惯排序";
  return `${labels.join("与")}优先`;
}

export function prioritizeQuickItems(
  items: QuickItem[],
  ctx: AppContext | null,
  habits: ContextHabits = {},
): QuickItem[] {
  if (!ctx || items.length < 2) return items;
  const order = resolveContextPriority(ctx, items, habits);
  if (order.length === 0) return items;
  const rank = (kind: QuickKind) => {
    const idx = order.indexOf(kind);
    return idx === -1 ? order.length : idx;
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

export function prioritizeUnified(
  results: UnifiedResult[],
  ctx: AppContext | null,
  habits: ContextHabits = {},
): UnifiedResult[] {
  if (!ctx || results.length < 2) return results;
  const quickItems = results
    .filter((entry): entry is Extract<UnifiedResult, { type: "quick" }> => entry.type === "quick")
    .map((entry) => entry.item);
  const order = resolveContextPriority(ctx, quickItems, habits);
  const primary = new Set<QuickKind>(order.slice(0, 2));
  if (primary.size === 0) return results;
  const candidates = results
    .map((entry, index) => ({ entry, index }))
    .filter((x) => x.entry.type === "quick" && primary.has(x.entry.item.kind))
    .sort((a, b) => {
      const ka = a.entry.type === "quick" ? order.indexOf(a.entry.item.kind) : order.length;
      const kb = b.entry.type === "quick" ? order.indexOf(b.entry.item.kind) : order.length;
      return ka !== kb ? ka - kb : a.index - b.index;
    })
    .slice(0, 3);
  const picked = new Set(candidates.map((x) => x.index));
  return [
    ...candidates.map((x) => x.entry),
    ...results.filter((_, index) => !picked.has(index)),
  ];
}
