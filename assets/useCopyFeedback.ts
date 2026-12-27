import { useCallback, useLayoutEffect, useRef, type RefObject } from "react";
import { animate, spring } from "animejs";
import type { Shape } from "./Greeter";

export interface CopyFeedbackOptions {
  /** Short badge text shown inside the floating burst pill (defaults to "已复制"). */
  label?: string;
  /** Optional anchor element (row, field button, action button) for in-place sheen & burst. */
  target?: HTMLElement | null;
}

// Keep every gesture finite and neutral at both ends. Animate a wrapper, leaving
// the face's idle, blinking and file-carrying animations on their own elements.
const gestures = {
  pocket:   { scaleY: [1, .82, 1.1, 1], y: [0, -4, 0], duration: 420 },
  bobo:     { y: [0, -7, 0, -3, 0], scaleY: [1, 1.12, .85, 1.05, 1], duration: 540 },
  post:     { x: [0, -3, 5, 0], y: [0, -6, 0], rotate: [0, -8, 9, 0], duration: 450 },
  cloud:    { y: [0, -7, 0], scale: [1, 1.08, 1], duration: 560, ease: "inOutSine" },
  tide:     { rotate: [0, -10, 6, 0], y: [0, -5, 0], duration: 480, ease: "outSine" },
  axi:      { scale: [1, 1.16, .94, 1], rotate: [0, -11, 7, 0], duration: 360 },
  pixel:    { scale: [1, 1.18, .86, 1], rotate: [0, -10, 0], duration: 380 },
  rabbit:   { x: [0, -3, 5, 0], y: [0, 2, -7, 0], rotate: [0, -7, 8, 0], duration: 390 },
  maple:    { rotate: [0, 10, -4, 0], scaleY: [1, .88, 1.05, 1], duration: 520, ease: "inOutSine" },
  luna:     { y: [0, -7, 0], scaleX: [1, .88, 1.06, 1], duration: 600, ease: "inOutSine" },
  camera:   { scaleY: [1, .72, 1.08, 1], rotate: [0, 5, 0], duration: 310 },
  cybercat: { x: [0, -4, 3, -2, 0], y: [0, -3, 0], duration: 320, frameRate: 15 },
  bitbot:   { y: [0, -5, 0], scale: [1, 1.1, 1], duration: 360, frameRate: 15 },
  slime:    { scaleX: [1, 1.22, .9, 1], scaleY: [1, .74, 1.12, 1], duration: 440 },
  crt:      { y: [0, -4, 0], scaleX: [1, 1.09, .96, 1], duration: 300, frameRate: 15 },
  capy:     { y: [0, -4, 0], scaleY: [1, .92, 1.04, 1], duration: 540, ease: "inOutSine" },
  maneki:   { y: [0, -6, 0, -3, 0], rotate: [0, -8, 6, 0], duration: 480 },
  koi:      { x: [0, -4, 4, -2, 0], rotate: [0, -10, 10, 0], y: [0, -5, 0], duration: 460 },
  dragon:   { y: [0, -8, -3, 0], scale: [1, 1.12, 1], rotate: [0, -6, 4, 0], duration: 480 },
  owl:      { rotate: [0, -10, 8, 0], scaleY: [1, .88, 1.06, 1], duration: 440 },
} satisfies Record<Shape, Parameters<typeof animate>[1]>;

const SPARK_OFFSETS: [number, number][] = [
  [-28, -18],
  [30, -16],
  [-22, 14],
  [26, 12],
];

export function useCopyFeedback(host: RefObject<HTMLElement>, shape: Shape, surface: string) {
  const pulse = useRef<ReturnType<typeof animate>>();
  const targetAnim = useRef<ReturnType<typeof animate>>();
  const activeBurst = useRef<HTMLDivElement | null>(null);
  const litRef = useRef<{ el: HTMLElement; timer: number } | null>(null);

  const cleanupBurst = useCallback(() => {
    activeBurst.current?.remove();
    activeBurst.current = null;
  }, []);

  const cleanupLit = useCallback(() => {
    if (!litRef.current) return;
    window.clearTimeout(litRef.current.timer);
    litRef.current.el.classList.remove("copy-lit");
    litRef.current = null;
  }, []);

  useLayoutEffect(
    () => () => {
      pulse.current?.revert();
      targetAnim.current?.revert();
      cleanupBurst();
      cleanupLit();
    },
    [shape, surface, cleanupBurst, cleanupLit],
  );

  return useCallback(
    (options?: CopyFeedbackOptions) => {
      const panel = host.current;
      if (!panel || matchMedia("(prefers-reduced-motion: reduce)").matches) return;

      // 1. Companion face / pixel meter celebratory gesture
      pulse.current?.revert();
      const meter = shape === "bitbot" && panel.querySelector<HTMLElement>(".copy-meter");
      if (meter && meter.offsetWidth) {
        pulse.current = animate(meter, {
          y: [0, -4, 0],
          color: ["#ff69a9", "#60f4fa", "#ff69a9"],
          duration: 540,
          ease: "outQuad",
        });
      } else {
        const face = panel.querySelector<HTMLElement>("[data-copy-face]");
        if (face && face.offsetWidth) {
          pulse.current = animate(face, { ease: "outQuad", ...gestures[shape] });
        }
      }

      // 2. In-place row / button sheen highlight + crisp spring tap
      cleanupLit();
      targetAnim.current?.revert();
      const resolvedTarget =
        (options?.target && panel.contains(options.target) ? options.target : null) ??
        panel.querySelector<HTMLElement>(".result[aria-selected='true']") ??
        panel.querySelector<HTMLElement>("footer .action.primary-glass");

      if (resolvedTarget && resolvedTarget.offsetWidth && resolvedTarget.offsetHeight) {
        resolvedTarget.classList.remove("copy-lit");
        void resolvedTarget.offsetWidth;
        resolvedTarget.classList.add("copy-lit");
        const timer = window.setTimeout(() => {
          resolvedTarget.classList.remove("copy-lit");
          if (litRef.current?.el === resolvedTarget) litRef.current = null;
        }, 560);
        litRef.current = { el: resolvedTarget, timer };
        targetAnim.current = animate(resolvedTarget, {
          scale: [1, 0.986, 1.008, 1],
          duration: 300,
          ease: "outQuad",
        });
      }

      // 3. Floating "✓ 已复制" spring burst badge + subtle radial sparkles right over the copied item
      cleanupBurst();
      const panelRect = panel.getBoundingClientRect();
      const targetRect =
        resolvedTarget && resolvedTarget.offsetWidth
          ? resolvedTarget.getBoundingClientRect()
          : null;

      // Place the floating burst near the right action side of wide rows so it never obscures title text.
      const isWideRow = !!targetRect && targetRect.width > 220;
      const rawX = targetRect
        ? (isWideRow ? targetRect.right - 56 : targetRect.left + targetRect.width / 2) - panelRect.left
        : panelRect.width / 2;
      const rawY = targetRect
        ? targetRect.top + 8 - panelRect.top
        : panelRect.height - 64;

      const left = Math.max(54, Math.min(panelRect.width - 54, Math.round(rawX)));
      const top = Math.max(26, Math.min(panelRect.height - 34, Math.round(rawY)));

      const burst = document.createElement("div");
      burst.className = "copy-burst";
      burst.setAttribute("aria-hidden", "true");
      burst.style.left = `${left}px`;
      burst.style.top = `${top}px`;

      const pill = document.createElement("span");
      pill.className = "copy-burst-pill";
      pill.textContent = "✓ " + (options?.label || "已复制");
      burst.appendChild(pill);

      const sparks: HTMLSpanElement[] = [];
      for (const _ of SPARK_OFFSETS) {
        const dot = document.createElement("span");
        dot.className = "copy-spark";
        burst.appendChild(dot);
        sparks.push(dot);
      }

      panel.appendChild(burst);
      activeBurst.current = burst;

      animate(pill, {
        y: [10, -12],
        scale: [0.76, 1.06, 1],
        opacity: [0, 1, 1, 0],
        duration: 640,
        ease: spring({ stiffness: 420, damping: 24 }),
        onComplete: () => {
          burst.remove();
          if (activeBurst.current === burst) activeBurst.current = null;
        },
      });

      sparks.forEach((dot, idx) => {
        const [dx, dy] = SPARK_OFFSETS[idx];
        animate(dot, {
          x: [0, dx],
          y: [0, dy],
          scale: [0.2, 1.15, 0],
          opacity: [0, 1, 0],
          duration: 460,
          ease: "outCubic",
        });
      });
    },
    [host, shape, cleanupBurst, cleanupLit],
  );
}
