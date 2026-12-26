import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { emitTo, listen } from "@tauri-apps/api/event";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { isTauriEnv } from "./api";
import type { UpdateState } from "./types";
import { canInstallHint, companionHint, type UpdateHint } from "./companionUpdate";

// The floating window may still be starting up. It requests another snapshot on wake.
const sendHint = (hint: UpdateHint) => emitTo("island", "update-hint", hint).catch(() => {});

const interval = 60 * 60 * 1000;
const retry = 15 * 60 * 1000;
const notifiedKey = "at-hand-notified-version";
const idle = { checking: false, available: false };

// Persist only the version number. A disabled OS notification never hides the in-app offer.
async function announce(version: string) {
  try {
    if (localStorage.getItem(notifiedKey) === version) return;
  } catch {
    /* Session deduplication still applies. */
  }
  try {
    await invoke("notify_update", { version });
    localStorage.setItem(notifiedKey, version);
  } catch {
    /* System notifications may be disabled. */
  }
}

// The main window stays alive while collapsed. All entry points share the same check and install lock.
export function useUpdates(notify: (message: string) => void) {
  const [updateState, setState] = useState<UpdateState>(idle);
  const [dismissed, dismiss] = useState("");
  const pending = useRef<Update | null>(null);
  const busy = useRef(false);
  const nextCheck = useRef(0);
  const timer = useRef<number>();
  const retryOnline = useRef(false);
  const mounted = useRef(false);
  const announced = useRef("");

  const handleCheckUpdate = useCallback(
    async (silent = false) => {
      if (!isTauriEnv()) {
        if (!silent) notify("当前为浏览器预览模式，请在桌面端检查更新");
        return;
      }
      if (busy.current || (silent && Date.now() < nextCheck.current)) return;
      busy.current = true;
      setState((prev) => ({ ...prev, checking: true, error: undefined }));
      try {
        const update = await check({ timeout: 15000 });
        if (!mounted.current) {
          await update?.close();
          return;
        }
        const old = pending.current;
        pending.current = update;
        if (old && old !== update) void old.close().catch(() => {});
        nextCheck.current = Date.now() + interval;
        retryOnline.current = false;
        if (!update) {
          setState({ ...idle, upToDate: !silent });
          if (!silent) notify("当前已是最新版本");
          return;
        }
        const { version, body } = update;
        if (!silent) dismiss("");
        setState({ checking: false, available: true, version, body });
        if (!silent) notify(`发现新版本 v${version}`);
        if (announced.current !== version) {
          announced.current = version;
          if (silent) void announce(version);
        }
      } catch (err) {
        // A transient failure keeps the last verified update available for manual retry.
        nextCheck.current = Date.now() + retry;
        retryOnline.current = true;
        if (mounted.current) {
          const message = "暂时无法检查更新 · " + String(err);
          setState((prev) => ({
            ...prev,
            checking: false,
            upToDate: false,
            error: silent ? undefined : message,
          }));
          if (!silent) notify(message);
        }
      } finally {
        busy.current = false;
        // Schedule from completion, including manual checks. A fixed retry poll can slip by 15 minutes.
        if (mounted.current) {
          clearTimeout(timer.current);
          const due = () => {
            if (!mounted.current) return;
            const remaining = nextCheck.current - Date.now();
            if (remaining > 0) timer.current = window.setTimeout(due, remaining);
            else return handleCheckUpdate(true);
          };
          timer.current = window.setTimeout(due, Math.max(0, nextCheck.current - Date.now()));
        }
      }
    },
    [notify],
  );

  useEffect(() => {
    if (!isTauriEnv()) return;
    mounted.current = true;
    const poll = () => handleCheckUpdate(true);
    const online = () => {
      if (retryOnline.current) nextCheck.current = 0;
      return poll();
    };
    timer.current = window.setTimeout(poll, 3500);
    window.addEventListener("online", online);
    window.addEventListener("focus", poll);
    return () => {
      mounted.current = false;
      clearTimeout(timer.current);
      window.removeEventListener("online", online);
      window.removeEventListener("focus", poll);
      void pending.current?.close().catch(() => {});
      pending.current = null;
    };
  }, [handleCheckUpdate]);

  const banner = updateState.version && updateState.version !== dismissed ? updateState.version : "";

  // Settings and the companion share a single installer and its busy lock.
  const handleInstallUpdate = useCallback(async () => {
    const update = pending.current;
    if (!update || busy.current) return;
    busy.current = true;
    setState((prev) => ({ ...prev, downloading: true, progress: 0, error: undefined }));
    try {
      let downloaded = 0;
      let total = 0;
      await update.downloadAndInstall((event) => {
        if (event.event === "Started") total = event.data.contentLength ?? 0;
        else if (event.event === "Progress") {
          downloaded += event.data.chunkLength;
          if (total)
            setState((prev) => ({
              ...prev,
              progress: Math.min(100, Math.round((downloaded / total) * 100)),
            }));
        } else setState((prev) => ({ ...prev, progress: 100 }));
      });
      await relaunch();
    } catch (err) {
      setState((prev) => ({ ...prev, downloading: false, error: "更新安装失败 · " + String(err) }));
    } finally {
      busy.current = false;
      // An overdue timer may have fired while the installer held the lock.
      if (mounted.current && Date.now() >= nextCheck.current) void handleCheckUpdate(true);
    }
  }, [handleCheckUpdate]);

  // The companion needs only a version and progress, never release URLs or installer handles.
  const hint = companionHint(updateState, banner);
  const latest = useRef(hint);
  useEffect(() => {
    latest.current = hint;
    if (isTauriEnv()) void sendHint(hint);
  }, [hint.version, hint.phase, hint.progress]);

  // A click on an old offer must never install a newly discovered version.
  useEffect(() => {
    if (!isTauriEnv()) return;
    let disposed = false;
    const stop = listen<string | null>("companion-update", ({ payload }) => {
      if (disposed) return;
      if (canInstallHint(latest.current, payload, pending.current?.version) && !busy.current) {
        void handleInstallUpdate();
      } else {
        void sendHint(latest.current);
      }
    });
    return () => {
      disposed = true;
      void stop.then((off) => off());
    };
  }, [handleInstallUpdate]);

  return { updateState, handleCheckUpdate, handleInstallUpdate, banner, dismiss };
}
