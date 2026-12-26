// Local zero-network clipboard content sensing for instant one-click companion & panel actions.

export type SenseKind = "timestamp" | "json" | "url" | "sensitive";

export interface ClipboardSense {
  kind: SenseKind;
  badge: string;
  title: string;
  preview: string;
  actionLabel: string;
  output: string;
}

const SENSE_STORAGE_KEY = "at-hand-clipboard-sense";

export function readSenseEnabled(): boolean {
  try {
    return localStorage.getItem(SENSE_STORAGE_KEY) !== "0";
  } catch {
    return true;
  }
}

export function saveSenseEnabled(enabled: boolean): boolean {
  try {
    localStorage.setItem(SENSE_STORAGE_KEY, enabled ? "1" : "0");
  } catch {
    /* Ignore storage errors. */
  }
  return enabled;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatLocalDate(ms: number, includeMs: boolean): string {
  const d = new Date(ms);
  const base = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(
    d.getHours(),
  )}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
  if (includeMs && d.getMilliseconds() > 0) {
    return `${base}.${String(d.getMilliseconds()).padStart(3, "0")}`;
  }
  return base;
}

function detectTimestamp(trimmed: string): ClipboardSense | null {
  if (!/^\d{10}$|^\d{13}$/.test(trimmed)) return null;
  const isMs = trimmed.length === 13;
  const num = Number(trimmed);
  const ms = isMs ? num : num * 1000;
  // Reasonable timestamp range: 1990-01-01 to 2100-01-01
  if (ms < 631_152_000_000 || ms > 4_102_444_800_000) return null;
  const formatted = formatLocalDate(ms, isMs);
  return {
    kind: "timestamp",
    badge: isMs ? "毫秒时间戳" : "Unix 时间戳",
    title: formatted,
    preview: "一键复制可读本地时间",
    actionLabel: "复制时间",
    output: formatted,
  };
}

const TRACKING_PARAM_SET = new Set([
  "spm",
  "spm_id_from",
  "fbclid",
  "gclid",
  "yclid",
  "msclkid",
  "vd_source",
  "share_source",
  "share_medium",
  "share_plat",
  "share_session_id",
  "share_tag",
  "share_times",
  "share_token",
  "bbid",
  "from",
  "from_source",
  "ref",
  "ref_src",
  "igshid",
  "si",
  "_t",
  "mc_cid",
  "mc_eid",
  "sc_channel",
  "scm",
  "pvid",
  "algo_pvid",
  "wx_header",
  "chksm",
  "mpshare",
  "scene",
  "srcid",
  "sharer_shareinfo",
  "sharer_shareinfo_first",
]);

function isTrackingParam(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.startsWith("utm_") || TRACKING_PARAM_SET.has(lower);
}

function detectTrackingUrl(trimmed: string): ClipboardSense | null {
  if (!/^https?:\/\/\S+$/i.test(trimmed) || trimmed.length > 2500) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  const keys = Array.from(parsed.searchParams.keys());
  if (!keys.length) return null;
  let removed = 0;
  for (const key of new Set(keys)) {
    if (isTrackingParam(key)) {
      removed += parsed.searchParams.getAll(key).length;
      parsed.searchParams.delete(key);
    }
  }
  if (!removed) return null;
  const cleaned = parsed.toString();
  if (cleaned === trimmed) return null;
  return {
    kind: "url",
    badge: "链接净化",
    title: `含 ${removed} 个追踪参数`,
    preview: cleaned,
    actionLabel: "复制净链",
    output: cleaned,
  };
}

function detectCompactJson(trimmed: string): ClipboardSense | null {
  if (trimmed.length < 10 || trimmed.length > 12_000) return null;
  const first = trimmed[0];
  const last = trimmed[trimmed.length - 1];
  if (!((first === "{" && last === "}") || (first === "[" && last === "]"))) return null;
  if (trimmed.includes("\n")) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const pretty = JSON.stringify(parsed, null, 2);
  if (!pretty || pretty === trimmed || !pretty.includes("\n")) return null;
  const summary = Array.isArray(parsed)
    ? `数组 · 共 ${parsed.length} 项`
    : `对象 · 含 ${Object.keys(parsed as Record<string, unknown>).length} 个字段`;
  return {
    kind: "json",
    badge: "压缩 JSON",
    title: summary,
    preview: pretty.split("\n").slice(0, 2).join(" "),
    actionLabel: "格式化复制",
    output: pretty,
  };
}

function luhnValid(digits: string): boolean {
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48;
    if (n < 0 || n > 9) return false;
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

function detectSensitive(trimmed: string): ClipboardSense | null {
  if (trimmed.length < 6 || trimmed.length > 4000) return null;
  if (/^https?:\/\/\S+$/i.test(trimmed)) return null;

  const found = new Set<string>();
  let masked = trimmed;

  // 18-digit Chinese ID card
  masked = masked.replace(
    /(?<!\d)([1-9]\d{5})((?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01]))(\d{3}[\dXx])(?!\d)/g,
    (_m, head: string, _birth: string, tail: string) => {
      found.add("身份证号");
      return `${head}********${tail}`;
    },
  );

  // 11-digit Chinese mainland mobile phone
  masked = masked.replace(/(?<!\d)(1[3-9]\d)\d{4}(\d{4})(?!\d)/g, (_m, head: string, tail: string) => {
    found.add("手机号");
    return `${head}****${tail}`;
  });

  // Luhn-valid 16–19 digit bank card numbers
  masked = masked.replace(/(?<!\d)(\d{4})(\d{8,11})(\d{4})(?!\d)/g, (full: string, head: string, mid: string, tail: string) => {
    if (!luhnValid(full)) return full;
    found.add("银行卡号");
    return `${head}${"*".repeat(mid.length)}${tail}`;
  });

  // Email addresses
  masked = masked.replace(
    /\b([A-Za-z0-9._%+-]{1,2})[A-Za-z0-9._%+-]+(@[A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g,
    (_m, head: string, domain: string) => {
      found.add("邮箱");
      return `${head}***${domain}`;
    },
  );

  if (!found.size || masked === trimmed) return null;
  const labels = Array.from(found).join(" · ");
  return {
    kind: "sensitive",
    badge: "隐私脱敏",
    title: `含${labels}`,
    preview: masked.split(/\r?\n/, 1)[0],
    actionLabel: "脱敏复制",
    output: masked,
  };
}

/** Detect high-signal local clipboard transformations with strict low-false-positive rules. */
export function detectClipboardSense(raw: string): ClipboardSense | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return (
    detectTimestamp(trimmed) ||
    detectTrackingUrl(trimmed) ||
    detectCompactJson(trimmed) ||
    detectSensitive(trimmed)
  );
}
