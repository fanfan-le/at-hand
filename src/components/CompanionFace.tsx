import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { animate, spring } from "animejs";
import { Greeter, companionPose, type Shape } from "../../assets/Greeter";

type Props = {
  shape: Shape;
  hovered: boolean;
  moving: boolean;
  drag: boolean;
  caught: boolean;
  loaded: boolean;
  happy: boolean;
};

// Only the active desktop pet runs an animation. Settings and site thumbnails stay static.
export function CompanionFace({ shape, hovered, moving, drag, caught, loaded, happy }: Props) {
  const face = useRef<HTMLSpanElement>(null);
  const [sleeping, sleep] = useState(false);
  const [reduce, setReduce] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
  const canNap = shape === "cloud" && !reduce && !moving && !hovered && !drag && !caught && !loaded && !happy;
  const wakePanda = shape === "maple" && hovered && !loaded;
  const pose = companionPose(shape, drag || moving || wakePanda, loaded, sleeping && canNap);

  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduce(media.matches);
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (!canNap) {
      sleep(false);
      return;
    }
    // Inactivity is a one-shot deadline. Leave the animation engine asleep until the pose changes.
    const nap = window.setTimeout(() => sleep(true), 20_000);
    return () => window.clearTimeout(nap);
  }, [canNap]);

  useLayoutEffect(() => {
    const node = face.current;
    if (!node || reduce) return;
    const tilt = { cloud: -5, tide: 6, axi: -9, pixel: 0, rabbit: -8, maple: 4, luna: -3, camera: 7 }[shape];
    const leap = { cloud: 4, tide: 5, axi: 4, pixel: 3, rabbit: 6, maple: 2, luna: 4, camera: 2 }[shape];
    const pickup = moving || drag;
    const excited = caught || happy;
    const animation = pickup
      ? animate(node, {
          rotate: tilt, y: -2, scaleX: 0.97, scaleY: 1.04,
          duration: 160, ease: "outQuad",
        })
      : animate(node, {
          rotate: [excited || hovered ? tilt : 0, 0],
          y: [excited || hovered ? -leap : 1, 0],
          scaleX: [excited ? 1.08 : 1.03, 1],
          scaleY: [excited ? 0.87 : 0.95, 1],
          ease: spring({ stiffness: shape === "luna" ? 120 : shape === "camera" ? 500 : 330, damping: 16 }),
        });
    return () => { animation.revert(); };
  }, [shape, moving, drag, hovered, caught, happy, pose, reduce]);

  return (
    <span ref={face} className="companion-motion">
      <Greeter shape={shape} pose={pose} />
    </span>
  );
}
