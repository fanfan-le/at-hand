import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { isTauriEnv } from "./api";
import { clampPocketLimit, mergePocketPaths, readPocketLimit, savePocketLimit } from "./companionCare";

export type Snapshot = {
  revision: number;
  paths: string[];
  folders: string[];
  count: number;
  limit: number;
};
type Change =
  | { kind: "add"; paths: string[]; folders: string[] }
  | { kind: "remove"; paths: string[] }
  | { kind: "limit"; limit: number };
type Receipt = { snapshot: Snapshot; added: number; overflow: number };

// Preview data stays in memory. On desktop only Rust mutates the session list.
function preview(current: Snapshot, change: Change): Receipt {
  let { paths, folders, limit } = current;
  let added = 0;
  let overflow = 0;
  if (change.kind === "add") {
    ({ next: paths, added, overflow } = mergePocketPaths(paths, change.paths, limit));
    folders = paths.filter((path) => folders.includes(path) || change.folders.includes(path));
  } else if (change.kind === "limit") {
    // Never drop existing references when lowering the cap.
    if (change.limit >= paths.length) limit = change.limit;
  } else {
    paths = paths.filter((path) => !change.paths.includes(path));
  }
  const snapshot = { revision: current.revision + 1, paths, limit, count: paths.length,
    folders: folders.filter((path) => paths.includes(path)) };
  return { snapshot, added, overflow };
}

// Listen before reading and reconcile again on wake. Late replies cannot undo a newer mutation.
export function usePocket(island = false) {
  const [snapshot, render] = useState<Snapshot>(() => ({
    revision: -1, paths: [], folders: [], count: 0, limit: readPocketLimit(),
  }));
  const latest = useRef(snapshot);
  const accept = useCallback((next: Snapshot) => {
    if (next.revision <= latest.current.revision) return;
    latest.current = next;
    render(next);
  }, []);
  const change = useCallback(async (change: Change) => {
    const receipt = isTauriEnv()
      ? await invoke<Receipt>("pocket_change", { change })
      : preview(latest.current, change);
    accept(receipt.snapshot);
    return receipt;
  }, [accept]);

  useEffect(() => {
    if (!isTauriEnv()) return;
    let disposed = false;
    const refresh = () => invoke<Snapshot>("pocket_read").then((next) => {
      if (!disposed) accept(next);
    }).catch(() => {});
    const updates = listen<Snapshot>("pocket-snapshot", ({ payload }) => {
      if (!disposed) accept(payload);
    });
    const wake = listen(island ? "greet" : "flashfind:focus", refresh);
    const peek = island ? null : listen("flashfind:preview", refresh);
    void updates.then(async () => {
      if (disposed) return;
      if (!island) await change({ kind: "limit", limit: readPocketLimit() });
      else await refresh();
    }).catch(refresh);
    return () => {
      disposed = true;
      for (const event of [updates, wake, peek]) void event?.then((stop) => stop());
    };
  }, [island, accept, change]);

  const add = useCallback((paths: string[], folders: string[] = []) =>
    change({ kind: "add", paths, folders }), [change]);
  const remove = useCallback(async (paths: string[]) => {
    await change({ kind: "remove", paths });
  }, [change]);
  // Persist only a capacity accepted by the authoritative session list.
  const limit = useCallback(async (value: number) => {
    const next = clampPocketLimit(value);
    const result = await change({ kind: "limit", limit: next });
    if (result.snapshot.limit !== next) throw new Error("口袋上限不能小于当前暂存数量");
    savePocketLimit(latest.current.limit);
  }, [change]);
  return { snapshot, add, remove, limit };
}
