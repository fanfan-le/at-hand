import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { animate, createTimer, spring } from "animejs";
import { PixelSprite, panelQuote, pickQuote, type Act, type PetPanel, type PixelPet } from "./PixelPets";

export type PixelContext = {
  speech?: boolean;
  visor?: boolean;
  side?: "left" | "right" | "top" | "bottom" | "free";
  flying?: boolean;
  busy?: boolean;
  panel?: PetPanel;
  bounce?: boolean;
  quiet?: boolean;
};

type Props = PixelContext & {
  shape: PixelPet;
  active: boolean;
  hot: boolean;
  moving?: boolean;
  drag?: boolean;
  caught?: boolean;
  loaded: boolean;
};

// Only the sprite moves inside the native hit target. The window stays put while
// walking or peeking so it can't slide away from an approaching file.
export function PixelActor({ shape, active, hot, moving, drag, caught, loaded, side,
  flying, busy, panel, bounce, quiet, speech = true, visor }: Props) {
  const node = useRef<HTMLSpanElement>(null);
  const [rest, setRest] = useState<Act>("idle");
  const [line, say] = useState("");
  const [landing, land] = useState(false);
  const grabbing = useRef(false);
  useLayoutEffect(() => {
    const released = grabbing.current && !moving && active && !flying;
    grabbing.current = !!moving;
    land(released);
    if (!released) return;
    const timer = createTimer({ duration: 540, onComplete: () => land(false) });
    return () => { timer.cancel(); };
  }, [active, moving, flying]);

  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const header = node.current?.closest("header");
    if (!active || !panel || !header) return;
    let reset: ReturnType<typeof createTimer> | undefined;
    const onInput = () => {
      setTyping(true);
      reset?.cancel();
      reset = createTimer({ duration: 900, onComplete: () => setTyping(false) });
    };
    header.addEventListener("input", onInput);
    return () => { header.removeEventListener("input", onInput); reset?.cancel(); setTyping(false); };
  }, [active, panel]);

  const edge = side === "left" || side === "right";
  const task = flying ? "drop" : bounce ? "bounce" : moving || drag ? "drag" : caught ? "catch"
    : typing ? "typing" : busy ? "thinking"
    : side === "top" ? "hang" : edge && (landing || hot) ? "peek"
    : landing ? "bounce" : hot ? "pet" : null;
  const act = active ? task ?? rest : "idle";

  useEffect(() => {
    setRest("idle");
    if (!active || task || loaded || panel) return;
    const walk = createTimer({ duration: 6000, onComplete: () => setRest("walk") });
    const perch = createTimer({ duration: 7600, onComplete: () => setRest(edge ? "peek" : "idle") });
    const nap = createTimer({ duration: 20000, onComplete: () => setRest("nap") });
    return () => { walk.cancel(); perch.cancel(); nap.cancel(); };
  }, [active, task, loaded, edge, panel]);

  // Only speak on a change of activity. Never use input text or paths as dialogue.
  useEffect(() => {
    say("");
    if (!active || !speech || quiet || act === "idle" || act === "walk" || act === "drag") return;
    const event = act === "catch" ? "pet" : act;
    say(panel ? panelQuote(panel, event) : pickQuote(shape, event));
    const timer = createTimer({ duration: act === "drop" ? 1500 : 2100, onComplete: () => say("") });
    return () => { timer.cancel(); };
  }, [act, shape, active, speech, quiet, panel]);

  useLayoutEffect(() => {
    const target = node.current;
    if (!target || !active) return;
    const dir = side === "left" ? -1 : 1;
    const springCfg: Partial<Record<PixelPet, { stiffness: number; damping: number }>> = {
      slime: { stiffness: 320, damping: 10 },
      capy: { stiffness: 220, damping: 20 },
      koi: { stiffness: 360, damping: 12 },
      maneki: { stiffness: 350, damping: 13 },
      dragon: { stiffness: 290, damping: 14 },
      crt: { stiffness: 420, damping: 18 },
      owl: { stiffness: 260, damping: 18 },
    };
    const springBack = spring(springCfg[shape] ?? { stiffness: 320, damping: 16 });
    const effects: ReturnType<typeof animate>[] = [];
    const detail = (name: string) => target.querySelector<SVGElement>(name)!;
    if (!visor && act !== "nap" && act !== "drag") {
      effects.push(animate(detail(".bit-blink"), { opacity: [0, 1, 1, 0], duration: 140, delay: 3300, loopDelay: 4500, loop: true }));
    }
    if (act === "walk") {
      effects.push(animate(target, { x: [0, -6, 0, 6, 0], y: [0,-4,0,-4,0,-4,0,-4,0], rotate: [0,-5,4,-4,5,0],
        duration: 1550, frameRate: 12, ease: "linear" }));
    } else if (act === "peek") {
      effects.push(animate(target, { x: [0, dir * 7], rotate: [0, -dir * 12], ease: springBack }));
    } else if (act === "hang") {
      effects.push(animate(target, { rotate: [-10,10], duration: 1300, alternate: true, loop: true, frameRate: 24, ease: "inOutSine" }));
    } else if (act === "nap") {
      effects.push(animate(target, { scaleY: [.72,.8], duration: 1900, alternate: true, loop: true, frameRate: 12, ease: "inOutSine" }));
      effects.push(animate(detail(".bit-zzz"), { y: [3,0], opacity: [.3,1], duration: 1850, loop: true, frameRate: 10 }));
    } else if (act === "typing") {
      effects.push(animate(detail(".bit-keys"), { fill: ["#00f5ff","#ffe600"], duration: 100, loop: true, alternate: true }));
      effects.push(animate(target, { y: [0,-1], duration: 130, loop: true, alternate: true }));
    } else if (act === "thinking") {
      effects.push(animate(detail(".bit-bulb"), { opacity: [.4,1], duration: 440, alternate: true, loop: true }));
    } else if (act === "drag") {
      effects.push(animate(target, { scaleX: .88, scaleY: 1.11, y: -2, duration: 160 }));
    } else if (act === "catch" || act === "pet" || act === "bounce") {
      effects.push(animate(detail(".bit-spark"), { y: [3,-2], opacity: [1,1,0], duration: 560 }));
      effects.push(animate(target, { y: [act === "bounce" ? 3 : -5,0], scaleX: [1.21,1], scaleY: [.76,1], ease: springBack }));
    }
    return () => { for (const effect of effects) effect.revert(); };
  }, [act, active, side, shape, visor]);

  const pose = drag || (moving && !flying && !bounce) ? "action" : loaded ? "carrying" : "portrait";
  return <span className="bit-stage" data-act={act}>
    <span className="bit-doll" ref={node}><PixelSprite shape={shape} pose={pose} act={act} visor={visor}/></span>
    {line && !quiet && !drag && speech && <span className="bit-line">{line}</span>}
  </span>;
}
