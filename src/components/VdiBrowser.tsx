import { useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import {
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  Check,
  Copy,
  FileImage,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderOpen,
  History,
  Plus,
  Trash2,
} from "lucide-react";
import { overPocket } from "../pocket";
import { api, isTauriEnv } from "../api";
import { formatFileSize, relativeTime } from "../launcher";

export const basename = (path: string) => path.split(/[\\/]/).pop() || path;
type Entry = { path: string; folder: boolean; size?: number; modifiedAt?: number };

// Ignore a late directory response when the user changes folder or closes the pane.
function useListing(
  root: string,
  path: string,
  target: boolean,
  filter = "",
  refreshKey = 0,
  sortMode: "newest" | "name" = "name",
) {
  const [limit, setLimit] = useState(100);
  const [rows, setRows] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("正在读取…");
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setMessage("正在读取…");
    setLimit(100);
    const request = root
      ? api.listVdiFolder(root, path, target)
      : api
          .searchAll("", "files", "all", [])
          .then(({ files }) =>
            files.map(({ path, size, modifiedAt }) => ({ path, folder: false, size, modifiedAt })),
          );
    request
      .then((items) => {
        if (!alive) return;
        setRows(items);
        setLoading(false);
        setMessage(items.length ? "" : root ? "文件夹为空" : "暂无最近文件，请选择本机文件夹");
      })
      .catch((error) => {
        if (alive) {
          setRows([]);
          setLoading(false);
          setMessage(String(error));
        }
      });
    return () => {
      alive = false;
    };
  }, [root, path, target, refreshKey]);
  // Large download folders should not mount thousands of interactive rows on the first paint.
  const keyword = filter.trim().toLowerCase();
  const filtered = keyword
    ? rows.filter((row) => basename(row.path).toLowerCase().includes(keyword))
    : rows;
  const matches = target
    ? [...filtered].sort((a, b) => {
        if (sortMode === "newest") {
          const diff = (b.modifiedAt ?? 0) - (a.modifiedAt ?? 0);
          if (diff !== 0) return diff;
        }
        if (a.folder !== b.folder) return a.folder ? -1 : 1;
        return basename(a.path).toLowerCase().localeCompare(basename(b.path).toLowerCase());
      })
    : filtered;
  const more = limit < matches.length && (
    <button className="vdi-add w-full" onClick={() => setLimit((count) => count + 100)}>
      加载更多 · 还有 {matches.length - limit} 项
    </button>
  );
  return {
    rows: matches.slice(0, limit),
    total: matches.length,
    loading,
    message: message || (!matches.length ? "没有匹配的文件或文件夹" : ""),
    more,
  };
}

// File colors remain stable across companion themes.
export function EntryIcon({ path, folder }: Entry) {
  if (folder) return <Folder size={17} fill="#ffdc89" color="#ae7113" />;
  if (/\.(xlsx?|csv)$/i.test(path)) return <FileSpreadsheet size={17} color="#12835c" />;
  if (/\.(png|webp|jpe?g|gif)$/i.test(path)) return <FileImage size={17} color="#8756ba" />;
  return <FileText size={17} color={/\.pdf$/i.test(path) ? "#cb5350" : "#3576c5"} />;
}

// Live listing of files already inside the VDI target directory, with quick path copy, locate and delete.
export function Inbox({
  folder,
  filter = "",
  refreshKey = 0,
  embedded = false,
  onPickFiles,
  onReport,
  onRefresh,
}: {
  /** Confirmed or explicitly chosen import path. */ folder: string;
  /** Optional filename filter synced with the launcher search field. */ filter?: string;
  /** Increment to re-read directory contents after delivery or panel focus. */ refreshKey?: number;
  /** Render inline below the pending delivery list without creating a nested scroll box. */ embedded?: boolean;
  /** Optional quick trigger to add files when viewing existing items. */ onPickFiles?: () => void;
  /** Surface deletion errors in the VDI status banner. */ onReport?: (error: string) => void;
  /** Notify parent to bump shared inbox refresh state after deletion. */ onRefresh?: () => void;
}) {
  const [sortMode, setSortMode] = useState<"newest" | "name">("newest");
  const [copiedPath, setCopiedPath] = useState("");
  const [confirmPath, setConfirmPath] = useState("");
  const [deletingPath, setDeletingPath] = useState("");
  const [localRefresh, setLocalRefresh] = useState(0);
  useEffect(() => {
    setConfirmPath("");
  }, [folder, filter]);
  const { rows, total, loading, message, more } = useListing(
    folder,
    folder,
    true,
    filter,
    refreshKey + localRefresh,
    sortMode,
  );
  const desktop = isTauriEnv();

  function copyInboxPath(path: string) {
    void api
      .copyText(path)
      .then(() => {
        setCopiedPath(path);
        window.setTimeout(() => setCopiedPath((prev) => (prev === path ? "" : prev)), 1500);
      })
      .catch(() => {});
  }

  // Delete a confirmed item inside the VDI import directory and immediately refresh the listing.
  async function removeInboxEntry(path: string) {
    if (deletingPath) return;
    setDeletingPath(path);
    onReport?.("");
    try {
      await api.deleteVdiEntry(folder, path);
      setConfirmPath("");
      if (onRefresh) onRefresh();
      else setLocalRefresh((n) => n + 1);
    } catch (e) {
      onReport?.(String(e));
    } finally {
      setDeletingPath("");
    }
  }

  return (
    <div
      className={embedded ? "vdi-inbox-embedded" : "vdi-scroll vdi-inbox-list"}
      aria-label="目录已有文件"
    >
      <div className="vdi-inbox-bar">
        <span>目录已有文件{!loading ? ` (${total})` : ""}</span>
        <div className="vdi-inbox-controls">
          {total > 1 && (
            <button
              type="button"
              onClick={() => setSortMode((m) => (m === "newest" ? "name" : "newest"))}
              title={sortMode === "newest" ? "当前按最新修改排序，点击切换按名称" : "当前按名称排序，点击切换按最新修改"}
            >
              <ArrowUpDown size={12} />
              {sortMode === "newest" ? "最新" : "名称"}
            </button>
          )}
          {!embedded && onPickFiles && (
            <button type="button" onClick={onPickFiles} title="选择文件加入投递清单">
              <Plus size={13} />添加文件
            </button>
          )}
        </div>
      </div>
      {message && <p className="vdi-inbox-note">{message}</p>}
      {rows.map((row) => {
        const meta = [
          row.modifiedAt ? relativeTime(row.modifiedAt) : "",
          row.folder ? "文件夹" : row.size ? formatFileSize(row.size) : "",
        ]
          .filter(Boolean)
          .join(" · ");
        const confirming = confirmPath === row.path;
        const deleting = deletingPath === row.path;
        return (
          <div
            className="vdi-row vdi-inbox-row"
            key={row.path}
            data-confirm={confirming || undefined}
            title={desktop ? row.path + "（双击在文件夹中定位）" : row.path}
            onDoubleClick={() => {
              if (desktop && !confirming) void api.revealInFolder(row.path, row.folder).catch(() => {});
            }}
          >
            <EntryIcon {...row} />
            <div className="vdi-inbox-copy">
              <span className="truncate">{basename(row.path)}</span>
              {meta && <small className="truncate vdi-inbox-meta">{meta}</small>}
            </div>
            <div className="vdi-inbox-actions" onDoubleClick={(e) => e.stopPropagation()}>
              {confirming ? (
                <>
                  <button
                    type="button"
                    className="vdi-inbox-confirm"
                    disabled={deleting}
                    title={row.folder ? "永久删除此文件夹及其内容" : "永久删除此文件"}
                    onClick={() => void removeInboxEntry(row.path)}
                  >
                    {deleting ? "删除中…" : "确认删除"}
                  </button>
                  <button
                    type="button"
                    className="vdi-inbox-cancel"
                    disabled={deleting}
                    onClick={() => setConfirmPath("")}
                  >
                    取消
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    title={copiedPath === row.path ? "已复制路径" : "复制完整路径"}
                    aria-label={"复制路径 " + basename(row.path)}
                    onClick={() => copyInboxPath(row.path)}
                  >
                    {copiedPath === row.path ? <Check size={13} /> : <Copy size={13} />}
                  </button>
                  {desktop && (
                    <button
                      type="button"
                      title={row.folder ? "打开文件夹" : "在文件夹中定位"}
                      aria-label={(row.folder ? "打开文件夹 " : "定位 ") + basename(row.path)}
                      onClick={() => void api.revealInFolder(row.path, row.folder).catch(() => {})}
                    >
                      <FolderOpen size={13} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="vdi-inbox-del"
                    disabled={!!deletingPath}
                    title={row.folder ? "删除文件夹" : "删除文件"}
                    aria-label={"删除 " + basename(row.path)}
                    onClick={() => setConfirmPath(row.path)}
                  >
                    <Trash2 size={13} />
                  </button>
                </>
              )}
            </div>
          </div>
        );
      })}
      {more}
    </div>
  );
}

interface Props {
  /** Match names within this directory only. */
  filter: string;
  /** Changing folders starts with an unfiltered list. */
  clearFilter: () => void;
  /** Current queue, including successful transfers. */
  files: string[];
  /** Destination hit area for internal pointer drags. */
  target: RefObject<HTMLElement | null>;
  /** Stage paths without copying. */
  add: (paths: string[]) => void;
  /** Preserve folder identity even for names like photos.png. */
  stash: (paths: string[], folders: string[]) => void;
  /** Highlight the target during a valid drag. */
  highlight: (over: boolean) => void;
  /** Use the system multi-file dialog. */
  pickFiles: () => void;
  /** Show picker errors next to confirmation. */
  report: (error: string) => void;
}

export function VdiBrowser({
  files,
  filter,
  clearFilter,
  target,
  add,
  stash,
  highlight,
  pickFiles,
  report,
}: Props) {
  const [stack, setStack] = useState<string[]>([]);
  const root = stack[0] || "";
  const path = stack[stack.length - 1] || "";
  const { rows, message, more } = useListing(root, path, false, filter);
  const [selected, setSelected] = useState<string[]>([]);
  // Never transfer a selection that the current filter has hidden.
  useEffect(() => setSelected([]), [filter]);
  const queued = new Set(files);
  const chosen = selected.filter((item) => !queued.has(item));
  const grip = useRef<{ id: number; x: number; y: number; paths: string[]; folder: boolean; moved: boolean } | null>(
    null,
  );
  const [drag, setDrag] = useState<{ x: number; y: number; count: number; folder: boolean; pocket: boolean }>();
  const pane = useRef<HTMLElement>(null);

  // Never carry an invisible selection into another source directory.
  function navigate(next: string[]) {
    clearFilter();
    setStack(next);
    setSelected([]);
    report("");
  }
  // A cancelled system dialog preserves the source and its current selection.
  async function choose() {
    try {
      const folder = await api.pickVdiFolder(false);
      if (folder) navigate([folder]);
    } catch (e) {
      report(String(e));
    }
  }
  function stage(paths: string[]) {
    add(paths);
    setSelected([]);
  }
  // Only dropping inside the destination pane can change the queue.
  function over(e: PointerEvent) {
    const box = target.current?.getBoundingClientRect();
    return (
      !!box &&
      e.clientX >= box.left &&
      e.clientX < box.right &&
      e.clientY >= box.top &&
      e.clientY < box.bottom
    );
  }
  function end() {
    grip.current = null;
    setDrag(undefined);
    highlight(false);
  }
  // Pointer capture avoids conflicting with Tauri's native Finder/Explorer drop handler.
  function move(e: PointerEvent) {
    const current = grip.current;
    if (!current || e.pointerId !== current.id || !pane.current) return;
    if (!current.moved && Math.hypot(e.clientX - current.x, e.clientY - current.y) < 5) return;
    current.moved = true;
    const box = pane.current.getBoundingClientRect();
    setDrag({ x: e.clientX - box.left, y: e.clientY - box.top, count: current.paths.length,
      folder: current.folder, pocket: overPocket(e.clientX, e.clientY, current.folder) });
    highlight(!current.folder && over(e));
  }
  // Preserve a regular click until a drag passes the movement threshold.
  function finish(e: PointerEvent) {
    const current = grip.current;
    if (!current || e.pointerId !== current.id) return;
    if (current.moved) {
      if (overPocket(e.clientX, e.clientY, current.folder)) stash(current.paths, current.folder ? current.paths : []);
      else if (over(e)) {
        if (current.folder) report("文件夹请拖到顶部灵宠或随手口袋，VDI 仅支持文件");
        else stage(current.paths);
      }
    }
    end();
  }
  const suppressClick = useRef(false);

  // A chosen root and each nested row share the same threshold and drop destinations.
  function dragHandlers(paths: string[], folder: boolean) {
    return {
      onPointerDown(e: PointerEvent<HTMLButtonElement>) {
        if (e.button !== 0 || !e.isPrimary) return;
        suppressClick.current = false;
        e.currentTarget.setPointerCapture(e.pointerId);
        grip.current = { id: e.pointerId, x: e.clientX, y: e.clientY, paths, folder, moved: false };
      },
      onPointerMove: move,
      onPointerUp(e: PointerEvent<HTMLButtonElement>) {
        suppressClick.current = !!grip.current?.moved;
        finish(e);
      },
      onLostPointerCapture: end,
      onPointerCancel: end,
    };
  }
  return (
    <section ref={pane} aria-label="本机文件" className="vdi-source">
      <div className="vdi-heading">
        <strong>本机文件</strong>
        {root && (
          <button title="返回最近文件" aria-label="返回最近文件" onClick={() => navigate([])}>
            <History size={15} />
          </button>
        )}
        <button onClick={pickFiles} aria-label="添加文件" title="选择一个或多个文件">
          <Plus size={16} />
          添加文件
        </button>
      </div>
      <div className="vdi-location">
        {stack.length > 1 && (
          <button aria-label="上一级" title="返回上一级文件夹" onClick={() => navigate(stack.slice(0, -1))}>
            <ArrowUp size={15} />
          </button>
        )}
        <button title={path || "选择本机文件夹"} aria-label="选择本机文件夹"
          {...(path ? dragHandlers([path], true) : {})}
          onClick={(e) => { if (!path || !e.detail || !suppressClick.current) void choose(); }}>
          <FolderOpen size={16} />
          <span className="truncate">{path ? basename(path) : "最近文件"}</span>
          <small>{path ? "更换" : "选文件夹"}</small>
        </button>
      </div>
      <div id="vdi-source-list" key={path} className="vdi-scroll">
        {message && <p>{message}</p>}
        {rows.map((row) => {
          const active = chosen.includes(row.path);
          const added = queued.has(row.path);
          const paths = active ? chosen : [row.path];
          return (
            <button
              className="vdi-row"
              key={row.path}
              disabled={added}
              aria-pressed={row.folder ? undefined : active}
              title={row.path}
              {...dragHandlers(paths, row.folder)}
              onClick={(e) => {
                if (e.detail && suppressClick.current) return;
                if (row.folder) navigate([...stack, row.path]);
                else if (e.detail === 2) stage(paths);
                else
                  setSelected(
                    active ? chosen.filter((item) => item !== row.path) : [...chosen, row.path],
                  );
              }}
            >
              <EntryIcon {...row} />
              <span className="truncate">{basename(row.path)}</span>
              {added ? (
                <small>已添加</small>
              ) : active ? (
                <Check size={15} />
              ) : row.folder ? (
                <ArrowRight size={14} />
              ) : null}
            </button>
          );
        })}
        {more}
      </div>
      {chosen.length > 0 && (
        <button className="vdi-add" onClick={() => stage(chosen)}>
          添加选中的 {chosen.length} 个文件 <ArrowRight size={14} />
        </button>
      )}
      {drag && (
        <div className="vdi-ghost" data-pocket={drag.pocket} style={{ left: drag.x, top: drag.y }}>
          {drag.pocket ? "松开加入口袋" : drag.folder ? "拖到灵宠或随手口袋" : drag.count + " 个文件"}
        </div>
      )}
    </section>
  );
}
