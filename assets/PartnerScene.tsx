import { useLayoutEffect, useRef } from "react";
import { animate, spring } from "animejs";
import { companionPose, Greeter, type Shape } from "./Greeter";
import "./partner-scene.css";

// The desktop and the web demo keep their own drop handlers. This layer never handles files.
export function PartnerScene({ shape, incoming }: { shape: Shape; incoming: boolean }) {
  const receiver = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (!receiver.current || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const motion = animate(receiver.current, {
      y: incoming ? [0, -5] : [3, 0],
      scale: incoming ? [1, 1.09] : [0.94, 1],
      rotate: shape === "pixel" ? [-8, 0] : 0,
      ease: spring({ stiffness: shape === "cloud" ? 170 : 390, damping: 21 }),
    });
    return () => { motion.revert(); };
  }, [shape, incoming]);
  return (
    <span className="partner-scene" aria-hidden="true" data-incoming={incoming}>
      <span className="scene-art" />
      <span ref={receiver} className="scene-receiver">
        <Greeter shape={shape} pose={companionPose(shape, incoming, false)} />
      </span>
    </span>
  );
}
