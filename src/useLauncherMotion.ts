import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { animate, spring } from "animejs";
import { useCopyFeedback } from "../assets/useCopyFeedback";
import type { Shape } from "../assets/Greeter";

const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// Keep OS blur, capture and exit synchronous. Only deliberate collapses wait for feedback.
export function useLauncherMotion(active: boolean, page: string, theme: Shape, hide: () => void) {
  const launcher = useRef<HTMLDivElement>(null);
  const exit = useRef<ReturnType<typeof animate>>();

  const cancelExit = useCallback(() => {
    exit.current?.revert();
    exit.current = undefined;
  }, []);

  const collapse = useCallback(() => {
    const el = launcher.current;
    if (!el || reduced()) return hide();
    if (exit.current) return;
    exit.current = animate(el, {
      scale: 0.975, opacity: 0, y: 4, duration: 115, ease: "outQuad",
      onComplete: hide,
    });
  }, [hide]);

  useLayoutEffect(() => {
    const el = launcher.current;
    if (!active || !el) return;
    const opening = reduced() ? null : animate(el, {
      scale: [0.97, 1], y: [9, 0], opacity: [0.35, 1],
      ease: spring({ stiffness: 420, damping: 30 }),
    });
    return () => { cancelExit(); opening?.revert(); };
  }, [active, cancelExit]);

  useLayoutEffect(() => {
    const body = launcher.current?.querySelector("main, .pocket-panel, .vdi-workspace:not([hidden])");
    if (!active || !body || reduced()) return;
    const anim = animate(body, { opacity: [0.55, 1], x: [6, 0], duration: 160, ease: "outQuad" });
    const tab = theme === "bitbot" && launcher.current?.querySelector("nav [aria-pressed=true]");
    const blink = tab && animate(tab, { "--eyes": [1, 0.2, 1], duration: 205, ease: "inOutSine" });
    return () => { anim.revert(); if (blink) blink.revert(); };
  }, [active, page, theme]);

  useEffect(() => {
    if (!active) return;
    const frame = launcher.current?.parentElement;
    let press: ReturnType<typeof animate> | undefined;
    function feedback(e: PointerEvent) {
      const button = e.target instanceof Element ? e.target.closest("button") : null;
      if (!button || button.disabled || e.button !== 0 || reduced()) return;
      press?.revert();
      press = animate(button, { scale: [0.94, 1], ease: spring({ stiffness: 520, damping: 22 }) });
    }
    frame?.addEventListener("pointerdown", feedback);
    return () => {
      frame?.removeEventListener("pointerdown", feedback);
      press?.revert();
    };
  }, [active]);

  const copyFeedback = useCopyFeedback(launcher, theme, active ? page : "hidden");
  return { launcher, collapse, cancelExit, copyFeedback };
}
