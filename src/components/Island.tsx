import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { CompanionUpdate } from "./CompanionUpdate";
import type { UpdateHint } from "../companionUpdate";
import { PocketOrbit, usePocketCatch } from "../../assets/PocketOrbit";

import { usePocket } from "../usePocket";
import { previewDrop } from "../pocket";
import { islandHover } from "../islandHover";
import { summon } from "../launcher";
import { api, isTauriEnv } from "../api";

import { Greeter } from "../../assets/Greeter";
import { dockSide, previewPosition, setDock, useDock } from "../dock";
import { readOpenMode, type OpenMode } from "../companionCare";

type MoodNotice = { mood: "happy" | "care" | "catch"; text?: string };

// Small pointer motions are clicks. Only an intentional drag changes the anchor.
export function Island({
  onOpen,
  onPocket,
  onFiles,
  onRemove,
  previewPaths,
  previewFolders,
}: {
  /** Only a deliberate hover may open without activating the panel. */
  onOpen: (preview?: boolean) => void;
  /** Open the empty pocket directly from the companion in browser previews. */
  onPocket?: () => void;
  /** The browser demo has no native file-drop queue. */
  onFiles?: (paths: string[], folders: string[]) => void;
  /** Browser preview removes the selected reference in the parent list. */
  onRemove?: (paths: string[]) => Promise<void>;
  /** Browser demo shares its basket with the main panel. */
  previewPaths?: string[];
  /** Keep preview folder icons consistent with the native snapshot. */
  previewFolders?: ReadonlySet<string>;
}) {
  const dock = useDock();
  const anchorSide = dockSide(dock);
  const side = anchorSide === "free" ? (dock.dock_x < 0.5 ? "left" : "right") : anchorSide;
  const [timing, setTiming] = useState<{ total: number; read: number; copy: number }>();
  const [remaining, setRemaining] = useState(0);
  const { snapshot: { count, paths, folders }, remove } = usePocket(true);
  const pocket = previewPaths?.length ?? count;
  const caught = usePocketCatch(pocket);
  const recent = previewPaths ? previewPaths.slice(-6).reverse() : paths;
  const [offset, setOffset] = useState<[number, number]>([0, 0]);
  const pocketPointer = useRef<((x: number, y: number) => void) | null>(null);
  const [orbitKey, resetOrbit] = useState(0);
  const browsing = useRef(false);
  const [openMode, setOpenMode] = useState(readOpenMode);
  const [mood, setMood] = useState<MoodNotice>();
  const [hint, setHint] = useState<UpdateHint>();
  const [tray, setTray] = useState<"pocket" | "update" | null>(null);
  const [greeting, setGreeting] = useState(0);
  const [moving, setMoving] = useState(false);
  const [drag, setDrag] = useState(false);
  const grip = useRef<{ id: number; x: number; y: number; startX: number; startY: number } | null>(
    null,
  );
  const moved = useRef(false);
  const moveFrame = useRef(0);
  const [hover] = useState(islandHover);
  const clearHover = hover.cancel;
  const resumeHover = useRef(0);

  // WebView2 can synthesize a pointer enter immediately after an external drop.
  // Do not turn that release into a request to open the panel.
  function trackDrop(active: boolean) {
    clearHover();
    resumeHover.current = performance.now() + 600;
    setDrag(active);
  }

  // Reserve desktop space only while the ring is open. The pet keeps its screen coordinates.
  const expand = useCallback((expanded: boolean, pocketArc = false) => {
    clearHover();
    browsing.current = expanded;
    if (!isTauriEnv()) return;
    void invoke<[number, number]>("pocket_frame", { expanded, pocketArc }).then((next) => {
      if (browsing.current === expanded) setOffset(next);
    }).catch(() => {
      if (expanded) resetOrbit((n) => n + 1);
    });
  }, []);

  // Only one popover may own the extra native window space at a time.
  const expandPocket = useCallback((open: boolean) => {
    setTray(open ? "pocket" : null);
    expand(open, true);
  }, [expand]);
  const expandUpdate = useCallback((open: boolean) => {
    setTray(open ? "update" : null);
    expand(open);
  }, [expand]);

  // Only explicit full-pocket actions should open the launcher.
  function openPocket() {
    clearHover();
    resetOrbit((n) => n + 1);
    if (isTauriEnv()) void invoke("open_tools");
    else onPocket?.();
  }

  // Coalesce high-frequency pointer events, but commit the final position immediately.
  function moveWindow(grabX: number, grabY: number, finished: boolean) {
    cancelAnimationFrame(moveFrame.current);
    const update = () => {
      void invoke("move_island", { grabX, grabY, free: dock.free, finished }).catch(console.error);
    };
    if (finished) update();
    else moveFrame.current = requestAnimationFrame(update);
  }

  // Keep a small click tolerance so a shaky click still opens the panel.
  function move(e: React.PointerEvent<HTMLButtonElement>, finished: boolean) {
    const point = grip.current;
    if (!point || point.id !== e.pointerId) return;
    if (finished) grip.current = null;
    if (Math.hypot(e.screenX - point.startX, e.screenY - point.startY) >= 4) moved.current = true;
    if (!moved.current) return;
    if (finished) hover.release(e.screenX, e.screenY);
    setMoving(!finished);
    if (isTauriEnv()) {
      moveWindow(point.x, point.y, finished);
    } else {
      const clamp = (n: number) => Math.max(0, Math.min(1, n));
      const x = clamp((e.clientX - point.x + e.currentTarget.offsetWidth / 2) / window.innerWidth);
      const y = clamp((e.clientY - point.y + e.currentTarget.offsetHeight / 2) / window.innerHeight);
      if (!finished) return previewPosition(x, y);
      const horizontal = Math.min(x, 1 - x) * innerWidth <= Math.min(y, 1 - y) * innerHeight;
      const inner = (v: number) => Math.max(0.001, Math.min(0.999, v));
      void setDock({
        ...dock,
        dock_x: dock.free ? x : horizontal ? Math.round(x) : inner(x),
        dock_y: dock.free ? y : horizontal ? inner(y) : Math.round(y),
      });
    }
  }

  useEffect(() => {
    if (!isTauriEnv()) return clearHover;
    const copied = listen<NonNullable<typeof timing>>("ocr-copied", ({ payload }) =>
      setTiming(payload),
    );
    const queue = listen<number>("queue-size", ({ payload }) => setRemaining(payload));
    const feedback = listen<string>("pocket-feedback", ({ payload }) => setMood({ mood: "catch", text: payload }));
    const close = listen("pocket-close", () => resetOrbit((n) => n + 1));
    const hoverPref = listen<OpenMode>("hover-open", ({ payload }) => {
      clearHover();
      setOpenMode(payload);
    });
    const pocketDrag = listen<boolean>("pocket-drag", ({ payload }) => {
      trackDrop(payload);
    });
    const pointer = listen<[number, number]>("pocket-pointer", ({ payload: [x, y] }) => {
      if (!grip.current) pocketPointer.current?.(x, y);
    });
    const react = listen<MoodNotice>("companion-mood", ({ payload }) => setMood(payload));
    // A late-mounted or restored companion can miss an earlier update announcement.
    const sync = () => invoke("companion_update", { version: null }).catch(() => {});
    const updates = listen<UpdateHint>("update-hint", ({ payload }) => setHint(payload));
    void updates.then(sync);
    const greet = listen("greet", () => {
      setGreeting((n) => n + 1);
      void sync();
    });
    const unlisten = getCurrentWindow().onDragDropEvent(({ payload }) => {
      if (payload.type !== "over") trackDrop(payload.type === "enter");
    });
    return () => {
      clearHover();
      cancelAnimationFrame(moveFrame.current);
      copied.then((off) => off());
      queue.then((off) => off());
      feedback.then((off) => off());
      close.then((off) => off());
      pocketDrag.then((off) => off());
      pointer.then((off) => off());
      hoverPref.then((off) => off());
      react.then((off) => off());
      updates.then((off) => off());
      greet.then((off) => off());
      unlisten.then((off) => off());
    };
  }, []);

  useEffect(() => {
    if (!timing) return;
    const timer = setTimeout(() => setTiming(undefined), 1800);
    return () => clearTimeout(timer);
  }, [timing]);

  useEffect(() => {
    if (!mood) return;
    const ms = mood.mood === "care" ? 6500 : 2200;
    const timer = setTimeout(() => setMood(undefined), ms);
    return () => clearTimeout(timer);
  }, [mood]);

  return (
    <div className="island-dock" data-shape={dock.shape} data-companion={dock.shape} data-tray={tray}
      style={{
        "--pet-scale": dock.pet_percent / 100,
        ...(isTauriEnv() ? { left: offset[0], top: offset[1] } : {}),
      } as React.CSSProperties}
      onDragOver={(e) => {
        e.preventDefault();
        if (e.dataTransfer.types.includes("Files")) trackDrop(true);
      }}
      onDragLeave={() => trackDrop(false)}
      onDrop={(e) => {
        e.preventDefault();
        trackDrop(false);
        if (!isTauriEnv() && onFiles && e.dataTransfer.files.length) {
          const drop = previewDrop(e.dataTransfer);
          onFiles(drop.paths, drop.folders);
        }
      }}
    >
      <button
        className="island"
        onContextMenu={(e) => {
          e.preventDefault();
          openPocket();
        }}
        data-drag={drag}
        data-caught={caught}
        data-mood={mood?.mood || ""}
        data-shape={dock.shape}
        data-side={side}
        onPointerEnter={(event) => {
          if (performance.now() < resumeHover.current) return;
          if (browsing.current || event.pointerType !== "mouse" || event.buttons || openMode === "click" || drag || moving || grip.current || mood?.text) return;
          hover.enter(event.screenX, event.screenY, openMode, () => {
            if (!grip.current && !browsing.current) onOpen(openMode === "preview");
          });
        }}
        onPointerLeave={hover.leave}
        onPointerDown={(e) => {
          clearHover();
          if (!e.isPrimary || e.button !== 0) return;
          if (browsing.current) resetOrbit((n) => n + 1);
          moved.current = false;
          const rect = e.currentTarget.getBoundingClientRect();
          grip.current = {
            id: e.pointerId,
            x: e.clientX - rect.left,
            y: e.clientY - rect.top,
            startX: e.screenX,
            startY: e.screenY,
          };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (grip.current) move(e, false);
          else if (e.buttons) clearHover();
          else hover.move(e.screenX, e.screenY);
        }}
        onPointerUp={(e) => move(e, true)}
        onLostPointerCapture={(e) => {
          if (grip.current?.id !== e.pointerId) return;
          // A cancelled gesture must never fall through to the button click.
          moved.current = true;
          hover.release(e.screenX, e.screenY);
          cancelAnimationFrame(moveFrame.current);
          grip.current = null;
          setMoving(false);
          if (!isTauriEnv()) previewPosition(dock.dock_x, dock.dock_y);
        }}
        onKeyDown={(e) => {
          // Enable explicit keyboard activation, even after a drag that emitted no click.
          if (e.key === "Enter" || e.key === " ") moved.current = false;
        }}
        onClick={() => {
          clearHover();
          if (!moved.current) {
            if (mood?.mood === "care") {
              setMood(undefined);
              return;
            }
            onOpen();
          }
        }}
        title={`${pocket > 0 ? `已叼住 ${pocket} 项 · ` : ""}${openMode === "click" ? "点击" : "悬停或点击"}打开手边 · ${summon}，右键打开随手口袋，拖入文件或文件夹暂存，拖动灵宠调整位置`}
        aria-label={pocket > 0 ? `打开手边，灵宠叼住 ${pocket} 项` : "打开手边"}
      >
        {drag && <span className="island-drop-hint" role="status">松开暂存</span>}
        {remaining > 0 && !pocket && !drag && !timing && !mood?.text && (
          <span className="island-queue" aria-hidden="true">{remaining}</span>
        )}
        <span className="island-face">
          <Greeter key={greeting} shape={dock.shape} />
        </span>
        {timing && !drag ? (
          <span
            className="copy-timing"
            role="status"
            title={"识字 " + timing.read + " ms · 写入 " + timing.copy + " ms"}
          >
            已复制
            <br />
            {timing.total} ms
          </span>
        ) : mood?.text && !drag ? (
          <span className={`island-whisper mood-${mood.mood}`} role="status">
            {mood.text}
          </span>
        ) : null}
      </button>
      {hint?.version && tray !== "pocket" && !moving && !timing && !mood?.text
        && (tray === "update" || (!drag && !remaining)) && (
        <CompanionUpdate key={orbitKey + "-" + hint.version} hint={hint} expand={expandUpdate}
          offsetY={offset[1]} reverse={dock.dock_x < 0.5} hasPocket={pocket > 0} />
      )}
      {/* Keep an expanded ring mounted during drag so the native target stays under the pointer. */}
      {pocket > 0 && tray !== "update" && !moving && !timing && !mood?.text && (
        <PocketOrbit key={orbitKey} count={pocket} recent={recent} folders={previewFolders ?? new Set(folders)} side={side} offsetX={offset[0]}
          pointer={pocketPointer} receiving={drag}
          remove={(path) => (onRemove ?? remove)([path])}
          reveal={isTauriEnv() ? (path) => api.revealInFolder(path, true) : undefined}
          dragFile={isTauriEnv() ? (path) => invoke<void>("drag_pocket_file", { path }) : undefined}
          expand={expandPocket} open={openPocket} copy={api.copyText} offsetY={offset[1]}/>
      )}
    </div>
  );
}
