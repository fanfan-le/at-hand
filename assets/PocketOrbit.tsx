import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronRight, Copy, GripVertical, Paperclip, Search, Trash2, X } from "lucide-react";
import { compactName, emptySelection, filterTray, keepRecent, pocketName, pocketTray, selectAllItems, toggleTrayItem, trayDragPaths, type Edge } from "./pocketTray";
import "./pocket-orbit.css";

// A new reference triggers one nod. Deletion, reopening and hovering never replay it.
export function usePocketCatch(count: number) {
  const previous = useRef(count);
  const [caught, setCaught] = useState(false);
  useEffect(() => {
    if (count > previous.current) setCaught(true);
    previous.current = count;
  }, [count]);
  useEffect(() => {
    if (!caught) return;
    const timer = window.setTimeout(() => setCaught(false), 540);
    return () => clearTimeout(timer);
  }, [caught]);
  return caught;
}

type Props = {
  /** AppKit points are local to the WebView, including when another app is active. */
  pointer?: React.MutableRefObject<((x: number, y: number) => void) | null>;
  receiving?: boolean;
  /** Total pocket size, including items outside the viewport. */
  count: number;
  /** Most recently added paths, newest first. */
  recent: string[];
  /** Directory paths from the native drop or preview, independent of their suffix. */
  folders?: ReadonlySet<string>;
  /** Edge occupied by the pet. The website preview sits at the right edge. */
  side?: Edge;
  /** Recalculate after a native horizontal resize or a move between monitor edges. */
  offsetX?: number;
  /** Remeasure after the native resize updates the pet's vertical offset. */
  offsetY?: number;
  /** Cancel normal hover and reserve native space only while browsing files. */
  expand?: (open: boolean, large: boolean, searchable: boolean) => void;
  /** Open the full pocket for filtering and batch operations. */
  open: () => void;
  /** Use the native file manager. The website preview can only copy demo paths. */
  reveal?: (path: string) => Promise<void>;
  /** Copy one path or newline-separated selected paths. */
  copy: (path: string) => Promise<void>;
  /** Remove one snapshot of references without opening the panel or touching originals. */
  remove: (paths: string[]) => Promise<void>;
  /** Native desktop only. Browsers cannot offer filesystem references to other apps. */
  dragFiles?: (paths: string[]) => Promise<void>;
};

// Use the extension for recognition at a glance. A file is never read or opened on hover.
function describe(path: string, folder = false) {
  const name = pocketName(path);
  if (folder) return { name, suffix: "目录", tone: "gold" };
  const extension = name.match(/\.([a-z0-9]{1,8})$/i);
  const suffix = extension?.[1].toUpperCase() || "FILE";
  const image = /^(PNG|JPG|JPEG|WEBP|GIF|BMP|HEIC|SVG)$/.test(suffix);
  const tone = image ? "image" : /^(PDF|PPTX?)$/.test(suffix) ? "red"
    : /^(XLSX?|CSV)$/.test(suffix) ? "green" : /^(ZIP|RAR|7Z)$/.test(suffix) ? "gold" : "blue";
  return { name, suffix: suffix.slice(0, 4), tone };
}

// A folded sheet keeps its format legible on light and dark desktops without reading file contents.
function PocketFile({ suffix, tone }: ReturnType<typeof describe>) {
  const id = useId().replace(/:/g, "");
  const folder = suffix === "目录";
  return (
    <svg viewBox="0 0 36 40" data-tone={tone} aria-hidden="true" className="orbit-paper">
      <defs>
        <linearGradient id={id} x2=".65" y2="1">
          <stop stopColor="var(--paper-light)"/>
          <stop offset="1" stopColor="var(--paper-dark)"/>
        </linearGradient>
      </defs>
      {folder ? <>
        <path fill="#f09e23" d="M2 11Q2 7 6 7H14L18 11H30Q34 11 34 15V30Q34 34 30 34H6Q2 34 2 30Z"/>
        <rect x="5" y="13" width="26" height="16" rx="2" fill="white"/>
        <rect x="1" y="16" width="34" height="18" rx="4" fill={"url(#" + id + ")"}/>
      </> : <>
        <path fill={"url(#" + id + ")"} stroke="#ffffffbd" strokeWidth=".8"
          d="M10 2H22L32 12V33Q32 38 27 38H10Q5 38 5 33V7Q5 2 10 2Z"/>
        <path d="M22 2V9Q22 12 25 12H32" fill="#ffffffb8"/>
        <path d="M10 11H17M10 15H23" stroke="#ffffffbf" strokeWidth="1.6" strokeLinecap="round"/>
        <rect x="1" y="20" width="30" height="13.5" rx="3.5" fill="var(--paper-dark)"/>
        <text x="16" y="29.8" textAnchor="middle" fill="white" fontFamily="system-ui,sans-serif"
          fontSize={suffix.length >= 4 ? 8 : 9} fontWeight="800">{suffix}</text>
      </>}
    </svg>
  );
}

// All labels in one webview use the same measurement context, including the 50-item case.
let textMetrics: CanvasRenderingContext2D | null;

// Measure in the current system font so CJK, emoji and narrow Latin letters share two lines.
function CompactLabel({ name }: {
  /** Basename only. Keep directory paths out of the floating preview. */
  name: string;
}) {
  const label = useRef<HTMLSpanElement>(null);
  const [text, setText] = useState(name);
  useLayoutEffect(() => {
    const el = label.current!;
    const ctx = (textMetrics ??= document.createElement("canvas").getContext("2d"));
    if (!ctx) return;
    const measure = () => {
      const width = el.clientWidth;
      if (!width) return;
      const font = getComputedStyle(el);
      ctx.font = font.fontWeight + " " + font.fontSize + " " + font.fontFamily;
      setText(compactName(name, value => ctx.measureText(value).width <= width - 2));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [name]);
  return <span ref={label} className="orbit-label" data-short={text.replace("\n", "") !== name}>{text}</span>;
}

// The badge and tray are siblings of the pet so file clicks never trigger its drag or launcher.
export function PocketOrbit({ pointer, receiving, count, recent, folders, side = "right", offsetX, offsetY, expand, open, reveal, copy, remove, dragFiles }: Props) {
  const [visible, setVisible] = useState(false);
  const [hovered, hover] = useState("");
  const [selection, setSelection] = useState(emptySelection);
  const [status, report] = useState("");
  const [placement, place] = useState<ReturnType<typeof pocketTray>>();
  const anchorRef = useRef<HTMLDivElement>(null);

  const leave = useRef<number>();
  const clearItem = useRef<number>();
  const pending = useRef(false);
  const clicked = useRef(false);
  const dismissed = useRef(false);
  const grip = useRef<{ id: number; x: number; y: number }>();
  const dragged = useRef(false);
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const searchable = count > 10 || query.length > 0;
  const dense = count > 3 || searchable;
  const items = useMemo(() => filterTray(recent, query), [recent, query]);
  const multi = count > 1;
  const selected = multi ? keepRecent(selection, items) : emptySelection;
  const picked = selected.paths.length;
  const hasBatch = picked > 0;
  const summary = query.trim() ? "匹配 " + items.length + " / " + count : "随手口袋 · " + count;
  // Batch copies follow the displayed order, even after reverse or Shift selection.
  const batch = items.filter(path => selected.paths.includes(path));

  // Search never leaves invisible selections behind, including when the same result reappears.
  function filter(value: string) {
    setQuery(value);
    setSelection(emptySelection);
    hover("");
    report("");
    if (list.current) list.current.scrollTop = 0;
  }

  useLayoutEffect(() => {
    if (selected !== selection) setSelection(selected);
  }, [selection, selected]);

  // Select all matches, including rows outside the scroll area.
  function selectAll() {
    if (pending.current) return;
    report("");
    setSelection(selectAllItems(items));
  }

  function toggleItem(path: string, shift: boolean) {
    if (pending.current) return;
    report("");
    setSelection(toggleTrayItem(selected, items, path, shift));
  }

  // On a non-key macOS webview the system tooltip may never appear. Show a non-interactive
  // preview over the other rows, keeping the search field and bulk actions visible.
  const [peek, setPeek] = useState<{ name: string; above: boolean }>();
  useLayoutEffect(() => {
    setPeek(undefined);
    if (!visible || !dense || !hovered || !list.current) return;
    const row = list.current.querySelector<HTMLElement>(".orbit-item[data-active=true]");
    if (!row?.querySelector(".orbit-label[data-short=true]")) return;
    const bounds = list.current.getBoundingClientRect();
    const above = row.getBoundingClientRect().top + row.offsetHeight / 2 > bounds.top + bounds.height / 2;
    const timer = window.setTimeout(() => {
      if (!grip.current && !pending.current) setPeek({ name: pocketName(hovered), above });
    }, 320);
    return () => clearTimeout(timer);
  }, [hovered, dense, visible, placement]);

  // The initial placement mounts the rows. Observe small lists as their names wrap
  // so the tray fits the actual content without resizing the native window or moving the pet.
  const trayMounted = visible && !!placement;
  useLayoutEffect(() => {
    if (!visible) return;
    const anchor = anchorRef.current!;
    const stage = anchor.closest(".rest-desktop");
    const rows = dense ? [] : Array.from(anchor.querySelectorAll(".orbit-item"));
    const measure = () => {
      const bounds = stage?.getBoundingClientRect() ??
        { left: 0, top: 0, width: innerWidth, height: innerHeight };
      if (bounds.width < 200 || bounds.height < 180) return place(undefined);
      const rowsHeight = rows.reduce((sum, row) => sum + row.getBoundingClientRect().height, 0);
      place(pocketTray(anchor.getBoundingClientRect(), bounds, count, rowsHeight, hasBatch, searchable));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stage ?? document.documentElement);
    observer.observe(anchor);
    rows.forEach(row => observer.observe(row));
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [visible, trayMounted, side, recent, count, dense, searchable, hasBatch, offsetX, offsetY]);

  // Recompute the native frame only at density thresholds, never on each keystroke.
  useEffect(() => {
    if (visible) expand?.(true, dense, searchable);
  }, [visible, expand, dense, searchable]);

  // Retract even when a native drag, screenshot, or the last removal unmounts the badge.
  useEffect(() => {
    if (!visible) return;
    const blur = () => {
      if (search.current && !grip.current && !pending.current) setVisible(false);
    };
    const esc = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.isComposing) setVisible(false);
    };
    // Removing the hovered row can swallow pointerleave in both WebKit and Chromium.
    const track = (event: PointerEvent) => {
      if (grip.current) return;
      if (anchorRef.current?.contains(event.target as Node)) keepOpen();
      else retractAfterLeave();
    };
    window.addEventListener("pointermove", track, true);
    window.addEventListener("keydown", esc);
    window.addEventListener("blur", blur);
    return () => {
      keepOpen();
      clearTimeout(clearItem.current);
      clearItem.current = undefined;
      window.removeEventListener("keydown", esc);
      window.removeEventListener("pointermove", track, true);
      window.removeEventListener("blur", blur);
      expand?.(false, false, false);
    };
  }, [visible, expand]);

  function keepOpen() {
    clearTimeout(leave.current);
    leave.current = undefined;
  }

  function showTray() {
    keepOpen();
    if (visible || receiving) return;
    clicked.current = false;
    setQuery("");
    setSelection(emptySelection);
    place(undefined);
    hover("");
    report("");
    setVisible(true);
  }

  // WebKit sends pointerenter before click. The first click keeps a hover preview open.
  function toggleTray() {
    if (visible && clicked.current) {
      dismissed.current = true;
      setVisible(false);
      return;
    }
    showTray();
    clicked.current = true;
  }

  // The native leave is authoritative even when an inactive WebView still reports :hover.
  // Start the deadline once, not on every movement over transparent pixels.
  function retractAfterLeave() {
    if (leave.current !== undefined) return;
    leave.current = window.setTimeout(() => {
      leave.current = undefined;
      if (!grip.current && document.activeElement !== search.current) setVisible(false);
    }, 360);
  }

  function inspect(path: string) {
    keepOpen();
    clearTimeout(clearItem.current);
    clearItem.current = undefined;
    if (!pending.current && path !== hovered) {
      hover(path);
      report("");
    }
  }

  // Retain the actions while crossing the small gap between a file and either button.
  function leaveItem() {
    setPeek(undefined);
    if (clearItem.current !== undefined || pending.current) return;
    clearItem.current = window.setTimeout(() => {
      clearItem.current = undefined;
      if (!pending.current && !grip.current) hover("");
    }, 200);
  }

  // A non-key WKWebView can miss pointerenter. Hit-test the rendered badge, not a
  // hard-coded corner: the pet changes size, edge and origin as the tray expands.
  useLayoutEffect(() => {
    if (!pointer) return;
    pointer.current = (x, y) => {
      if (receiving || grip.current) return;
      const target = x < 0 || y < 0 ? null : document.elementFromPoint(x, y);
      if (target && anchorRef.current?.contains(target)) {
        keepOpen();
        if (target.closest(".orbit-count") && !dismissed.current) showTray();
        const item = target.closest<HTMLElement>(".orbit-item");
        if (item) inspect(items[Number(item.dataset.slot)] || "");
        else if (hovered) leaveItem();
      } else {
        dismissed.current = false;
        if (visible) retractAfterLeave();
      }
    };
    return () => { pointer.current = null; };
  });

  // Capture the pointer across the small file chip. A slight tremor still counts as a click.
  function begin(event: React.PointerEvent<HTMLButtonElement>) {
    dragged.current = false;
    if (!dragFiles || pending.current || event.button !== 0 || !event.isPrimary) return;
    setPeek(undefined);
    grip.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  // Release browser capture before handing off to OLE or AppKit. A drop never copies text.
  async function move(event: React.PointerEvent<HTMLButtonElement>, path: string) {
    const start = grip.current;
    if (!start || event.pointerId !== start.id || !dragFiles || !(event.buttons & 1)) return;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) < 5) return;
    grip.current = undefined;
    dragged.current = true;
    pending.current = true;
    event.currentTarget.releasePointerCapture(event.pointerId);
    try {
      await dragFiles(trayDragPaths(items, selected.paths, path));
      setVisible(false);
    } catch (error) {
      report(String(error));
    } finally {
      pending.current = false;
    }
  }

  // A normal desktop click reveals the reference without launching the file or changing the clipboard.
  async function activate(path: string) {
    if (!reveal) return copyPaths(path);
    if (pending.current) return;
    pending.current = true;
    try {
      await reveal(path);
      setVisible(false);
    } catch (error) {
      report(String(error));
    } finally {
      pending.current = false;
    }
  }

  // Keep the tray open for successive copies, without claiming success on a rejected write.
  async function copyPaths(text: string) {
    if (pending.current) return;
    pending.current = true;
    try {
      await copy(text);
      report("已复制路径");
    } catch {
      report("复制失败");
    } finally {
      pending.current = false;
    }
  }

  // Removing a reference never deletes its original.
  async function removePaths(paths: string[]) {
    if (pending.current) return;
    pending.current = true;
    try {
      await remove(paths);
      hover("");
      report("已移出口袋");
      if (!anchorRef.current?.matches(":hover")) retractAfterLeave();
    } catch {
      report("移出失败，请重试");
    } finally {
      pending.current = false;
    }
  }

  return (
    <div ref={anchorRef} className="pocket-orbit" data-edge={side}
      onKeyDown={e => {
        if (!visible || !multi || e.target === search.current || !(e.ctrlKey || e.metaKey) || e.altKey) return;
        if (e.key.toLowerCase() === "a") {
          e.preventDefault();
          if (!e.repeat) selectAll();
        }
      }}
      onPointerEnter={keepOpen}
      onPointerLeave={() => { dismissed.current = false; retractAfterLeave(); }}
      onBlur={(e) => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setVisible(false); }}>
      <button className="orbit-count" aria-label={"暂存文件，共 " + count + " 项"}
        onPointerEnter={(e) => { if (!e.buttons && e.pointerType === "mouse" && !dismissed.current) showTray(); }}
        onMouseMove={(e) => { if (!e.buttons && !dismissed.current && !visible) showTray(); }}
        title="悬停或单击查看随手口袋" aria-expanded={visible}
        onFocus={event => { if (event.currentTarget.matches(":focus-visible")) showTray(); }}
        onClick={toggleTray}>
        <Paperclip size={12}/>{count}
      </button>
      {visible && placement && (
        <div className="orbit-tray" data-dense={dense} role="group" aria-label="随手口袋中的文件" style={placement}>
          <div className="orbit-header">
            <button className="orbit-all" aria-label="查看全部暂存文件" onClick={open}>
              <span role="status">{status || (picked ? `已选 ${picked} 项` : summary)}</span>
              <ChevronRight size={15}/>
            </button>
            {multi && <>
              {!!picked && <button className="orbit-batch" onClick={() => {
                report("");
                setSelection(emptySelection);
              }}>取消</button>}
              {picked < items.length && <button className="orbit-batch" title={query.trim() ? "全选搜索结果" : "全选口袋中的文件和文件夹"} onClick={selectAll}>全选 {items.length}</button>}
            </>}
          </div>
          {searchable && <div className="orbit-search">
            <Search size={14} aria-hidden="true"/>
            <input ref={search} aria-label="搜索口袋文件" placeholder="搜索文件名或扩展名" autoComplete="off"
              value={query} onChange={e => filter(e.target.value)}
              onKeyDown={e => {
                if (e.key !== "Escape" || e.nativeEvent.isComposing || !query) return;
                e.stopPropagation();
                filter("");
              }}/>
            {query && <button aria-label="清空搜索" onClick={() => { filter(""); search.current?.focus(); }}>
              <X size={14}/>
            </button>}
          </div>}
          <div className="orbit-list">
            <div className="orbit-rows" ref={list} onScroll={() => hover("")}>
              {!items.length && <div className="orbit-empty" role="status">没有匹配的文件</div>}
              {items.map((path, i) => {
                const file = describe(path, folders?.has(path));
                const { name } = file;
                const checked = selected.paths.includes(path);
                const action = picked ? (checked ? "取消选择" : "选择") : reveal ? (folders?.has(path) ? "打开文件夹" : "在文件夹中显示") : "复制路径";
                return (
                  <div key={path} className="orbit-item" data-slot={i} data-active={hovered === path} data-checked={checked}
                    onPointerEnter={() => inspect(path)} onFocus={() => inspect(path)}
                    onPointerLeave={leaveItem}>
                    {multi && <button className="orbit-check" aria-pressed={checked} aria-label={"选择 " + name}
                      title={dragFiles ? "勾选多项，拖动已选文件一起送出" : "勾选多项，一起复制路径"} onClick={event => toggleItem(path, event.shiftKey)}>
                      <span>{checked && <Check size={11} strokeWidth={3} aria-hidden="true"/>}</span>
                    </button>}
                    <button className="orbit-file" title={dense ? undefined : name} data-transfer={!!dragFiles}
                      aria-description={path + (dragFiles ? "\n按住拖到其他应用" : "")}
                      onPointerDown={begin} onPointerMove={(event) => void move(event, path)}
                      onLostPointerCapture={() => { grip.current = undefined; }}
                      aria-label={action + " " + name}
                      onClick={event => {
                        if (event.detail && dragged.current) return;
                        if (multi && (picked || event.metaKey || event.ctrlKey || event.shiftKey)) {
                          toggleItem(path, event.shiftKey);
                        } else void activate(path);
                      }}
                      onKeyDown={(event) => {
                        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "c") {
                          event.preventDefault();
                          if (!event.repeat) void copyPaths(checked ? batch.join("\n") : path);
                        }
                        if (event.key === "Delete" && !event.repeat) void removePaths([path]);
                      }}>
                      <PocketFile {...file}/>
                      {dense ? <CompactLabel name={name}/> : <span>{name}</span>}
                    </button>
                    <button className="orbit-copy" aria-label={"复制路径 " + name}
                      title="复制路径" onClick={() => void copyPaths(path)}>
                      <Copy size={12} aria-hidden="true" />
                    </button>
                    <button className="orbit-remove" aria-label={"移出口袋 " + name}
                      title="移出口袋，保留原件" onClick={() => void removePaths([path])}>
                      <X size={13} strokeWidth={2.5} aria-hidden="true" />
                    </button>
                  </div>
                );
              })}
            </div>
            {peek && <div role="tooltip" className="orbit-peek" data-above={peek.above}>{peek.name}</div>}
          </div>
          {!!picked && <div className="orbit-actions">
            {dragFiles && <button className="orbit-grip" title="按住拖到其他应用" aria-label="拖出所选文件"
              onPointerDown={begin} onPointerMove={event => void move(event, batch[0])}
              onLostPointerCapture={() => { grip.current = undefined; }}
              onClick={() => { if (!dragged.current) report("按住拖到其他应用"); }}>
              <GripVertical size={14}/><span>拖出</span>
            </button>}
            <button aria-label="复制所选路径" title="复制所选路径" onClick={() => void copyPaths(batch.join("\n"))}>
              <Copy size={14}/><span>复制路径</span>
            </button>
            <button className="orbit-discard" aria-label="移出所选文件" title="仅移出口袋，保留原件"
              onClick={() => void removePaths(batch)}>
              <Trash2 size={14}/><span>移出</span>
            </button>
          </div>}
        </div>
      )}
    </div>
  );
}
