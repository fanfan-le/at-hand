import { useEffect, useLayoutEffect, useState } from "react";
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
import {
  getOcrEngineStatus,
  readOcrMode,
  readQuickOcr,
  saveQuickOcr,
  saveOcrMode,
  terminateOcrWorker,
  type OcrEngineStatus,
  type OcrMode,
} from "./ocrHost";
import { modifier } from "../launcher";
import { isTauriEnv } from "../api";

// Recording only changes the draft. Closing settings without saving leaves shortcuts intact.
export function KeySettings({
  value,
  change,
  localShortcuts,
}: {
  /** Warn only on the affected global action, never on unrelated settings. */
  localShortcuts: readonly string[];
  /** Pending key bindings for this settings dialog. */
  value: ShotKeys;
  /** Replace the draft without registering global shortcuts during recording. */
  change: (next: ShotKeys) => void;
}) {
  const [recording, record] = useState<Action>();
  const [warning, warn] = useState<{ action: Action; message: string }>();
  const [ocrMode, setOcrMode] = useState<OcrMode>(readOcrMode);
  const [quickOcr, setQuickOcr] = useState(readQuickOcr);
  const [ocrStatus, setOcrStatus] = useState<OcrEngineStatus | null>(null);

  useEffect(() => {
    if (!isTauriEnv()) return;
    let active = true;
    void getOcrEngineStatus().then((status) => {
      if (active) setOcrStatus(status);
    });
    return () => {
      active = false;
    };
  }, []);

  function pickOcrMode(next: OcrMode) {
    setOcrMode(next);
    saveOcrMode(next);
    if (next === "native") terminateOcrWorker();
  }

  // macOS WKWebView does not focus <button> elements on click. Capture keys on window
  // instead so shortcut recording works reliably on macOS and intercepts Esc before modal close.
  useLayoutEffect(() => {
    if (!recording) return;
    // The DOM and the OS can report the same press. Settle the attempt once, even
    // when validation fails, so subsequent keys always return to the application.
    let finished = false;
    const cancel = () => {
      finished = true;
      record(undefined);
    };
    const applyKey = (key: string) => {
      if (finished) return;
      cancel();
      const issue = validateKey(value, recording, key);
      if (issue) {
        warn({ action: recording, message: issue });
        return;
      }
      if (key !== value.keys[recording]) change({ ...value, keys: { ...value.keys, [recording]: key } });
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (finished) return;
      if (e.key === "Tab") return cancel();
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      if (e.key === "Escape") return cancel();
      // Right Alt can arrive as AltGraph. A modifier alone is never a completed chord.
      if (e.repeat || ["Shift", "Control", "Alt", "AltGraph", "Meta", "OS"].includes(e.key) ||
        /^(Shift|Control|Alt|Meta)(Left|Right)$/.test(e.code)) return;
      applyKey(chord(e));
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("[data-recording-shortcut]")) return;
      cancel();
    };
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("pointerdown", onPointerDown, true);
    // Only a focused recorder can consume a system shortcut. End the lease on blur or unmount.
    window.addEventListener("blur", cancel);
    const channel = isTauriEnv() ? new Channel<boolean>() : null;
    if (channel) {
      channel.onmessage = quick => {
        applyKey(quick ? readKeys().keys.quick : readKeys().keys.capture);
      };
      void invoke("record_capture_key", { channel }).catch(() => {
        if (!finished) {
          cancel();
          warn({ action: recording, message: "无法录入全局按键，请重试" });
        }
      });
    }
    return () => {
      finished = true;
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("blur", cancel);
      if (channel) void invoke("record_capture_key", { channel: null }).catch(() => {});
    };
  }, [recording, value, change]);

  return (
    <>
      {isTauriEnv() && (
        <section className="dock-options">
          <div>
            <strong>提取文字快捷键的默认操作</strong>
          </div>
          <div role="group" aria-label="提取文字快捷键的默认操作">
            {[false, true].map((quick) => (
              <button
                key={String(quick)}
                type="button"
                aria-pressed={quickOcr === quick}
                onClick={() => setQuickOcr(saveQuickOcr(quick))}
              >
                {quick ? "快速识别" : "核对复制"}
              </button>
            ))}
          </div>
          <p>框选后按 {labelKey(value.keys.ocr)} 执行所选操作。截图工具栏始终显示两项，快速识别会直接复制并关闭截图，核对复制可先编辑文字。</p>
          <div>
            <strong>截图识字引擎</strong>
            <span className="text-xs text-slate-500">
              {ocrStatus === null
                ? "检测中…"
                : ocrStatus.neuralReady
                  ? "PP-OCRv4 本地模型已就绪"
                  : "未检测到离线模型，将自动回退系统原生"}
            </span>
          </div>
          <div role="group" aria-label="截图识字引擎">
            <button
              type="button"
              aria-pressed={ocrMode === "neural"}
              onClick={() => pickOcrMode("neural")}
            >
              高精度离线（PP-OCRv4，推荐）
            </button>
            <button
              type="button"
              aria-pressed={ocrMode === "native"}
              onClick={() => pickOcrMode("native")}
            >
              系统原生（极速）
            </button>
          </div>
          <p>
            {ocrMode === "neural"
              ? "内置离线 PP-OCRv4 神经网络引擎，对中英文混排、代码路径、标点符号及深色界面识别更准确；空闲 3 分钟自动释放内存。"
              : "直接调用系统内置识字引擎（已优化中文去空格与多语言匹配），启动零开销。"}
          </p>
        </section>
      )}
      <section className="dock-options shot-keys">
      <div>
        <strong>截图快捷键</strong>
        <button
          type="button"
          onClick={() => {
            change(defaultKeys);
            warn(undefined);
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
            onChange={(e) => {
              warn(undefined);
              change({ ...value, global: e.target.checked });
            }}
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
                warn(undefined);
                return;
              }
              e.currentTarget.focus();
              record(action);
              warn(undefined);
            }}
          >
            {keyLabels[action]}
            <kbd>{recording === action ? "请按键…" : labelKey(value.keys[action])}</kbd>
            {warning?.action === action ? (
              <span role="alert">{warning.message}</span>
            ) : value.global && (action === "capture" || action === "quick") &&
              localShortcuts.includes(value.keys[action]) && (
                <span role="alert">全局不可用，仅面板内生效</span>
              )}
          </button>
        ))}
      </div>
      <p>
        {isTauriEnv() && (value.global ? "更换全局快捷键时，保存后检查系统占用。" : "仅展开面板时响应快捷键。")}
        框选识字后自动复制。聚焦钉图时，「提取文字」直接复制文字，「复制」复制图片。
      </p>
    </section>
    </>
  );
}
