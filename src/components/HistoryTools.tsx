import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { isTauriEnv } from "../api";

type Status = [number, boolean, string[]];
type ReplayInfo = { enabled: boolean; frames: { id: number; capturedAt: number }[]; bytes: number };

// Fetch only the selected preview and release the blob when the user navigates away.
export function HistoryTools() {
  const [[until, enabled, ids], setStatus] = useState<Status>([0, false, []]);
  const [replay, setReplay] = useState<ReplayInfo>({ enabled: false, frames: [], bytes: 0 });
  const [id, select] = useState("");
  const [src, setSrc] = useState("");
  const [msg, say] = useState("");
  const [busy, setBusy] = useState(false);
  const current = ids.includes(id) ? id : ids[0];
  async function options(minutes: number | null = null, images: boolean | null = null, clear = false) {
    if (!isTauriEnv()) return;
    try {
      setStatus(await invoke<Status>("history_options", { minutes, images, clear }));
    } catch (e) {
      say(String(e));
    }
  }
  async function updateReplay(nextEnabled: boolean | null = null, clear = false) {
    if (!isTauriEnv()) return;
    try {
      setReplay(await invoke<ReplayInfo>("replay_status", { enabled: nextEnabled, clear }));
      if (nextEnabled !== null) say(nextEnabled ? "已开启 30 秒纯内存回看" : "已关闭并清空回看缓存");
      else if (clear) say("已清空回看缓存");
    } catch (e) {
      say(String(e));
    }
  }
  useEffect(() => {
    void options();
    void updateReplay();
    const timer = setInterval(() => {
      void options();
      void updateReplay();
    }, 3000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    let live = true,
      url = "";
    setSrc("");
    if (current)
      void invoke<ArrayBuffer>("history_image", { id: current, action: "preview" })
        .then((data) => {
          if (live) {
            url = URL.createObjectURL(new Blob([data], { type: "image/png" }));
            setSrc(url);
          }
        })
        .catch((e) => {
          if (live) say(String(e));
        });
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [current]);
  async function act(action: string) {
    if (busy) return;
    setBusy(true);
    try {
      await invoke("history_image", { id: current, action });
      say(action === "copy" ? "已复制图片" : "已移除图片");
      await options();
    } catch (e) {
      say(String(e));
    } finally {
      setBusy(false);
    }
  }
  if (!isTauriEnv()) return <p>剪贴板隐私设置仅在桌面版可用。</p>;
  return (
    <>
      <strong>{until ? "暂停至 " + new Date(until * 1000).toLocaleTimeString() : "暂停记录"}</strong>
      <div className="desk-actions">
        {[5, 15, 30, 0].map((n) => (
          <button key={n} onClick={() => void options(n)} disabled={!n && !until}>
            {n ? n + " 分钟" : "恢复"}
          </button>
        ))}
      </div>
      <label>
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => void options(null, e.target.checked)}
        />{" "}
        本次运行记录图片
      </label>
      <p>
        需先在偏好设置开启剪贴板历史。图片仅存内存，最多 10 张、共 48
        MiB，关闭选项或退出即清空。暂停仅在本次运行生效。
      </p>
      {current && (
        <>
          <div className="desk-actions">
            {ids.map((key, i) => (
              <button key={key} aria-pressed={key === current} onClick={() => select(key)}>
                {i + 1}
              </button>
            ))}
          </div>
          {src && <img alt="剪贴板预览" src={src} />}
          <div className="desk-actions">
            <button disabled={busy} onClick={() => act("copy")}>
              复制图片
            </button>
            <button disabled={busy} onClick={() => act("delete")}>
              移除这张
            </button>
            <button onClick={() => void options(null, null, true)}>清空图片</button>
          </div>
        </>
      )}
      <hr />
      <strong>30 秒闪过报错回看</strong>
      <label>
        <input
          type="checkbox"
          checked={replay.enabled}
          onChange={(e) => void updateReplay(e.target.checked)}
        />{" "}
        开启纯内存回看（每 3 秒存 1 帧，最多 10 帧 / 18 MiB）
      </label>
      <p>
        默认关闭，不写磁盘，关闭开关或退出即清空。主面板隐藏时自动记录，遇到一闪而过的报错弹窗可立刻回看并框选识字。
      </p>
      <div className="desk-actions">
        <button
          disabled={busy || !replay.frames.length}
          onClick={() =>
            void invoke("open_replay").catch((e) => say(String(e)))
          }
        >
          立即回看（{replay.frames.length}/10 帧 · {(replay.bytes / (1024 * 1024)).toFixed(1)} MB）
        </button>
        <button disabled={busy || !replay.frames.length} onClick={() => void updateReplay(null, true)}>
          清空回看
        </button>
      </div>
      <p role="status">{msg}</p>
    </>
  );
}
