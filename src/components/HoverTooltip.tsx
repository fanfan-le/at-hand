import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { extractTooltipText, placeTooltip, type TooltipPosition } from "../tooltip";

interface TipState {
  text: string;
  anchor: HTMLElement;
}

const TARGET_SELECTOR = "[data-tip], button, summary, select[title], [role='img'][title]";

function resolveTarget(raw: EventTarget | null): { el: HTMLElement; text: string } | null {
  if (!(raw instanceof Element)) return null;
  const el = raw.closest(TARGET_SELECTOR);
  if (!(el instanceof HTMLElement)) return null;
  if (el.getAttribute("aria-hidden") === "true") return null;

  // Never cover an already-opened disclosure popover (e.g. "更多工具" dropdown).
  if (el.tagName === "SUMMARY" && el.parentElement?.hasAttribute("open")) return null;

  // Skip oversized dropzone surfaces (e.g. empty VDI drop button) and floating island pet.
  if (el.classList.contains("island") || el.classList.contains("vdi-empty")) return null;
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return null;
  if (rect.width > 240 && rect.height > 110) return null;

  const hasIcon = !!el.querySelector("svg");
  const visibleText = (el.textContent || "").trim();
  const isCompactIconControl =
    (el.tagName === "BUTTON" || el.tagName === "SUMMARY") && hasIcon && visibleText.length <= 4;

  const text = extractTooltipText({
    dataTip: el.getAttribute("data-tip"),
    title: el.getAttribute("title"),
    ariaLabel: el.getAttribute("aria-label"),
    isCompactIconControl,
  });
  if (!text) return null;
  return { el, text };
}

/**
 * Global instant floating tooltip for icon buttons and controls.
 * Works reliably in macOS WKWebView & Windows WebView2 frameless Tauri windows where native `title` lags or is suppressed.
 */
export function HoverTooltip() {
  const [tip, setTip] = useState<TipState | null>(null);
  const [pos, setPos] = useState<TooltipPosition | null>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<number | null>(null);
  const activeRef = useRef<{ el: HTMLElement; savedTitle: string | null } | null>(null);
  const visibleSinceRef = useRef(0);

  useEffect(() => {
    const clearTimer = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    const restoreTitle = () => {
      const current = activeRef.current;
      if (!current) return;
      activeRef.current = null;
      if (current.savedTitle !== null && !current.el.hasAttribute("title") && current.el.isConnected) {
        current.el.setAttribute("title", current.savedTitle);
      }
    };

    const hide = () => {
      clearTimer();
      restoreTitle();
      setTip(null);
      setPos(null);
    };

    const showNow = (el: HTMLElement, text: string) => {
      if (!el.isConnected) return;
      restoreTitle();
      const savedTitle = el.getAttribute("title");
      if (savedTitle !== null) {
        el.removeAttribute("title");
      }
      activeRef.current = { el, savedTitle };
      visibleSinceRef.current = performance.now();
      setTip({ anchor: el, text });
    };

    const schedule = (raw: EventTarget | null, immediate = false) => {
      const resolved = resolveTarget(raw);
      if (!resolved) {
        hide();
        return;
      }
      if (activeRef.current?.el === resolved.el) {
        setTip((prev) => (prev && prev.text === resolved.text ? prev : { anchor: resolved.el, text: resolved.text }));
        return;
      }
      clearTimer();
      // Instant handoff when moving between adjacent icons while a tooltip was just visible.
      const warm = activeRef.current !== null || performance.now() - visibleSinceRef.current < 320;
      const delay = immediate || warm ? 0 : 160;
      if (delay === 0) {
        showNow(resolved.el, resolved.text);
      } else {
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null;
          showNow(resolved.el, resolved.text);
        }, delay);
      }
    };

    const onPointerOver = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      schedule(e.target);
    };

    const onPointerOut = (e: PointerEvent) => {
      const next = e.relatedTarget;
      if (activeRef.current && next instanceof Node && activeRef.current.el.contains(next)) {
        return;
      }
      if (!resolveTarget(next)) {
        hide();
      }
    };

    const onFocusIn = (e: FocusEvent) => {
      const el = e.target;
      if (el instanceof HTMLElement && el.matches(":focus-visible")) {
        schedule(el, true);
      }
    };

    const onFocusOut = () => hide();
    const onDismiss = () => hide();

    document.addEventListener("pointerover", onPointerOver, true);
    document.addEventListener("pointerout", onPointerOut, true);
    document.addEventListener("pointerdown", onDismiss, true);
    document.addEventListener("focusin", onFocusIn, true);
    document.addEventListener("focusout", onFocusOut, true);
    document.addEventListener("wheel", onDismiss, true);
    document.addEventListener("scroll", onDismiss, true);
    window.addEventListener("keydown", onDismiss, true);
    window.addEventListener("blur", onDismiss);
    return () => {
      hide();
      document.removeEventListener("pointerover", onPointerOver, true);
      document.removeEventListener("pointerout", onPointerOut, true);
      document.removeEventListener("pointerdown", onDismiss, true);
      document.removeEventListener("focusin", onFocusIn, true);
      document.removeEventListener("focusout", onFocusOut, true);
      document.removeEventListener("wheel", onDismiss, true);
      document.removeEventListener("scroll", onDismiss, true);
      window.removeEventListener("keydown", onDismiss, true);
      window.removeEventListener("blur", onDismiss);
    };
  }, []);

  useLayoutEffect(() => {
    if (!tip || !tipRef.current || !tip.anchor.isConnected) {
      setPos(null);
      return;
    }
    const anchorRect = tip.anchor.getBoundingClientRect();
    if (anchorRect.width === 0 && anchorRect.height === 0) {
      setPos(null);
      return;
    }
    const next = placeTooltip(
      anchorRect,
      { width: tipRef.current.offsetWidth, height: tipRef.current.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight },
    );
    setPos(next);
  }, [tip]);

  if (!tip) return null;

  return (
    <div
      ref={tipRef}
      role="tooltip"
      className="hover-tooltip"
      data-placement={pos?.placement ?? "bottom"}
      style={
        pos
          ? { left: pos.left, top: pos.top, opacity: 1 }
          : { left: -9999, top: -9999, opacity: 0 }
      }
    >
      {tip.text}
    </div>
  );
}
