import type { UnifiedResult } from "./types";

export type RecordEntry = Exclude<UnifiedResult, { type: "file" }>;
export const separators = { line: "换行", paragraph: "空行", comma: "逗号", tab: "制表符" };
export type Separator = keyof typeof separators;
const joins: Record<Separator, string> = { line: "\n", paragraph: "\n\n", comma: ", ", tab: "\t" };

// Set insertion order is the copy order. Deselecting then reselecting moves an item to the end.
export function orderedRecords(entries: RecordEntry[], checked: Set<string>) {
  const byId = new Map(entries.map((entry) => [entry.item.id, entry]));
  return Array.from(checked, (id) => byId.get(id)).filter((entry) => entry !== undefined);
}

// Copy actual values, including URLs and multiline snippets. Preserve internal whitespace.
export function combineRecords(entries: RecordEntry[], separator: Separator, unique: boolean) {
  const values = entries.map((entry) =>
    entry.type === "quick" ? entry.item.value : entry.item.content,
  );
  return (unique ? Array.from(new Set(values)) : values).join(joins[separator]);
}

// Only match explicit addresses. Consume the URL first so its host is never repeated as an IP.
// Copies preserve case, query strings and percent escapes. No DNS lookup or navigation.
export function addresses(text: string) {
  const matches = new Map<string, string>();
  const pattern =
    /https?:\/\/[^\s<>"'，。；！？、【】（）「」“”]+|[a-z0-9._%+-]{1,64}@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,63}\b|(?<![\w.])(?:\d{1,3}\.){3}\d{1,3}(?::\d{1,5})?(?![\w.]|:\d)/gi;
  for (const [raw] of text.matchAll(pattern)) {
    const value = raw.replace(/[.,;!]+$/, "").replace(/\)$/, (end) => (raw.includes("(") ? end : ""));
    if (/^https?:/i.test(value)) {
      try {
        if (!new URL(value).hostname) continue;
      } catch {
        continue;
      }
      matches.set(value, "链接");
    } else if (value.includes("@")) {
      matches.set(value, "邮箱");
    } else {
      const [host, port] = value.split(":");
      if (host.split(".").some((octet) => Number(octet) > 255) || (port && Number(port) > 65535))
        continue;
      matches.set(value, "IP");
    }
  }
  return Array.from(matches, ([value, label]) => ({ value, label }));
}
