import { useEffect, useRef, useState } from "react";
import { animate } from "animejs";
import { invoke } from "@tauri-apps/api/core";
import { isTauriEnv } from "../api";
import { descent, toss, type Flight } from "../flight";
import { previewPosition, type Dock } from "../dock";

export const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

// A flight never saves a position. Re-grabbing transfers ownership back to the drag handler.
export function useFlight(dock: Dock) {
  const root = useRef<HTMLDivElement>(null);
  const epoch = useRef(0);
  const animation = useRef<ReturnType<typeof animate>>();
  const [flight, setFlight] = useState<"glide" | "toss">();
  const anchor = useRef(dock);
  anchor.current = dock;

  function restore() {
    if (isTauriEnv()) {
      void invoke("pocket_frame", { expanded: false, fileTray: false, large: false, searchable: false }).catch(console.error);
    } else previewPosition(anchor.current.dock_x, anchor.current.dock_y);
  }

  function stop(reset = true) {
    ++epoch.current;
    const active = animation.current;
    if (!active) return false;
    active.cancel();
    animation.current = undefined;
    setFlight(undefined);
    const node = root.current;
    if (node) {
      node.style.transform = "";
      for (const variable of ["--swing", "--squash", "--open", "--smoke", "--spread", "--pet-opacity", "--pop"]) {
        node.style.removeProperty(variable);
      }
      delete node.dataset.flying;
    }
    if (reset) restore();
    return true;
  }

  function start(f: Flight, velocity?: [number, number]) {
    const el = root.current;
    if (!el || reduceMotion()) return restore();
    const id = ++epoch.current;
    const { duration, back, jump, sample } = velocity ? toss(f, velocity) : descent(f);
    const density = window.devicePixelRatio;
    const clock = { ms: 0 };
    let pending = false;
    let parked: "landing" | "home" | undefined;
    el.dataset.flying = "true";
    setFlight(velocity ? "toss" : "glide");
    animation.current = animate(clock, {
      ms: duration, duration, ease: "linear", frameRate: 60,
      onUpdate() {
        if (pending || epoch.current !== id) return;
        if (density !== window.devicePixelRatio) { stop(); return; }
        const frame = sample(clock.ms);
        el.style.setProperty("--open", String(frame.open));
        el.style.setProperty("--swing", frame.tilt + "deg");
        el.style.setProperty("--squash", String(frame.squash));
        const position = clock.ms < back ? undefined : clock.ms < jump ? "landing" : "home";
        if (position) {
          el.style.setProperty("--pet-opacity", String(frame.opacity));
          el.style.setProperty("--pop", String(frame.scale));
          el.style.setProperty("--smoke", String(frame.smoke));
          el.style.setProperty("--spread", String(frame.spread));
          // Animate the smoke locally. Move the native window only once per stationary phase.
          if (parked === position) return;
          parked = position;
        }
        if (!isTauriEnv()) {
          previewPosition((frame.x + f.pet[0] / 2) / innerWidth, (frame.y + f.pet[1] / 2) / innerHeight);
          return;
        }
        // Bound outstanding IPC even when the window manager is slower than the display.
        pending = true;
        invoke<[number, number]>("flight_frame", {
          x: frame.x, y: frame.y, pet: f.pet,
          bounds: [f.width + f.pet[0], f.height + f.pet[1]],
          canopy: !velocity && clock.ms < back,
        }).then(([x, y]) => {
          if (epoch.current === id) el.style.transform = "translate3d(" + x + "px," + y + "px,0)";
        }).catch(() => { if (epoch.current === id) stop(); }).finally(() => { pending = false; });
      },
      onComplete() { if (epoch.current === id) stop(); },
    });
  }

  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const reset = () => stop();
    media.addEventListener("change", reset);
    // Tauri itself resizes the island twice per flight. Only browser viewport changes cancel it.
    if (!isTauriEnv()) window.addEventListener("resize", reset);
    return () => {
      media.removeEventListener("change", reset);
      window.removeEventListener("resize", reset);
      stop(false);
    };
  }, []);
  return { root, flying: !!flight, gliding: flight === "glide", tossing: flight === "toss", epoch, start, stop, restore };
}
