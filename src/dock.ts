import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { isTauriEnv } from "./api";

import { defaultShape, dockShapes, savedShape } from "../assets/Greeter";
export { dockShapes };
export interface Dock {
  shape: keyof typeof dockShapes;
  /** Percentage of the artwork’s original logical size, independent of monitor DPI. */
  pet_percent: number;
  pixel?: { speech: boolean; visor: boolean };
  dock_x: number;
  dock_y: number;
  free: boolean;
}
export const defaultDock: Dock = { shape: defaultShape, pet_percent: 110, dock_x: 1, dock_y: 0.5, free: false };
export const sides = { left: "左侧", right: "右侧", top: "顶部", bottom: "底部", free: "自由摆放" };
export type Side = keyof typeof sides;

export function dockSide(dock: Dock): Side {
  if (dock.free) return "free";
  if (dock.dock_x === 0 || dock.dock_x === 1) return dock.dock_x ? "right" : "left";
  return dock.dock_y === 0 ? "top" : "bottom";
}

// Preserve the parallel coordinate when moving between opposing edges.
export function anchor(dock: Dock, side: Side): Dock {
  const inner = (v: number) => (v === 0 || v === 1 ? 0.5 : v);
  if (dockSide(dock) === side) return dock;
  return {
    ...dock,
    free: side === "free",
    dock_x: side === "left" ? 0 : side === "right" ? 1 : inner(dock.dock_x),
    dock_y: side === "top" ? 0 : side === "bottom" ? 1 : inner(dock.dock_y),
  };
}

const storageKey = "at-hand-dock";

// The browser demo never writes to the native settings database.
function previewDock(): Dock {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) || "null");
    const shape = savedShape(value?.shape);
    if (
      shape &&
      Number.isFinite(value.dock_x) &&
      Number.isFinite(value.dock_y)
    )
      return { ...value, shape, pet_percent: Number.isFinite(value.pet_percent)
        ? Math.max(90, Math.min(150, value.pet_percent)) : defaultDock.pet_percent };
  } catch {
    /* Private browsing may disable local storage. */
  }
  return defaultDock;
}

export function previewPosition(x: number, y: number) {
  document.body.style.setProperty("--dock-x", x * 100 + "%");
  document.body.style.setProperty("--dock-y", y * 100 + "%");
}

// Dragging and the preferences dialog share one source of truth across windows.
export async function setDock(dock: Dock) {
  if (isTauriEnv()) {
    const { dock_x: dockX, dock_y: dockY, shape, free } = dock;
    return invoke<void>("set_dock", { dockX, dockY, shape, free, petPercent: dock.pet_percent, pixel: dock.pixel });
  }
  try {
    localStorage.setItem(storageKey, JSON.stringify(dock));
  } catch {
    /* Session only. */
  }
  window.dispatchEvent(new CustomEvent("dock-changed", { detail: dock }));
}

export function useDock() {
  const [dock, update] = useState(() => (isTauriEnv() ? defaultDock : previewDock()));
  useEffect(() => {
    if (isTauriEnv()) {
      const stop = listen<Dock>("dock-changed", ({ payload }) => update(payload));
      void invoke<Dock>("get_dock").then(update).catch(console.error);
      return () => {
        void stop.then((off) => off());
      };
    }
    const changed = (e: Event) => update((e as CustomEvent<Dock>).detail);
    window.addEventListener("dock-changed", changed);
    return () => window.removeEventListener("dock-changed", changed);
  }, []);
  useEffect(() => {
    if (!isTauriEnv()) previewPosition(dock.dock_x, dock.dock_y);
  }, [dock]);
  return dock;
}
