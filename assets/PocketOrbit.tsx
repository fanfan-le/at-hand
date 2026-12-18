import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Check, Copy, Paperclip, X } from "lucide-react";
import { pocketArc, type ArcSide } from "./pocketArc";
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
  /** Total pocket size, including items outside the arc. */
  count: number;
  /** Most recently added paths, newest first. */
  recent: string[];
  /** Directory paths from the native drop or preview, independent of their suffix. */
  folders?: ReadonlySet<string>;
  /** Edge occupied by the pet. The website preview sits at the right edge. */
  side?: ArcSide;
  /** Recalculate after a native horizontal resize or a move between monitor edges. */
  offsetX?: number;
  /** Remeasure after the native resize updates the pet's vertical offset. */
  offsetY?: number;
  /** Cancel normal hover and reserve native space only while browsing files. */
  expand?: (open: boolean) => void;
  /** Open the full pocket for older files and batch operations. */
  open: () => void;
  /** Use the native file manager. The website preview can only copy demo paths. */
  reveal?: (path: string) => Promise<void>;
  /** Resolve only after the clipboard accepts the selected path. */
  copy: (path: string) => Promise<void>;
  /** Discard the reference only, without opening the panel or touching the original. */
  remove: (path: string) => Promise<void>;
  /** Native desktop only. Browsers cannot offer filesystem references to other apps. */
  dragFile?: (path: string) => Promise<void>;
};

// Use the extension for recognition at a glance. A file is never read or opened on hover.
function describe(path: string, folder = false) {
  const name = path.split(/[\\/]/).pop() || path;
  if (folder) return { name, label: name, suffix: "目录", tone: "gold" };
  const extension = name.match(/\.([a-z0-9]{1,8})$/i);
  const suffix = extension?.[1].toUpperCase() || "FILE";
  const label = extension?.index ? name.slice(0, extension.index) : name;
  const image = /^(PNG|JPG|JPEG|WEBP|GIF|BMP|HEIC|SVG)$/.test(suffix);
  const tone = image ? "image" : /^(PDF|PPTX?)$/.test(suffix) ? "red"
    : /^(XLSX?|CSV)$/.test(suffix) ? "green" : /^(ZIP|RAR|7Z)$/.test(suffix) ? "gold" : "blue";
  return { name, label, suffix: suffix.slice(0, 4), tone };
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

// The badge and orbit are siblings of the pet so file clicks never trigger its drag or launcher.
export function PocketOrbit({ pointer, receiving, count, recent, folders, side = "right", offsetX, offsetY, expand, open, reveal, copy, remove, dragFile }: Props) {
  const [visible, setVisible] = useState(false);
  const [selected, select] = useState("");
  const [status, report] = useState("");
  const [arc, setArc] = useState<ReturnType<typeof pocketArc>>();
  const anchorRef = useRef<HTMLDivElement>(null);
  const captionRef = useRef<HTMLDivElement>(null);
  const leave = useRef<number>();
  const clearItem = useRef<number>();
  const pending = useRef(false);
  const clicked = useRef(false);
  const dismissed = useRef(false);
  const grip = useRef<{ id: number; x: number; y: number }>();
  const dragged = useRef(false);
  const items = recent.slice(0, 6);
  const single = items.length === 1;
  const rim = useId().replace(/:/g, "");
  const activeIndex = items.indexOf(selected);
  const active = arc?.items[activeIndex];

  // Measure again once Tauri has enlarged the transparent window without moving the pet.
  useLayoutEffect(() => {
    if (!visible) return;
    const anchor = anchorRef.current!;
    const stage = anchor.closest(".rest-desktop");
    const measure = () => {
      const bounds = stage?.getBoundingClientRect() ??
        { left: 0, top: 0, width: innerWidth, height: innerHeight };
      if (bounds.width < 200 || bounds.height < 180) return;
      setArc(pocketArc(side, items.length, anchor.getBoundingClientRect(), bounds));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stage ?? document.documentElement);
    observer.observe(anchor);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [visible, side, items.length, offsetX, offsetY]);

  // Measure only when the content or layout changes, never on every mouse move.
  useLayoutEffect(() => {
    const label = captionRef.current;
    if (!label || !arc) return;
    label.style.maxWidth = "";
    const bounds = label.getBoundingClientRect();
    const { left, top, maxWidth } = arc.caption(activeIndex, Math.ceil(bounds.width), Math.ceil(bounds.height));
    label.style.maxWidth = maxWidth + "px";
    label.style.left = left + "px";
    label.style.top = top + "px";
  }, [arc, activeIndex, selected, status]);

  // Retract even when a native drag, screenshot, or the last removal unmounts the badge.
  useEffect(() => {
    if (!visible) return;
    expand?.(true);
    const esc = (event: KeyboardEvent) => {
      if (event.key === "Escape") setVisible(false);
    };
    window.addEventListener("keydown", esc);
    return () => {
      keepOpen();
      clearTimeout(clearItem.current);
      clearItem.current = undefined;
      window.removeEventListener("keydown", esc);
      expand?.(false);
    };
  }, [visible, expand]);

  function keepOpen() {
    clearTimeout(leave.current);
    leave.current = undefined;
  }

  function showArc() {
    keepOpen();
    if (visible || receiving) return;
    clicked.current = false;
    setArc(undefined);
    select("");
    report("");
    setVisible(true);
  }

  // WebKit sends pointerenter before click. The first click keeps a hover preview open.
  function toggleArc() {
    if (visible && clicked.current) {
      dismissed.current = true;
      setVisible(false);
      return;
    }
    showArc();
    clicked.current = true;
  }

  // The native leave is authoritative even when an inactive WebView still reports :hover.
  // Start the deadline once, not on every movement over transparent pixels.
  function retractAfterLeave() {
    if (leave.current !== undefined) return;
    leave.current = window.setTimeout(() => {
      leave.current = undefined;
      if (!grip.current) setVisible(false);
    }, 360);
  }

  function inspect(path: string) {
    keepOpen();
    clearTimeout(clearItem.current);
    clearItem.current = undefined;
    if (!pending.current && path !== selected) {
      select(path);
      report("");
    }
  }

  // Retain the actions while crossing the small gap between a file and either button.
  function leaveItem() {
    if (clearItem.current !== undefined || pending.current) return;
    clearItem.current = window.setTimeout(() => {
      clearItem.current = undefined;
      if (!pending.current && !grip.current) select("");
    }, 200);
  }

  // A non-key WKWebView can miss pointerenter. Hit-test the rendered badge, not a
  // hard-coded corner: the pet changes size, edge and origin as the arc expands.
  useLayoutEffect(() => {
    if (!pointer) return;
    pointer.current = (x, y) => {
      if (receiving || grip.current) return;
      const target = x < 0 || y < 0 ? null : document.elementFromPoint(x, y);
      if (target && anchorRef.current?.contains(target)) {
        keepOpen();
        if (target.closest(".orbit-count") && !dismissed.current) showArc();
        const item = target.closest<HTMLElement>(".orbit-item");
        if (item) inspect(items[Number(item.dataset.slot)] || "");
        else if (selected) leaveItem();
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
    if (!dragFile || pending.current || event.button !== 0 || !event.isPrimary) return;
    grip.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  // Release browser capture before handing off to OLE or AppKit. A drop never copies text.
  async function move(event: React.PointerEvent<HTMLButtonElement>, path: string) {
    const start = grip.current;
    if (!start || event.pointerId !== start.id || !dragFile || !(event.buttons & 1)) return;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) < 5) return;
    grip.current = undefined;
    dragged.current = true;
    pending.current = true;
    event.currentTarget.releasePointerCapture(event.pointerId);
    try {
      await dragFile(path);
      setVisible(false);
    } catch (error) {
      report(String(error));
    } finally {
      pending.current = false;
    }
  }

  // A normal desktop click reveals the reference without launching the file or changing the clipboard.
  async function activate(path: string) {
    if (!reveal) return copyOne(path);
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

  // Keep the arc open for successive copies, without claiming success on a rejected write.
  async function copyOne(path: string) {
    if (pending.current) return;
    pending.current = true;
    try {
      await copy(path);
      report("已复制路径");
    } catch {
      report("复制失败");
    } finally {
      pending.current = false;
    }
  }

  // Keep neighbouring entries available, including the next item beyond the six shown.
  async function removeOne(path: string) {
    if (pending.current) return;
    pending.current = true;
    try {
      await remove(path);
      select("");
      report("已移出口袋");
      retractAfterLeave();
    } catch {
      report("移出失败，请重试");
    } finally {
      pending.current = false;
    }
  }

  return (
    <div ref={anchorRef} className="pocket-orbit" data-edge={side}
      onPointerEnter={keepOpen}
      onPointerLeave={() => { dismissed.current = false; retractAfterLeave(); }}
      onBlur={(e) => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setVisible(false); }}>
      <button className="orbit-count" aria-label={"暂存文件，共 " + count + " 项"}
        onPointerEnter={(e) => { if (!e.buttons && e.pointerType === "mouse" && !dismissed.current) showArc(); }}
        onMouseMove={(e) => { if (!e.buttons && !dismissed.current && !visible) showArc(); }}
        title="悬停或单击查看最近文件" aria-expanded={visible}
        onFocus={event => { if (event.currentTarget.matches(":focus-visible")) showArc(); }}
        onClick={toggleArc}>
        <Paperclip size={12}/>{count}
      </button>
      {visible && (
        <button className="orbit-all" title="打开完整随手口袋" aria-label="查看全部暂存文件" onClick={open}>
          全部
        </button>
      )}
      {visible && arc && (
        <div className="orbit-tray" role="group" aria-label="最近暂存的文件"
          data-single={single}
          style={{ left: arc.cx, top: arc.cy }}>
          <div className="orbit-track" aria-hidden="true">
            <div className="orbit-glass" style={{ clipPath: 'path("' + arc.contour + '")' }}>
              {active && <div className="orbit-glow"
                style={{ left: 140 + active.x - arc.cx, top: 140 + active.y - arc.cy }}/>}
            </div>
            <svg viewBox="0 0 280 280" fill="none">
              <defs>
                <linearGradient id={rim} x2="0.45" y2="1">
                  <stop stopColor="white"/>
                  <stop offset=".25" stopColor="#a5f8ff"/>
                  <stop offset=".48" stopColor="#99ceff" stopOpacity=".28"/>
                  <stop offset=".72" stopColor="white" stopOpacity=".94"/>
                  <stop offset="1" stopColor="#babaff"/>
                </linearGradient>
              </defs>
              <polygon className="orbit-bridge" points={arc.bridge}/>
              <path className="orbit-bridge" d={arc.contour}/>
              <path stroke={"url(#" + rim + ")"} strokeWidth="5" opacity=".32" d={arc.contour}/>
              <path stroke={"url(#" + rim + ")"} strokeWidth="1.2" d={arc.contour}/>
            </svg>
          </div>
          {items.map((path, i) => {
            const file = describe(path, folders?.has(path));
            const { name } = file;
            const point = arc.items[i];
            if (!point) return null;
            const action = reveal ? (folders?.has(path) ? "打开文件夹" : "在文件夹中显示") : "复制路径";
            const place = ({ x, y }: { x: number; y: number }) => ({
              left: "calc(50% + " + x + "px)", top: "calc(50% + " + y + "px)",
            });
            return (
              <div key={path} className="orbit-item" data-slot={i} data-active={selected === path}
                onPointerEnter={() => inspect(path)} onFocus={() => inspect(path)}
                onPointerLeave={leaveItem}
                style={{ left: point.x - arc.cx, top: point.y - arc.cy,
                  animationDelay: (i * 22) + "ms" }}>
                <button className="orbit-file" data-transfer={!!dragFile}
                  aria-description={path + (dragFile ? "\n按住拖到其他应用" : "")}
                  onPointerDown={begin} onPointerMove={(event) => void move(event, path)}
                  onLostPointerCapture={() => { grip.current = undefined; }}
                  aria-label={action + " " + name}
                  onClick={(event) => { if (!event.detail || !dragged.current) void activate(path); }}
                  onKeyDown={(event) => {
                    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "c") {
                      event.preventDefault();
                      if (!event.repeat) void copyOne(path);
                    }
                    if (event.key === "Delete" && !event.repeat) void removeOne(path);
                  }}>
                  <PocketFile {...file}/>
                  {single && <small>{file.label}</small>}
                </button>
                {reveal && (
                  <button className="orbit-copy" aria-label={"复制路径 " + name}
                    style={place(point.copy)} title="复制路径" onClick={() => void copyOne(path)}>
                    <Copy size={12} aria-hidden="true" />
                  </button>
                )}
                <button className="orbit-remove" aria-label={"移出口袋 " + name}
                  style={place(reveal || single ? point.remove : point.outward)}
                  title="移出口袋，保留原件" onClick={() => void removeOne(path)}>
                  <X size={13} strokeWidth={2.5} aria-hidden="true" />
                </button>
              </div>
            );
          })}
          {(status || (active && selected)) && (
            <div ref={captionRef} className="orbit-caption" role="status">
              {status === "已复制路径" && <Check size={14}/>}
              <span>{status || describe(selected).name}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
