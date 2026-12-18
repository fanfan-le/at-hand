import type { OpenMode } from "./companionCare";

// Screen coordinates stay stable when the native pet moves under the cursor.
export function islandHover() {
  let timer: number | undefined;
  let intent: { x: number; y: number; delay: number; open: () => void } | undefined;
  let release: { x: number; y: number; inside: boolean } | undefined;

  function cancel() {
    window.clearTimeout(timer);
    intent = undefined;
  }

  // Restart only after meaningful movement, so ordinary hand tremor does not cancel a preview.
  function schedule(x: number, y: number, delay: number, open: () => void) {
    cancel();
    intent = { x, y, delay, open };
    timer = window.setTimeout(() => {
      intent = undefined;
      open();
    }, delay);
  }

  return {
    cancel,
    // Snapping and pointer capture can fire a new enter without the mouse moving at all.
    enter(x: number, y: number, mode: OpenMode, open: () => void) {
      cancel();
      if (mode === "click" || release?.inside) return;
      if (release && Math.hypot(x - release.x, y - release.y) < 6) return;
      release = undefined;
      schedule(x, y, mode === "preview" ? 360 : 300, open);
    },
    move(x: number, y: number) {
      if (intent && Math.hypot(x - intent.x, y - intent.y) >= 4)
        schedule(x, y, intent.delay, intent.open);
    },
    release(x: number, y: number) {
      cancel();
      release = { x, y, inside: true };
    },
    leave() {
      cancel();
      if (release) release.inside = false;
    },
  };
}
