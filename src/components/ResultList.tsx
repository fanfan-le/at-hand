import {
  Clipboard,
  FileText,
  Globe,
  MessageSquareText,
  Pin,
  Receipt,
  Server,
  Terminal,
  Search,
} from "lucide-react";
import type { UnifiedResult } from "../types";

const kinds = {
  ip: [Server, "IP"],
  url: [Globe, "网址"],
  command: [Terminal, "命令"],
  invoice: [Receipt, "开票"],
  snippet: [MessageSquareText, "话术"],
} as const;

function describe(entry: UnifiedResult) {
  if (entry.type === "file") {
    const { name, snippet, path, ocrUsed, ext } = entry.item;
    return {
      icon: FileText,
      label: ocrUsed ? "OCR" : ext,
      title: name,
      sub: snippet || path,
      kind: "file",
      pinned: false,
    };
  }
  if (entry.type === "clipboard") {
    const { content, createdAt, pinned } = entry.item;
    return {
      icon: Clipboard,
      label: "剪贴板",
      title: content,
      sub: new Date(createdAt * 1000).toLocaleString(),
      kind: "clip",
      pinned,
    };
  }
  const { title, kind, value, pinned } = entry.item;
  const [icon, label] = kinds[kind] ?? kinds.snippet;
  return { icon, label, title, sub: value, kind, pinned };
}

interface Props {
  entries: UnifiedResult[];
  index: number;
  select: (index: number) => void;
  execute: (entry: UnifiedResult) => void;
  empty: string;
  reset: () => void;
  resetLabel: string;
}

export function ResultList({ entries, index, select, execute, empty, reset, resetLabel }: Props) {
  if (!entries.length)
    return (
      <div className="empty">
        <Search size={24} />
        <strong>{empty}</strong>
        <button onClick={reset}>{resetLabel}</button>
      </div>
    );
  return (
    <div className="results" role="listbox" id="results" aria-label="搜索结果">
      {entries.map((entry, i) => {
        const { icon: Icon, label, title, sub, kind, pinned } = describe(entry);
        return (
          <div
            key={entry.type + entry.item.id}
            id={"result-" + i}
            role="option"
            aria-selected={i === index}
            className="result"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => select(i)}
            onDoubleClick={() => execute(entry)}
          >
            <span className={"type-icon " + kind}>
              <Icon size={17} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <strong className="truncate">{title}</strong>
                {pinned && <Pin size={11} className="shrink-0 text-amber-800" aria-label="已置顶" />}
              </div>
              <div className="truncate subtitle">{sub}</div>
            </div>
            <span className="kind-label">{label}</span>
          </div>
        );
      })}
    </div>
  );
}
