interface BlurOptions {
  /** Read native focus and primary pointer state at the end of the grace period. */
  inspect: () => Promise<"focused" | "held" | "outside">;
  /** Hide only after a genuine outside click or a cancelled drag. */
  collapse: () => void;
}

// A desktop drag starts outside the webview. Wait through the hold, then allow the OS drop
// to reach the queue. A later focus, drag-enter or unmount invalidates any pending IPC reply.
export function outsideClick({ inspect, collapse }: BlurOptions) {
  let timer: number | undefined;
  let generation = 0;
  function cancel() {
    generation++;
    window.clearTimeout(timer);
  }
  function start() {
    cancel();
    const id = generation;
    let dragging = false;
    async function check() {
      const state = await inspect();
      if (id !== generation || state === "focused") return;
      if (state === "held" || dragging) {
        dragging = state === "held";
        timer = window.setTimeout(check, 120);
      } else {
        collapse();
      }
    }
    timer = window.setTimeout(check, 160);
  }
  return { start, cancel };
}
