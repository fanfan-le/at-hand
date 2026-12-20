import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { animate, spring } from "animejs";
import { dockShapes, Greeter, PocketArt, companionPose, type Shape } from "./Greeter";

import { isPixelPet, type PixelPet } from "./PixelPets";
import { PixelActor, type PixelContext } from "./PixelActor";

type Props = {
  pixel?: PixelContext;
  shape: Shape;
  hero?: boolean;
  hovered?: boolean;
  moving?: boolean;
  drag?: boolean;
  caught?: boolean;
  loaded?: boolean;
  happy?: boolean;
  paused?: boolean;
};

// Gestures return to neutral before the engine sleeps. Distances are logical pixels.
const gestures = {
  pocket: { y: [0, 2, -5, 0, -1, 0], roll: [0, 4, -7, 2, 0], duration: 930 },
  bobo:   { y: [0, 1, -2, 0], roll: [0, 3, -3, 0], duration: 1350 },
  post:   { y: [0, -4, -2, -5, 0], roll: [0, 5, -4, 0], duration: 1330 },
  cloud:  { y: [0, 1, -3, 0], roll: [0, -6, -4, 0], duration: 1700 },
  tide:   { y: [0, -5, -2, -4, 0], roll: [0, 7, -5, 0], duration: 1550 },
  axi:    { y: [0, -4, 1, -3, 0], roll: [0, -10, 5, -3, 0], duration: 900 },
  pixel:  { y: [0, -4, 0, -4, 0], roll: [0, 0], duration: 720 },
  rabbit: { y: [0, 2, -7, -5, 1, 0], roll: [0, -9, 3, 0], duration: 840 },
  maple:  { y: [0, -2, -1, 0], roll: [0, 5, 3, 0], duration: 1900 },
  luna:   { y: [0, -6, -3, -5, 0], roll: [0, -5, 6, 0], duration: 2350 },
  camera: { y: [0, -2, 1, 0], roll: [0, 8, 8, -3, 0], duration: 880 },
} satisfies Record<Exclude<Shape, PixelPet>, { y: number[]; roll: number[]; duration: number }>;

export function CompanionFace({ pixel, shape, hero, hovered, moving, drag, caught, loaded = false, happy, paused }: Props) {
  const face = useRef<HTMLSpanElement>(null);
  const [sleeping, sleep] = useState(false);
  const [performing, perform] = useState(false);
  const [near, setNear] = useState(false);
  const [visible, setVisible] = useState(false);
  const trackParent = hovered === undefined;
  const hot = hovered ?? near;
  const pickup = !!(moving || drag);
  const excited = !!(caught || happy);
  const active = visible && !paused;
  const canNap = shape === "cloud" && active && !pickup && !hot && !excited && !loaded;
  // The second illustration is a short gesture, except for the cloud's sleeping pose.
  // A held file stays visible through idle and hover. Only an incoming drag may replace it.
  const canAct = active && !hero && !loaded && !excited && "row" in dockShapes[shape] && shape !== "cloud";
  const pose = companionPose(shape, pickup || (canAct && (hot || performing)), loaded, sleeping && canNap);

  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const node = face.current!;
    const zone = node.parentElement!;
    const enter = () => setNear(true);
    const leave = () => setNear(false);
    let onscreen = false;
    const sync = () => setVisible(onscreen && !media.matches && !document.hidden);
    const observer = new IntersectionObserver(([entry]) => {
      onscreen = entry.isIntersecting;
      sync();
    });
    observer.observe(node);
    if (trackParent) {
      zone.addEventListener("pointerenter", enter);
      zone.addEventListener("pointerleave", leave);
    }
    document.addEventListener("visibilitychange", sync);
    media.addEventListener("change", sync);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", sync);
      media.removeEventListener("change", sync);
      zone.removeEventListener("pointerenter", enter);
      zone.removeEventListener("pointerleave", leave);
    };
  }, [trackParent]);

  useEffect(() => {
    if (!canNap) { sleep(false); return; }
    const nap = window.setTimeout(() => sleep(true), 20_000);
    return () => window.clearTimeout(nap);
  }, [shape, canNap]);

  // Preserve partial opening progress when a drag leaves and immediately re-enters.
  const mouth = useRef({ shape, progress: pose === "action" ? 1 : 0 });
  useLayoutEffect(() => {
    const node = face.current;
    const target = pose === "action" ? 1 : 0;
    const state = mouth.current;
    if (!node || !active || hero || shape !== state.shape || (shape !== "bobo" && shape !== "post")) {
      mouth.current = { shape, progress: target };
      return;
    }
    if (state.progress === target) return;
    const rear = node.querySelector<SVGGElement>(".pocket-rear")!;
    const front = node.querySelector<SVGGElement>(".pocket-front")!;
    const draw = () => {
      rear.style.transform = "translateY(" + (-13 * state.progress) + "px)";
      front.style.transform = "translateY(" + (8 * state.progress) + "px)";
    };
    draw();
    const opening = animate(state, {
      progress: target, duration: 310, ease: "outBack", onUpdate: draw,
    });
    const papers = pose === "carrying"
      ? animate(node.querySelector(".pocket-papers")!, { y: [-12, 4], duration: 360, ease: "outBack" })
      : undefined;
    return () => {
      opening.cancel();
      papers?.revert();
      rear.style.removeProperty("transform");
      front.style.removeProperty("transform");
    };
  }, [active, shape, pose, hero]);

  useLayoutEffect(() => {
    const node = face.current;
    if (!node || !active || isPixelPet(shape)) return;
    perform(false);
    const gesture = hero ? { y: [0, -4, 0], roll: [0, -1.4, 0], duration: 1250 } : gestures[shape];
    const pull = node.querySelector<SVGGElement>(".pocket-pull");
    const eyes = node.querySelector<SVGGElement>(".pocket-eyes");
    let action: ReturnType<typeof animate>;
    const left = node.querySelector<SVGGElement>(".pocket-left");
    const right = node.querySelector<SVGGElement>(".pocket-right");
    const details: ReturnType<typeof animate>[] = [];
    let wake: number | undefined;
    function resetDetails() {
      for (const effect of details.splice(0)) effect.revert();
    }
    function animateDetails() {
      resetDetails();
      if (pull) details.push(animate(pull, { rotate: [0, 32, -16, 7, 0], duration: 640, ease: "outSine" }));
      if (eyes) details.push(animate(eyes, { scaleY: [1, 0.1, 1], duration: 170, ease: "inOutSine" }));
      if (left && right) {
        const flap = (wing: SVGGElement, sign: number) => animate(wing, {
          rotate: [0, 11 * sign, -14 * sign, 10 * sign, -10 * sign, 0],
          duration: excited ? 510 : 1020, ease: "inOutSine", frameRate: 30,
        });
        details.push(flap(left, 1), flap(right, -1));
      }
    }
    const idle = () => {
      action.revert();
      if (canAct) perform(true);
      animateDetails();
      action = animate(node, {
        y: gesture.y, rotate: gesture.roll,
        x: shape === "pixel" ? [0, 3, 3, 0] : [0, 0],
        scaleY: hero ? [1, 1] : shape === "camera" ? [1, 1, 0.87, 1] : [1, 0.96, 1.04, 1],
        duration: gesture.duration, frameRate: shape === "pixel" ? 10 : 30,
        ease: "inOutSine",
        onComplete: () => {
          if (canAct) perform(false);
          wake = window.setTimeout(idle, shape === "luna" ? 1500 : 3650);
        },
      });
    };
    if (pickup) {
      animateDetails();
      action = animate(node, {
        rotate: gesture.roll[1], y: -2, scaleX: 0.95, scaleY: 1.05, duration: 160, ease: "outQuad",
      });
    } else if (shape === "bobo" && excited) {
      animateDetails();
      action = animate(node, {
        y: [0, -6, 0, -3, 0], scaleY: [0.89, 1.06, 0.95, 1.03, 1],
        scaleX: [1.1, 0.96, 1.05, 0.98, 1], duration: 510, ease: "inOutSine",
      });
    } else {
      if (hot || excited) animateDetails();
      action = animate(node, {
        rotate: [hot || excited ? gesture.roll[1] * 1.4 : 0, 0],
        y: [excited ? -6 : hot ? -4 : 2, 0],
        scaleX: [hero ? 1 : excited ? 1.12 : 1.05, 1], scaleY: [hero ? 1 : excited ? 0.82 : 0.92, 1],
        ease: spring({ stiffness: shape === "luna" ? 140 : shape === "camera" ? 500 : 330, damping: 16 }),
      });
      if (!excited) wake = window.setTimeout(idle, hot ? 2400 : 1050);
    }
    return () => {
      window.clearTimeout(wake);
      action.revert();
      resetDetails();
      // A completed spring can leave a fractional transform as the next action's starting value.
      for (const target of [node, pull, eyes, left, right]) target?.style.removeProperty("transform");
    };
  }, [shape, hero, active, hot, pickup, excited, canAct, loaded, sleeping]);

  return (
    <span ref={face} className="companion-motion">
      {hero ? <PocketArt hero/> : isPixelPet(shape)
        ? <PixelActor key={shape} {...pixel} shape={shape} active={active} hot={hot} moving={moving} drag={drag}
            caught={excited} loaded={loaded}/>
        : <Greeter shape={shape} pose={pose} />}
    </span>
  );
}
