import { useCallback, useEffect, useState, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { isTauriEnv } from "./api";
import { emptyReport } from "./report";
import type { DeskTab } from "./components/Workbench";

const preference = "desk-selection-enabled";
const noSelection = { text: "", error: "" };

// Keep drafts in main-window memory across tab switches and screenshot sessions.
export function useDeskIntake(show: (tab: DeskTab) => void) {
  const [draft, setDraft] = useState(emptyReport);
  const figures = useRef(draft.figures);
  figures.current = draft.figures;
  const [selection, setSelection] = useState(noSelection);
  const [enabled, setEnabled] = useState(false);
  const [warning, warn] = useState("");
  const [reportError, setReportError] = useState("");

  // Only remember a binding that the OS actually accepted.
  const bind = useCallback(async (on: boolean, save = false) => {
    if (!isTauriEnv()) return;
    try {
      await invoke("bind_selection", { enabled: on });
      setEnabled(on);
      warn("");
      if (save) localStorage.setItem(preference, String(on));
    } catch (e) {
      warn(String(e));
    }
  }, []);

  const start = useCallback(() => {
    try {
      if (localStorage.getItem(preference) !== "false") void bind(true);
    } catch {
      warn("无法读取划词偏好，可手动开启");
    }
  }, [bind]);

  useEffect(() => {
    let disposed = false;
    // Reject oversized drafts without evicting a previous screenshot or caption.
    const add = (blob: Blob) => {
      if (disposed) return;
      const figure = { id: crypto.randomUUID(), blob, note: "" };
      if (
        figures.current.length >= 8 ||
        figures.current.reduce((n, f) => n + f.blob.size, blob.size) > 36 * 1024 * 1024
      ) {
        setReportError("本次截图未加入。每份报告最多 8 张、合计 36 MB，请先移除部分图片。");
      } else {
        setReportError("");
        setDraft((old) => ({ ...old, figures: [...old.figures, figure] }));
      }
      show("报告");
    };
    const preview = (event: Event) => add((event as CustomEvent<Blob>).detail);
    if (!isTauriEnv()) {
      window.addEventListener("report-preview", preview);
      return () => window.removeEventListener("report-preview", preview);
    }
    const text = listen<[string, string]>("desk-selection", ({ payload }) => {
      if (disposed || document.querySelector("[data-recording-shortcut]")) return;
      setSelection({ text: payload[0], error: payload[1] });
      show("文本");
    });
    const image = listen<boolean>("capture-ended", async ({ payload }) => {
      if (!payload || disposed) return;
      try {
        const bytes = await invoke<ArrayBuffer>("take_report_frame");
        add(new Blob([bytes], { type: "image/png" }));
      } catch (error) {
        if (!disposed) {
          setReportError("未能读取截图 · " + String(error));
          show("报告");
        }
      }
    });
    return () => {
      disposed = true;
      for (const off of [image, text]) void off.then((fn) => fn());
    };
  }, [show]);

  return {
    draft,
    setDraft,
    reportError,
    setReportError,
    selection,
    enabled,
    warning,
    bind,
    start,
    clearSelection: () => setSelection(noSelection),
  };
}

export type Intake = ReturnType<typeof useDeskIntake>;
