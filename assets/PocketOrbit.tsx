import { useEffect, useRef, useState } from "react";
import { Check, File, FileImage, FolderOpen, Paperclip } from "lucide-react";
import "./pocket-orbit.css";

type Props = {
  /** Total pocket size, including items outside the ring. */
  count: number;
  /** Most recently added paths, newest first. */
  recent: string[];
  /** Directory paths from the native drop or preview, independent of their suffix. */
  folders?: ReadonlySet<string>;
  /** Keep the badge on the inward side of the companion. */
  reverse?: boolean;
  /** Remeasure after the native resize updates the pet's vertical offset. */
  offsetY?: number;
  /** Cancel normal hover and reserve native space only while browsing files. */
  expand?: (open: boolean) => void;
  /** Open the full pocket for older files and batch operations. */
  open: () => void;
  /** Resolve only after the clipboard accepts the selected path. */
  copy: (path: string) => Promise<void>;
};

// Use the extension for recognition at a glance. A file is never read or opened on hover.
function describe(path: string, folder = false) {
  const name = path.split(/[\\/]/).pop() || path;
  if (folder) return { name, suffix: "目录", tone: "gold", Icon: FolderOpen };
  const suffix = name.match(/\.([a-z0-9]{1,8})$/i)?.[1].toUpperCase() || "FILE";
  const image = /^(PNG|JPG|JPEG|WEBP|GIF|BMP|HEIC|SVG)$/.test(suffix);
  const tone = image ? "image" : /^(PDF|PPTX?)$/.test(suffix) ? "red"
    : /^(XLSX?|CSV)$/.test(suffix) ? "green" : /^(ZIP|RAR|7Z)$/.test(suffix) ? "gold" : "blue";
  return { name, suffix: suffix.slice(0, 4), tone, Icon: image ? FileImage : File };
}

// The badge and orbit are siblings of the pet so file clicks never trigger its drag or launcher.
export function PocketOrbit({ count, recent, folders, reverse, offsetY, expand, open, copy }: Props) {
  const [visible, setVisible] = useState(false);
  const [selected, select] = useState("");
  const [status, report] = useState("");
  const [top, setTop] = useState(-76);
  const anchorRef = useRef<HTMLDivElement>(null);
  const leave = useRef<number>();
  const pending = useRef(false);
  const items = recent.slice(0, 6);

  // Clamp vertically in the desktop preview and in the expanded native webview.
  useEffect(() => {
    if (!visible) return;
    const anchor = anchorRef.current!;
    const measure = () => {
      const rect = anchor.getBoundingClientRect();
      const stage = anchor.closest(".rest-desktop")?.getBoundingClientRect();
      const y = Math.max(stage?.top ?? 0, Math.min(rect.top + rect.height / 2 - 120,
        (stage?.bottom ?? innerHeight) - 240));
      setTop(y - rect.top);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(document.documentElement);
    observer.observe(anchor);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [visible, reverse, offsetY]);

  // Retract even when a native drag, screenshot, or the last removal unmounts the badge.
  useEffect(() => {
    if (!visible) return;
    expand?.(true);
    const esc = (event: KeyboardEvent) => {
      if (event.key === "Escape") setVisible(false);
    };
    window.addEventListener("keydown", esc);
    return () => {
      clearTimeout(leave.current);
      window.removeEventListener("keydown", esc);
      expand?.(false);
    };
  }, [visible, expand]);

  // A short grace interval lets the pointer cross the gap between the badge and any file.
  function reveal() {
    clearTimeout(leave.current);
    if (visible) return;
    select("");
    report("");
    setVisible(true);
  }

  // Keep the ring open for successive copies, without claiming success on a rejected write.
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

  return (
    <div ref={anchorRef} className="pocket-orbit" data-reverse={!!reverse}
      onPointerEnter={(e) => { if (!e.buttons && e.pointerType === "mouse") reveal(); }}
      onPointerLeave={() => {
        clearTimeout(leave.current);
        if (visible) leave.current = window.setTimeout(() => setVisible(false), 240);
      }}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setVisible(false); }}>
      <button className="orbit-count" aria-label={'随手口袋，' + count + ' 项'}
        aria-expanded={visible} onClick={() => visible ? open() : reveal()}>
        <Paperclip size={12}/>{count}
      </button>
      {visible && (
        <div className="orbit-tray" style={{ top }}
          role="group" aria-label="最近暂存的文件">
          <div className="orbit-dial" data-pair={items.length <= 2}>
            <button className="orbit-hub" onPointerEnter={() => { select(""); report(""); }} onClick={open} aria-label="打开全部暂存文件">
              <FolderOpen size={20}/>全部 {count}
            </button>
            {items.map((path, i) => {
              const { name, suffix, tone, Icon } = describe(path, folders?.has(path));
              const angle = Math.PI * 2 * i / items.length - Math.PI / 2;
              const inspect = () => { select(path); report(""); };
              return (
                <button key={path} className="orbit-file" data-tone={tone} title={path}
                  aria-label={'复制路径 ' + name} onPointerEnter={inspect} onFocus={inspect}
                  style={{ left: 100 + 70 * Math.cos(angle), top: 100 + 70 * Math.sin(angle),
                    animationDelay: (i * 22) + "ms" }} onClick={() => void copyOne(path)}>
                  <Icon size={19}/><span>{suffix}</span>
                  {items.length <= 2 && <small>{name}</small>}
                </button>
              );
            })}
          </div>
          <div className="orbit-caption" role="status">
            {status === "已复制路径" && <Check size={14}/>}
            <span>{status || (selected ? describe(selected).name : "点击复制路径")}</span>
          </div>
        </div>
      )}
    </div>
  );
}
