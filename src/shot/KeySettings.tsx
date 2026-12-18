import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  chord,
  keyLabels,
  labelKey,
  readKeys,
  validateKey,
  type Action,
  type ShotKeys,
  defaultKeys,
} from "./keys";
import { modifier } from "../launcher";
import { isTauriEnv } from "../api";

// Recording only changes the draft. Closing settings without saving leaves shortcuts intact.
export function KeySettings({
  value,
  change,
}: {
  /** Pending key bindings for this settings dialog. */
  value: ShotKeys;
  /** Replace the draft without registering global shortcuts during recording. */
  change: (next: ShotKeys) => void;
}) {
  const [recording, record] = useState<Action>();
  const [warning, warn] = useState("");

  // macOS WKWebView does not focus <button> elements on click. Capture keys on window
  // instead so shortcut recording works reliably on macOS and intercepts Esc before modal close.
  useEffect(() => {
    if (!recording) return;
    const applyKey = (key: string) => {
      const issue = validateKey(value, recording, key);
      warn(issue);
      if (issue) return;
      change({ ...value, keys: { ...value.keys, [recording]: key } });
      record(undefined);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Tab") {
        record(undefined);
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      if (e.key === "Escape") {
        record(undefined);
        warn("");
        return;
      }
      if (e.repeat || ["Shift", "Control", "Alt", "Meta"].includes(e.key)) return;
      applyKey(chord(e));
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("[data-recording-shortcut]")) return;
      record(undefined);
    };
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("pointerdown", onPointerDown, true);
    // If the user presses a currently active OS global capture hotkey while recording,
    // Rust emits `capture-shortcut` instead of letting WKWebView see keydown.
    const offNative = isTauriEnv()
      ? listen<boolean>("capture-shortcut", ({ payload }) => {
          const active = readKeys().keys;
          applyKey(payload ? active.quick : active.capture);
        })
      : null;
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("pointerdown", onPointerDown, true);
      if (offNative) void offNative.then((fn) => fn());
    };
  }, [recording, value, change]);

  return (
    <section className="dock-options shot-keys">
      <div>
        <strong>截图快捷键</strong>
        <button
          type="button"
          onClick={() => {
            change(defaultKeys);
            warn("");
            record(undefined);
          }}
        >
          恢复默认
        </button>
      </div>
      <p>点击按键后直接按 F1–F24 或组合键，Esc 取消录入。</p>
      {[value.keys.capture, value.keys.quick].includes("F1") && (
        <p>F1 已用于截图功能。查看详情请用 {modifier}Enter。</p>
      )}
      {isTauriEnv() && (
        <label className="flex gap-2 my-2 items-center">
          <input
            type="checkbox"
            checked={value.global}
            onChange={(e) => change({ ...value, global: e.target.checked })}
          />
          全局快捷键（默认开启，面板收起后也能截图和框选识字）
        </label>
      )}
      <div className="key-list">
        {(Object.keys(keyLabels) as Action[]).map((action) => (
          <button
            type="button"
            key={action}
            aria-label={"设置" + keyLabels[action] + "快捷键"}
            aria-pressed={recording === action}
            data-recording-shortcut={recording === action || undefined}
            onClick={(e) => {
              if (recording === action) {
                record(undefined);
                warn("");
                return;
              }
              e.currentTarget.focus();
              record(action);
              warn("");
            }}
          >
            {keyLabels[action]}
            <kbd>{recording === action ? "请按键…" : labelKey(value.keys[action])}</kbd>
          </button>
        ))}
      </div>
      {warning && <p role="alert">{warning}</p>}
      <p>
        {isTauriEnv() && (value.global ? "全局截图已选择，保存后检查系统占用。" : "仅展开面板时响应快捷键。")}
        框选识字后自动复制。聚焦钉图时，「提取文字」直接复制文字，「复制」复制图片。
      </p>
    </section>
  );
}
