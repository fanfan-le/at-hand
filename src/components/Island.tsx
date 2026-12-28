import { Parachute } from "./Parachute";
import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { CompanionUpdate } from "./CompanionUpdate";
import { CompanionSense } from "./CompanionSense";
import type { UpdateHint } from "../companionUpdate";
import {
  detectClipboardSense,
  readSenseEnabled,
  type ClipboardSense,
} from "../clipboardSense";
import { PocketOrbit, usePocketCatch } from "../../assets/PocketOrbit";

import { usePocket } from "../usePocket";
import { previewDrop } from "../pocket";
import { islandHover } from "../islandHover";
import { formatSummonKey, isMac, summon } from "../launcher";
import { api, isTauriEnv } from "../api";

import { reduceMotion, useFlight } from "./useFlight";
import { releaseAt, workAreaRelease, type Flight } from "../flight";
import { isPixelPet } from "../../assets/PixelPets";
import { CompanionFace } from "../../assets/CompanionFace";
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
  const flight = useFlight(dock);
  const anchorSide = dockSide(dock);
  const side = anchorSide === "free" ? (dock.dock_x < 0.5 ? "left" : "right") : anchorSide;
  const [timing, setTiming] = useState<{ total: number; read: number; copy: number }>();
  const [remaining, setRemaining] = useState(0);
  const { snapshot: { count, paths, folders }, remove } = usePocket(true);
  const pocket = previewPaths?.length ?? count;
  const caught = usePocketCatch(pocket);
  const recent = previewPaths ? previewPaths.slice().reverse() : paths;
  const [offset, setOffset] = useState<[number, number]>([0, 0]);
  const pocketPointer = useRef<((x: number, y: number) => void) | null>(null);
  const [orbitKey, resetOrbit] = useState(0);
  const browsing = useRef(false);
  const frameRequest = useRef(0);
  const [openMode, setOpenMode] = useState(readOpenMode);
  const [senseEnabled, setSenseEnabled] = useState(readSenseEnabled);
  const senseEnabledRef = useRef(senseEnabled);
  senseEnabledRef.current = senseEnabled;
  const [sense, setSense] = useState<ClipboardSense | null>(null);
  const lastSenseOutput = useRef("");
  const [summonLabel, setSummonLabel] = useState(summon);
  const [mood, setMood] = useState<MoodNotice>();
  const [moodKey, setMoodKey] = useState(0);
  const triggerMood = useCallback((next: MoodNotice) => {
    setMood(next);
    setMoodKey((k) => k + 1);
  }, []);
  const [hint, setHint] = useState<UpdateHint>();
  const [tray, setTray] = useState<"pocket" | "update" | "sense" | null>(null);
  const trayRef = useRef(tray);
  trayRef.current = tray;
  const hiddenRef = useRef(false);
  const [hidden, setHidden] = useState(false);
  const [greeting, setGreeting] = useState(0);
  const [hovered, setHovered] = useState(false);
  const [moving, setMoving] = useState(false);
  const [drag, setDrag] = useState(false);
  const grip = useRef<{
    id: number; x: number; y: number; startX: number; startY: number;
    lastX: number; lastY: number; time: number; velocity?: [number, number];
  } | null>(null);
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
    if (active) flight.stop();
    setDrag(active);
  }

  // Reserve desktop space only while the tray is open. The pet keeps its screen coordinates.
  const expand = useCallback((expanded: boolean, fileTray = false, large = false, searchable = false) => {
    clearHover();
    browsing.current = expanded;
    if (!isTauriEnv()) return;
    const id = ++frameRequest.current;
    void invoke<[number, number]>("pocket_frame", { expanded, fileTray, large, searchable }).then((next) => {
      if (id === frameRequest.current) setOffset(next);
    }).catch(() => {
      if (expanded && id === frameRequest.current) resetOrbit((n) => n + 1);
    });
  }, []);

  // Only one popover may own the extra native window space at a time.
  const expandPocket = useCallback((open: boolean, large: boolean, searchable: boolean) => {
    setTray(open ? "pocket" : null);
    expand(open, true, large, searchable);
  }, [expand]);
  const expandUpdate = useCallback((open: boolean) => {
    setTray(open ? "update" : null);
    expand(open);
  }, [expand]);
  const expandSense = useCallback((open: boolean) => {
    setTray((prev) => (open ? "sense" : prev === "sense" ? null : prev));
    expand(open);
  }, [expand]);
  const dismissSense = useCallback(() => {
    setSense(null);
  }, []);
  const applySense = useCallback((item: ClipboardSense) => {
    lastSenseOutput.current = item.output.trim();
    setSense(null);
    void api
      .copyText(item.output)
      .then(() => triggerMood({ mood: "happy", text: "已递给你" }))
      .catch(() => triggerMood({ mood: "catch", text: "复制失败" }));
  }, [triggerMood]);

  // Only explicit full-pocket actions should open the launcher.
  function openPocket() {
    clearHover();
    resetOrbit((n) => n + 1);
    if (isTauriEnv()) void invoke("open_tools");
    else onPocket?.();
  }

  // Coalesce high-frequency pointer events, but commit the final position immediately.
  function moveWindow(grabX: number, grabY: number, finished: boolean, e: React.PointerEvent, velocity?: [number, number]) {
    cancelAnimationFrame(moveFrame.current);
    const force = e.shiftKey;
    const releasePoint = finished && !isMac ? workAreaRelease(e, screen) : null;
    const update = () => {
      const id = flight.epoch.current;
      void invoke<(Flight & { toss: boolean }) | null>("move_island", {
        grabX, grabY, force, finished, releaseAt: releasePoint, toss: !!velocity,
        petPercent: dock.pet_percent, parachute: !reduceMotion(),
      })
        .then(plan => { if (plan && id === flight.epoch.current) flight.start(plan, plan.toss ? velocity : undefined); })
        .catch(() => { if (id === flight.epoch.current) flight.restore(); });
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
    const tilt = Math.max(-14, Math.min(14, 12 * (e.screenX - point.lastX) / Math.max(8, e.timeStamp - point.time)));
    const elapsed = Math.max(8, e.timeStamp - point.time);
    if (point.lastX !== e.screenX || point.lastY !== e.screenY) {
      point.velocity = [(e.screenX - point.lastX) * 1000 / elapsed, (e.screenY - point.lastY) * 1000 / elapsed];
      point.lastX = e.screenX;
      point.lastY = e.screenY;
      point.time = e.timeStamp;
    }
    const velocity = finished && !e.shiftKey && elapsed < 90 && isPixelPet(dock.shape)
      && point.velocity && Math.hypot(...point.velocity) > 750 && !reduceMotion() ? point.velocity : undefined;
    e.currentTarget.style.setProperty("--lean", (finished || reduceMotion() ? 0 : tilt) + "deg");
    setMoving(!finished);
    if (isTauriEnv()) {
      moveWindow(point.x, point.y, finished, e, velocity);
    } else {
      const { width: w, height: h } = e.currentTarget.getBoundingClientRect();
      const width = Math.max(0, innerWidth - w), height = Math.max(0, innerHeight - h);
      const clamp = (v: number, max: number) => Math.max(0, Math.min(max, v));
      const x = clamp(e.clientX - point.x, width), y = clamp(e.clientY - point.y, height);
      if (!finished) return previewPosition((x+w/2)/innerWidth, (y+h/2)/innerHeight);
      const plan: Flight = { width, height, start: [x,y], pet: [w,h],
        home: [clamp(dock.dock_x * innerWidth - w/2, width), clamp(dock.dock_y * innerHeight - h/2, height)] };
      const next = releaseAt(plan, e.shiftKey, reduceMotion());
      if (!next) flight.start(plan);
      else {
        void setDock({ ...dock, ...next });
        if (velocity) {
          const target: [number, number] = [
            clamp(next.dock_x * innerWidth - w / 2, width),
            clamp(next.dock_y * innerHeight - h / 2, height),
          ];
          flight.start({ ...plan, start: target, home: target }, velocity);
        }
      }
    }
  }

  useEffect(() => {
    if (!isTauriEnv()) return clearHover;
    const copied = listen<NonNullable<typeof timing>>("ocr-copied", ({ payload }) =>
      setTiming(payload),
    );
    const queue = listen<number>("queue-size", ({ payload }) => setRemaining(payload));
    const feedback = listen<string>("pocket-feedback", ({ payload }) => triggerMood({ mood: "catch", text: payload }));
    const close = listen("pocket-close", () => {
      hiddenRef.current = true;
      setHidden(true);
      setSense(null);
      flight.stop();
      resetOrbit((n) => n + 1);
    });
    const hoverPref = listen<OpenMode>("hover-open", ({ payload }) => {
      clearHover();
      setOpenMode(payload);
    });
    const sensePref = listen<boolean>("sense-pref", ({ payload }) => {
      setSenseEnabled(payload);
      if (!payload) setSense(null);
    });
    const sensed = listen<string>("clipboard-sensed", ({ payload }) => {
      if (hiddenRef.current) return;
      if (trayRef.current === "pocket" || trayRef.current === "update") return;
      const trimmed = payload.trim();
      if (!trimmed || trimmed === lastSenseOutput.current) return;
      const next = senseEnabledRef.current ? detectClipboardSense(trimmed) : null;
      if (next) {
        setMood(undefined);
        setSense(next);
      } else {
        triggerMood({ mood: "happy", text: "✓ 已收录" });
      }
    });
    const imageAdded = listen("clipboard-image-added", () => {
      if (hiddenRef.current) return;
      if (trayRef.current === "pocket" || trayRef.current === "update") return;
      triggerMood({ mood: "happy", text: "✓ 已收图" });
    });
    const shortcutChanged = listen<string>("summon-shortcut-changed", ({ payload }) => {
      setSummonLabel(formatSummonKey(payload));
    });
    void api
      .getSettings()
      .then((s) => setSummonLabel(formatSummonKey(s.shortcut)))
      .catch(() => {});
    const pocketDrag = listen<boolean>("pocket-drag", ({ payload }) => {
      trackDrop(payload);
    });
    const pointer = listen<[number, number]>("pocket-pointer", ({ payload: [x, y] }) => {
      if (!grip.current) pocketPointer.current?.(x, y);
    });
    const react = listen<MoodNotice>("companion-mood", ({ payload }) => triggerMood(payload));
    // A late-mounted or restored companion can miss an earlier update announcement.
    const sync = () => invoke("companion_update", { version: null }).catch(() => {});
    const updates = listen<UpdateHint>("update-hint", ({ payload }) => setHint(payload));
    void updates.then(sync);
    const greet = listen("greet", () => {
      hiddenRef.current = false;
      flight.stop(false);
      setHidden(false);
      setGreeting((n) => n + 1);
      setMoodKey((k) => k + 1);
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
      sensePref.then((off) => off());
      sensed.then((off) => off());
      imageAdded.then((off) => off());
      shortcutChanged.then((off) => off());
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
    if (isTauriEnv()) return;
    const onPreviewSense = (e: Event) => {
      const text = String((e as CustomEvent<string>).detail || "").trim();
      if (!text) return;
      const next = senseEnabledRef.current ? detectClipboardSense(text) : null;
      if (next) {
        setMood(undefined);
        setSense(next);
      } else {
        triggerMood({ mood: "happy", text: "✓ 已收录" });
      }
    };
    window.addEventListener("preview-clipboard-sensed", onPreviewSense);
    return () => window.removeEventListener("preview-clipboard-sensed", onPreviewSense);
  }, [triggerMood]);

  useEffect(() => {
    if (!mood) return;
    const ms = mood.mood === "care" ? 6500 : 1850;
    const timer = setTimeout(() => setMood(undefined), ms);
    return () => clearTimeout(timer);
  }, [mood, moodKey]);

  return (
    <div ref={flight.root} className="island-dock" data-shape={dock.shape} data-companion={dock.shape} data-tray={tray}
      data-win-drop={isTauriEnv() && /^Win/i.test(navigator.platform)}
      data-facing={dock.dock_x < 0.5 ? "right" : "left"}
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
      {flight.gliding && <Parachute shape={dock.shape} />}
      {flight.gliding && (
        <svg className="magic-puff" viewBox="0 0 100 100" aria-hidden="true">
          <g className="puff-cloud" fill="white" stroke="var(--edge)" strokeWidth="1.2">
            <path d="M26 73C6 73 5 45 20 42C15 32 28 18 40 24C47 9 73 17 71 32C87 28 97 49 85 59C94 73 74 86 63 77C52 91 32 86 26 73Z"/>
            <path d="M17 59Q24 73 39 66Q46 80 60 70Q73 77 83 64Q82 81 63 77C52 91 32 86 26 73Q16 72 17 59Z"
              fill="var(--wash)" stroke="none"/>
          </g>
          <g className="puff-stars" fill="#ffc34e" stroke="#ac620b" strokeWidth=".8">
            <path d="M24 9Q25 19 34 20Q25 22 24 32Q22 22 13 20Q22 19 24 9M79 56Q80 64 87 65Q80 67 79 75Q77 67 70 65Q77 64 79 56"/>
            <g fill="white" stroke="var(--accent)">
              <circle cx="75" cy="20" r="5"/><circle cx="85" cy="31" r="2.5"/>
              <circle cx="16" cy="66" r="3"/><circle cx="25" cy="77" r="4"/>
            </g>
          </g>
        </svg>
      )}
      <button
        className="island"
        onContextMenu={(e) => {
          e.preventDefault();
          flight.stop();
          openPocket();
        }}
        data-drag={drag}
        data-caught={caught}
        data-mood={mood?.mood || ""}
        data-shape={dock.shape}
        data-side={side}
        onPointerEnter={(event) => {
          setHovered(true);
          if (performance.now() < resumeHover.current) return;
          if (flight.flying || browsing.current || event.pointerType !== "mouse" || event.buttons || openMode === "click" || drag || moving || grip.current || mood?.text) return;
          hover.enter(event.screenX, event.screenY, openMode, () => {
            if (!grip.current && !browsing.current) onOpen(openMode === "preview");
          });
        }}
        onPointerLeave={() => { setHovered(false); hover.leave(); }}
        onPointerDown={(e) => {
          clearHover();
          if (!e.isPrimary || e.button !== 0) return;
          if (browsing.current) resetOrbit((n) => n + 1);
          const rect = e.currentTarget.getBoundingClientRect();
          moved.current = flight.stop(false);
          grip.current = {
            id: e.pointerId,
            x: e.clientX - rect.left,
            y: e.clientY - rect.top,
            lastX: e.screenX, lastY: e.screenY, time: e.timeStamp,
            startX: e.screenX,
            startY: e.screenY,
          };
          e.currentTarget.setPointerCapture(e.pointerId);
          if (moved.current) move(e, false);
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
          e.currentTarget.style.removeProperty("--lean");
          flight.restore();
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
        title={`${pocket > 0 ? `已叼住 ${pocket} 项 · ` : ""}${openMode === "click" ? "点击" : "悬停或点击"}打开手边${summonLabel && summonLabel !== "已关闭" ? ` · ${summonLabel}` : ""}，右键打开随手口袋，拖入文件或文件夹暂存，拖动调整位置，顶部松手开伞，按住 Shift 停靠`}
        aria-label={pocket > 0 ? `打开手边，灵宠叼住 ${pocket} 项` : "打开手边"}
      >
        {drag && <span className="island-drop-hint" role="status">松开暂存</span>}
        {remaining > 0 && !pocket && !drag && !timing && !mood?.text && (
          <span className="island-queue" aria-hidden="true">{remaining}</span>
        )}
        {mood?.mood === "happy" && !drag && (
          <span key={"ring-" + moodKey} className="island-mood-ring" aria-hidden="true" />
        )}
        <span key={mood?.mood === "happy" ? "hop-" + moodKey : "face"} className="island-face">
          <CompanionFace key={greeting} paused={hidden} shape={dock.shape} hovered={hovered} moving={moving || flight.flying}
            pixel={{ ...dock.pixel, side: anchorSide, flying: flight.gliding, bounce: flight.tossing, busy: remaining > 0,
              quiet: !!(tray || timing || mood?.text || hint?.version || pocket || drag) }}
            drag={drag} caught={caught} loaded={pocket > 0} happy={mood?.mood === "happy"} />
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
          <span key={"w-" + moodKey} className={`island-whisper mood-${mood.mood}`} role="status">
            {mood.text}
          </span>
        ) : null}
      </button>
      {sense && tray !== "pocket" && tray !== "update" && !hidden && !moving && !flight.flying && !drag && (
        <CompanionSense
          key={sense.kind + ":" + sense.output}
          sense={sense}
          expand={expandSense}
          offsetY={offset[1]}
          reverse={dock.dock_x < 0.5}
          onApply={applySense}
          onDismiss={dismissSense}
        />
      )}
      {hint?.version && tray !== "pocket" && !sense && !moving && !flight.flying && !timing && !mood?.text
        && (tray === "update" || (!drag && !remaining)) && (
        <CompanionUpdate key={orbitKey + "-" + hint.version} hint={hint} expand={expandUpdate}
          offsetY={offset[1]} reverse={dock.dock_x < 0.5} hasPocket={pocket > 0} />
      )}
      {/* Keep an expanded tray mounted during drag so the native target stays under the pointer. */}
      {pocket > 0 && tray !== "update" && !sense && !moving && !flight.flying && !timing && !mood?.text && (
        <PocketOrbit key={orbitKey} count={pocket} recent={recent} folders={previewFolders ?? new Set(folders)} side={side} offsetX={offset[0]}
          pointer={pocketPointer} receiving={drag}
          remove={onRemove ?? remove}
          reveal={isTauriEnv() ? (path) => api.revealInFolder(path, true) : undefined}
          dragFiles={isTauriEnv() ? (paths) => invoke<void>("drag_pocket_files", { paths }) : undefined}
          expand={expandPocket} open={openPocket} copy={api.copyText} offsetY={offset[1]}/>
      )}
    </div>
  );
}
