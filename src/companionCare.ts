// Pure local preferences and weekly companion stats for the floating companion & pocket.
export const DEFAULT_POCKET_LIMIT = 10;
export const MIN_POCKET_LIMIT = 1;
export const MAX_POCKET_LIMIT = 50;
export const DEFAULT_CARE_MINUTES = 45;
export const MIN_CARE_MINUTES = 1;
export const MAX_CARE_MINUTES = 480;
export const CARE_MINUTE_PRESETS = [0, 30, 45, 60, 90] as const;

const POCKET_LIMIT_KEY = "at-hand-pocket-limit";
const CARE_MINUTES_KEY = "at-hand-care-minutes";
const HOVER_OPEN_KEY = "at-hand-hover-open";
const STATS_KEY = "at-hand-companion-week";

export interface CompanionWeekStats {
  week: string;
  actions: number;
  savedChars: number;
  pocketCatches: number;
}

export const CARE_WHISPERS = ["喝口水呀", "歇歇眼吧", "伸个懒腰", "活动肩颈"] as const;

export function clampPocketLimit(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_POCKET_LIMIT;
  return Math.max(MIN_POCKET_LIMIT, Math.min(MAX_POCKET_LIMIT, Math.round(value)));
}

export function readPocketLimit(): number {
  try {
    const raw = Number(localStorage.getItem(POCKET_LIMIT_KEY));
    return raw ? clampPocketLimit(raw) : DEFAULT_POCKET_LIMIT;
  } catch {
    return DEFAULT_POCKET_LIMIT;
  }
}

export function savePocketLimit(limit: number): number {
  const clamped = clampPocketLimit(limit);
  try {
    localStorage.setItem(POCKET_LIMIT_KEY, String(clamped));
  } catch {
    /* Ignore storage errors. */
  }
  return clamped;
}

export function mergePocketPaths(
  existing: string[],
  incoming: string[],
  limit: number,
): { next: string[]; added: number; overflow: number } {
  const cap = clampPocketLimit(limit);
  const seen = new Set(existing);
  const next = [...existing];
  let added = 0;
  let overflow = 0;
  for (const path of incoming) {
    if (!path || seen.has(path)) continue;
    if (next.length >= cap) {
      overflow++;
      continue;
    }
    seen.add(path);
    next.push(path);
    added++;
  }
  return { next, added, overflow };
}

export function normalizeCareMinutes(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_CARE_MINUTES;
  const rounded = Math.round(value);
  if (rounded <= 0) return 0;
  return Math.max(MIN_CARE_MINUTES, Math.min(MAX_CARE_MINUTES, rounded));
}

export function isCareMinutePreset(minutes: number): boolean {
  return (CARE_MINUTE_PRESETS as readonly number[]).includes(minutes);
}

export function readCareMinutes(): number {
  try {
    const raw = localStorage.getItem(CARE_MINUTES_KEY);
    if (raw === null || raw.trim() === "") return DEFAULT_CARE_MINUTES;
    return normalizeCareMinutes(Number(raw));
  } catch {
    return DEFAULT_CARE_MINUTES;
  }
}

export function saveCareMinutes(minutes: number): number {
  const safe = normalizeCareMinutes(minutes);
  try {
    localStorage.setItem(CARE_MINUTES_KEY, String(safe));
  } catch {
    /* Ignore storage errors. */
  }
  return safe;
}

export type OpenMode = "preview" | "direct" | "click";

// Preserve explicit preferences from the previous checkbox. New installations start in preview.
export function readOpenMode(): OpenMode {
  try {
    const stored = localStorage.getItem(HOVER_OPEN_KEY);
    if (stored === "0" || stored === "click") return "click";
    if (stored === "1" || stored === "direct") return "direct";
  } catch {
    /* Storage can be unavailable in a private session. */
  }
  return "preview";
}

export function saveOpenMode(mode: OpenMode): OpenMode {
  try {
    localStorage.setItem(HOVER_OPEN_KEY, mode);
  } catch {
    /* Keep the preference for this session. */
  }
  return mode;
}

export function isoWeekKey(date = new Date()): string {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

export function readWeekStats(date = new Date()): CompanionWeekStats {
  const week = isoWeekKey(date);
  try {
    const parsed = JSON.parse(localStorage.getItem(STATS_KEY) || "null");
    if (parsed && parsed.week === week) {
      return {
        week,
        actions: Number(parsed.actions) || 0,
        savedChars: Number(parsed.savedChars) || 0,
        pocketCatches: Number(parsed.pocketCatches) || 0,
      };
    }
  } catch {
    /* Ignore malformed storage. */
  }
  return { week, actions: 0, savedChars: 0, pocketCatches: 0 };
}

export function recordCompanionActivity(
  delta: { actions?: number; savedChars?: number; pocketCatches?: number },
  date = new Date(),
): CompanionWeekStats {
  const current = readWeekStats(date);
  const next: CompanionWeekStats = {
    week: current.week,
    actions: current.actions + (delta.actions ?? 0),
    savedChars: current.savedChars + Math.min(5000, Math.max(0, delta.savedChars ?? 0)),
    pocketCatches: current.pocketCatches + (delta.pocketCatches ?? 0),
  };
  try {
    localStorage.setItem(STATS_KEY, JSON.stringify(next));
  } catch {
    /* Ignore storage errors. */
  }
  return next;
}
