import { useState } from "react";
import {
  chord,
  keyLabels,
  labelKey,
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
  return (
    <section className="dock-options shot-keys">
      <div>
        <strong>截图快捷键</strong>
        <button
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
            key={action}
            aria-label={"设置" + keyLabels[action] + "快捷键"}
            aria-pressed={recording === action}
            data-recording-shortcut={recording === action || undefined}
            onClick={() => {
              record(action);
              warn("");
            }}
            onBlur={() => record(undefined)}
            onKeyDown={(e) => {
              if (recording !== action || e.key === "Tab") return;
              e.preventDefault();
              e.stopPropagation();
              if (e.key === "Escape") {
                record(undefined);
                warn("");
                return;
              }
              if (e.repeat || ["Shift", "Control", "Alt", "Meta"].includes(e.key)) return;
              const key = chord(e.nativeEvent);
              const issue = validateKey(value, action, key);
              warn(issue);
              if (issue) return;
              change({ ...value, keys: { ...value.keys, [action]: key } });
              record(undefined);
            }}
          >
            {keyLabels[action]}
            <kbd>{recording === action ? "请按键…" : labelKey(value.keys[action])}</kbd>
          </button>
        ))}
      </div>
      {warning && <p role="alert">{warning}</p>}
      <p>
        {isTauriEnv() && (value.global ? "全局截图已选择，保存后检查系统占用。" : "仅面板内响应快捷键，收起后可使用托盘菜单。")}
        桌面版框选识字后自动复制，其他按键仅在截图时生效。
      </p>
    </section>
  );
}
