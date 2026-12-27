import {
  Clipboard,
  FileText,
  FileSpreadsheet,
  FileImage,
  FolderOpen,
  Globe,
  MessageSquareText,
  Bookmark,
  Receipt,
  Server,
  Terminal,
  Search,
  ArrowUpRight,
  Check,
  ChevronRight,
  Copy,
  NotebookPen,
  Plus,
  type LucideIcon,
} from "lucide-react";
import { useSyncExternalStore } from "react";
import { cachedIcon, sitePage, subscribeIcons } from "../siteIcons";
import type { UnifiedResult } from "../types";
import { PixelIcon } from "./PixelIcon";
import { QuickTags } from "./QuickTags";
import { highlightParts, isMac, primaryLabel, relativeTime } from "../launcher";

const kinds = {
  ip: [Server, "地址"],
  url: [Globe, "网址"],
  command: [Terminal, "命令"],
  invoice: [Receipt, "开票"],
  snippet: [MessageSquareText, "文本"],
} as const;

export function describe(entry: UnifiedResult, searching: boolean) {
  if (entry.type === "file") {
    const { name, snippet, path, ocrUsed, ext, modifiedAt } = entry.item;
    const isDir = ext === "dir";
    const image = ["png", "jpeg", "jpg", "webp", "bmp"].includes(ext);
    const sheet = ["xls", "xlsx", "csv", "tsv", "ods"].includes(ext);
    const folder = path.split(/[\\/]/).slice(-3, -1).filter(Boolean).join(" / ");
    return {
      icon: isDir ? FolderOpen : sheet ? FileSpreadsheet : image ? FileImage : FileText,
      label: isDir ? "文件夹" : ext.toUpperCase() + (ocrUsed ? " · OCR" : ""),
      title: name,
      sub:
        searching && snippet ? snippet : [folder, relativeTime(modifiedAt)].filter(Boolean).join(" · "),
      kind: isDir ? "file" : sheet ? "sheet" : image ? "image" : ext === "pdf" ? "pdf" : "file",
      pinned: false,
    };
  }
  if (entry.type === "clipboard") {
    const { content, createdAt, pinned } = entry.item;
    return {
      icon: Clipboard,
      label: "剪贴板",
      title: content,
      sub: relativeTime(createdAt) + "复制",
      kind: "clip",
      pinned,
    };
  }
  const { title, kind, value, pinned } = entry.item;
  const [icon, label] = kinds[kind] ?? kinds.snippet;
  return { icon, label, title, sub: value.split(/\r?\n/, 1)[0], kind, pinned };
}

interface Props {
  arcade: boolean;
  entries: UnifiedResult[];
  /** Search existing labels from the row without launching the record. */
  searchTag?: (tag: string) => void;
  index: number;
  select: (index: number) => void;
  /** Right-click should act on this row, even when a different result is selected. */
  context: (entry:UnifiedResult, index:number, x:number, y:number)=>void;
  execute: (entry: UnifiedResult) => void;
  /** Recent and saved results expose a direct copy action alongside opening a URL or file. */
  copy?: (entry: UnifiedResult, target?: HTMLElement | null) => void;
  /** Key (`type + id`) of the most recently copied row so its copy icon morphs into a checkmark. */
  copiedKey?: string;
  /** Raw search string for highlighting matched terms inside titles and subtitles. */
  query?: string;
  /** Expand a directory path in-place into the search input (Tab drill-down). */
  enterFolder?: (path: string) => void;
  /** Offer saving the unmatched search term directly as a new quick item. */
  createFromQuery?: () => void;
  empty: string;
  reset: () => void;
  resetLabel: string;
  pending: boolean;
  searching: boolean;
  home: boolean;
  configure: () => void;
}

function Highlight({ text, query }: { text: string; query?: string }) {
  if (!query) return <>{text}</>;
  const parts = highlightParts(text, query);
  if (parts.length === 1 && !parts[0].hit) return <>{text}</>;
  return (
    <>
      {parts.map((part, i) =>
        part.hit ? (
          <mark key={i} className="match-hit">
            {part.text}
          </mark>
        ) : (
          <span key={i}>{part.text}</span>
        ),
      )}
    </>
  );
}

function Glyph({ kind, icon: Icon, arcade }: { kind: string; icon: LucideIcon; arcade?: boolean }) {
  const pixel = kind === "clip" || kind === "invoice" ? kind : kind === "pdf" || kind === "file" ? "file" : null;
  return (
    <span className={"type-icon " + kind}>
      {arcade && pixel ? <PixelIcon name={pixel} /> : <Icon size={17} strokeWidth={1.9} />}
    </span>
  );
}

// Read only cached data during search, including for imported records and keyboard navigation.
function WebsiteGlyph({ value }: { /** Saved URL, never the display title or clipboard text. */ value: string }) {
  const page = sitePage(value);
  const png = useSyncExternalStore(subscribeIcons, () => cachedIcon(page));
  return png ? (
    <span className="type-icon url site-icon"><img src={png} alt="" draggable={false} /></span>
  ) : <Glyph kind="url" icon={Globe} />;
}

export function ResultList({
  arcade,
  entries,
  searchTag,
  index,
  select,
  execute,
  copy,
  copiedKey,
  query,
  enterFolder,
  createFromQuery,
  context,
  empty,
  reset,
  resetLabel,
  searching,
  pending,
  home,
  configure,
}: Props) {
  if (!entries.length) {
    if (pending)
      return (
        <div className="empty" role="status">
          正在查找…
        </div>
      );
    return (
      <div className="empty">
        {home ? <Glyph kind="file" icon={NotebookPen} /> : <Search size={21} />}
        <strong>{empty}</strong>
        {home && <p>留下一句常用回复，或选一个经常用的文件夹。</p>}
        <div className="flex gap-2">
          <button onClick={reset}>{resetLabel}</button>
          {home && <button onClick={configure}>选择文件夹</button>}
          {!home && searching && createFromQuery && (
            <button onClick={createFromQuery} className="inline-flex items-center gap-1">
              <Plus size={13} />存为常用
            </button>
          )}
        </div>
      </div>
    );
  }
  return (
    <div className="results" role="listbox" id="results" aria-label="搜索结果">
      {entries.map((entry, i) => {
        const { icon, label, title, sub, kind, pinned } = describe(entry, searching);
        const hotkey = i < 9 ? (isMac ? "⌥" : "Alt+") + (i + 1) : "";
        const isDir = entry.type === "file" && entry.item.ext === "dir";
        const rowKey = entry.type + entry.item.id;
        const justCopied = copiedKey === rowKey;
        const open = entry.type === "file" || (entry.type === "quick" && entry.item.kind === "url");
        const primary = primaryLabel(entry);
        const copyLabel = entry.type === "file" ? "复制文件路径" : open ? "复制链接" : primary;
        const activeQuery = searching ? query : "";
        return (
          <div
            key={rowKey}
            id={"result-" + i}
            role="option"
            aria-selected={i === index}
            className="result"
            aria-keyshortcuts={i < 9 ? "Alt+" + (i + 1) : undefined}
            onMouseDown={(e) => e.preventDefault()}
            onContextMenu={e => {
              e.preventDefault();
              context(entry,i,e.clientX,e.clientY);
            }}
            onClick={() => select(i)}
            onDoubleClick={() => execute(entry)}
          >
            {entry.type === "quick" && entry.item.kind === "url"
              ? <WebsiteGlyph value={entry.item.value} />
              : <Glyph kind={kind} icon={icon} arcade={arcade} />}
            <div className="row-copy min-w-0 flex-1">
              <div className="row-title">
                <strong className="truncate">
                  <Highlight text={title.slice(0, 210)} query={activeQuery} />
                </strong>
                {entry.type === "quick" && <QuickTags tags={entry.item.tags} onSelect={searchTag} limit={2}/>}
                {pinned && (
                  <Bookmark
                    size={12}
                    className="shrink-0 text-accent"
                    fill="currentColor"
                    aria-label="已置顶"
                  />
                )}
              </div>
              <div className="truncate subtitle">
                <Highlight text={sub.slice(0, 210)} query={activeQuery} />
              </div>
            </div>
            <span className="kind-label">{label}</span>
            <span className="row-actions" onClick={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}>
              {isDir && enterFolder && (
                <button
                  type="button"
                  className="row-action"
                  aria-label="展开查看子目录"
                  title="展开查看子目录 (Tab)"
                  onClick={(e) => {
                    if (e.detail <= 1) enterFolder(entry.item.path);
                  }}
                >
                  <ChevronRight size={15} />
                </button>
              )}
              {open || !copy ? (
                <button type="button" className="row-action" aria-label={primary}
                  title={[primary, hotkey].filter(Boolean).join(" · ")}
                  onClick={(e) => { if (e.detail <= 1) execute(entry); }}>
                  {hotkey && <small>{hotkey}</small>}
                  {open ? <ArrowUpRight size={15} /> : arcade ? <PixelIcon name="copy" size={13} /> : <Copy size={14} />}
                </button>
              ) : hotkey && <small aria-hidden="true">{hotkey}</small>}
              {copy && (
                <button type="button" className="row-action" data-copied={justCopied || undefined}
                  aria-label={justCopied ? "已复制" : copyLabel}
                  title={justCopied ? "已复制" : open || !hotkey ? copyLabel : copyLabel + " · " + hotkey}
                  onClick={(e) => {
                    if (e.detail <= 1) copy(entry, e.currentTarget.closest<HTMLElement>(".result"));
                  }}>
                  {justCopied ? (
                    <Check size={14} className="copy-check-pop" />
                  ) : arcade ? (
                    <PixelIcon name="copy" size={13} />
                  ) : (
                    <Copy size={14} />
                  )}
                </button>
              )}
            </span>
          </div>
        );
      })}
    </div>
  );
}
