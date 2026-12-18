import { useEffect, useState } from "react";
import { Channel, invoke } from "@tauri-apps/api/core";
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
    // Only a focused recorder can consume a system shortcut. End the lease on blur or unmount.
    const cancel = () => record(undefined);
    window.addEventListener("blur", cancel);
    const channel = isTauriEnv() ? new Channel<boolean>() : null;
    let disposed = false;
    if (channel) {
      channel.onmessage = quick => {
        if (!disposed) applyKey(quick ? readKeys().keys.quick : readKeys().keys.capture);
      };
      void invoke("record_capture_key", { channel }).catch(() => {
        if (!disposed) {
          warn("无法录入全局按键，请重试");
          cancel();
        }
      });
    }
    return () => {
      disposed = true;
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("blur", cancel);
      if (channel) void invoke("record_capture_key", { channel: null }).catch(() => {});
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
