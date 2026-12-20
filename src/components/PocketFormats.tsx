import { useLayoutEffect, useRef } from "react";
import { animate } from "animejs";
import { pocketFormats } from "../pocket";

// The hit area stays fixed while the cards move. A reversal starts from the current spread.
export function PocketFormats({ paths, folders }: { paths: string[]; folders: ReadonlySet<string> }) {
  const formats = pocketFormats(paths, folders);
  const motion = useRef<ReturnType<typeof animate>>();
  const visible = formats.length > 0;
  useLayoutEffect(() => () => { motion.current?.cancel(); }, [visible]);
  if (!visible) return null;

  function update(el: HTMLElement) {
    const open = el.matches(":hover, :focus");
    if (el.dataset.open === String(open)) return;
    el.dataset.open = String(open);
    motion.current?.cancel();
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      el.style.setProperty("--stack", open ? "0" : "1");
      return;
    }
    motion.current = animate(el, { "--stack": open ? 0 : 1, duration: 155, ease: "outCubic" });
  }

  return (
    <span className="pocket-formats" role="img" tabIndex={formats.length > 1 ? 0 : undefined}
      aria-label={"前几项格式：" + formats.join("、")}
      onPointerEnter={e => update(e.currentTarget)} onPointerLeave={e => update(e.currentTarget)}
      onFocus={e => update(e.currentTarget)} onBlur={e => update(e.currentTarget)}>
      {formats.map((label, index) => <i key={index}>{label}</i>)}
    </span>
  );
}
