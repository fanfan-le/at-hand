import { useCallback, useLayoutEffect, useRef, type RefObject } from "react";
import { animate } from "animejs";
import type { Shape } from "./Greeter";

// Keep every gesture finite and neutral at both ends. Animate a wrapper, leaving
// the face's idle, blinking and file-carrying animations on their own elements.
const gestures = {
  pocket:   { scaleY: [1, .86, 1.06, 1], duration: 390 },
  bobo:     { y: [0, -5, 0, -2, 0], scaleY: [1, 1.09, .87, 1.04, 1], duration: 520 },
  post:     { x: [0, -2, 4, 0], y: [0, -4, 0], rotate: [0, -7, 8, 0], duration: 430 },
  cloud:    { y: [0, -5, 0], duration: 580, ease: "inOutSine" },
  tide:     { rotate: [0, -9, 5, 0], y: [0, -3, 0], duration: 480, ease: "outSine" },
  axi:      { scale: [1, 1.12, .96, 1], rotate: [0, -10, 6, 0], duration: 310 },
  pixel:    { scale: [1, 1.16, .87, 1], rotate: [0, -9, 0], duration: 340 },
  rabbit:   { x: [0, -3, 5, 0], y: [0, 2, -5, 0], rotate: [0, -6, 7, 0], duration: 350 },
  maple:    { rotate: [0, 8, -3, 0], scaleY: [1, .9, 1], duration: 540, ease: "inOutSine" },
  luna:     { y: [0, -5, 0], scaleX: [1, .9, 1.04, 1], duration: 680, ease: "inOutSine" },
  camera:   { scaleY: [1, .74, 1.05, 1], rotate: [0, 4, 0], duration: 265 },
  cybercat: { x: [0, -3, 2, -1, 0], duration: 280, frameRate: 15 },
  bitbot:   { y: [0, -3, 0], duration: 330, frameRate: 15 },
  slime:    { scaleX: [1, 1.18, .92, 1], scaleY: [1, .76, 1.1, 1], duration: 420 },
} satisfies Record<Shape, Parameters<typeof animate>[1]>;

export function useCopyFeedback(host: RefObject<HTMLElement>, shape: Shape, surface: string) {
  const pulse = useRef<ReturnType<typeof animate>>();
  useLayoutEffect(() => () => { pulse.current?.revert(); }, [shape, surface]);

  return useCallback(() => {
    const panel = host.current;
    if (!panel || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    pulse.current?.revert();
    const meter = shape === "bitbot" && panel.querySelector<HTMLElement>(".copy-meter");
    if (meter && meter.offsetWidth) {
      pulse.current = animate(meter, {
        y: [0, -3, 0], color: ["#ff69a9", "#60f4fa", "#ff69a9"], duration: 540, ease: "outQuad",
      });
      return;
    }
    const face = panel.querySelector("[data-copy-face]");
    if (face) pulse.current = animate(face, { ease: "outQuad", ...gestures[shape] });
  }, [host, shape]);
}
