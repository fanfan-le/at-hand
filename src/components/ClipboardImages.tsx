import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Copy, Download, Image as ImageIcon, ScanText, Trash2 } from "lucide-react";
import { api, isTauriEnv, withPicker } from "../api";
import { fromImage, recognize } from "../shot/source";

type HistoryStatus = [number, boolean, string[]];

interface Props {
  /** Notify toast in parent launcher. */
  notify: (msg: string) => void;
  /** Play visual copy animation burst in parent launcher. */
  onCopied?: (options?: { label?: string; target?: HTMLElement | null }) => void;
  /** Report current image count back to the clipboard sub-tabs. */
  onCountChange?: (count: number) => void;
  /** Keep clipboard image toggle synced across sessions. */
  onToggleImages?: (enabled: boolean) => void;
}

export function ClipboardImages({ notify, onCopied, onCountChange, onToggleImages }: Props) {
  const native = isTauriEnv();
  const [[until, enabled, ids], setStatus] = useState<HistoryStatus>([0, false, []]);
  const [selectedId, setSelectedId] = useState("");
  const [urls, setUrls] = useState<Record<string, string>>({});
  const urlsRef = useRef<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [ocrText, setOcrText] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);

  const current = ids.includes(selectedId) ? selectedId : ids[0] || "";

  const refresh = useCallback(
    async (images: boolean | null = null, clear = false) => {
      if (!native) return;
      try {
        const next = await invoke<HistoryStatus>("history_options", {
          minutes: null,
          images,
          clear,
        });
        setStatus(next);
        onCountChange?.(next[2].length);
        if (images !== null) onToggleImages?.(next[1]);
      } catch (e) {
        notify("读取剪贴板图片失败 · " + String(e));
      }
    },
    [native, notify, onCountChange, onToggleImages],
  );

  useEffect(() => {
    if (!native) return;
    void refresh();
    const off = listen("clipboard-image-added", () => {
      void refresh();
    });
    return () => {
      void off.then((fn) => fn());
    };
  }, [native, refresh]);

  // Lazily fetch PNG previews for active IDs and revoke removed object URLs cleanly.
  useEffect(() => {
    if (!native) return;
    let alive = true;
    const valid = new Set(ids);
    const prev = urlsRef.current;
    let changed = false;
    const nextMap: Record<string, string> = {};
    for (const [key, url] of Object.entries(prev)) {
      if (valid.has(key)) nextMap[key] = url;
      else {
        URL.revokeObjectURL(url);
        changed = true;
      }
    }
    if (changed) {
      urlsRef.current = nextMap;
      setUrls(nextMap);
    }

    const missing = ids.filter((id) => !nextMap[id]);
    for (const id of missing) {
      void invoke<ArrayBuffer>("history_image", { id, action: "preview" })
        .then((buf) => {
          if (!alive) return;
          const url = URL.createObjectURL(new Blob([buf], { type: "image/png" }));
          urlsRef.current = { ...urlsRef.current, [id]: url };
          setUrls(urlsRef.current);
        })
        .catch(() => {});
    }
    return () => {
      alive = false;
    };
  }, [ids, native]);

  useEffect(() => {
    return () => {
      for (const url of Object.values(urlsRef.current)) URL.revokeObjectURL(url);
      urlsRef.current = {};
    };
  }, []);

  useEffect(() => {
    setOcrText("");
  }, [current]);

  async function copyImage(target?: HTMLElement | null) {
    if (!current || busy) return;
    setBusy(true);
    try {
      await invoke("history_image", { id: current, action: "copy" });
      onCopied?.({ label: "已复制图片", target });
      notify("已复制图片到剪贴板");
    } catch (e) {
      notify("复制图片失败 · " + String(e));
    } finally {
      setBusy(false);
    }
  }

  async function deleteImage(id: string) {
    if (busy) return;
    setBusy(true);
    try {
      await invoke("history_image", { id, action: "delete" });
      notify("已移除这张剪贴板图片");
      await refresh();
    } catch (e) {
      notify(String(e));
    } finally {
      setBusy(false);
    }
  }

  async function saveImage() {
    if (!current || busy) return;
    setBusy(true);
    try {
      const buf = await invoke<ArrayBuffer>("history_image", { id: current, action: "preview" });
      const saved = await withPicker(() =>
        invoke<string | null>("desk_save_image", buf, { headers: { "x-ext": "png" } }),
      );
      if (saved) notify(saved);
    } catch (e) {
      notify("保存图片失败 · " + String(e));
    } finally {
      setBusy(false);
    }
  }

  async function runOcr() {
    if (!current || busy) return;
    setBusy(true);
    setOcrText("");
    try {
      const buf = await invoke<ArrayBuffer>("history_image", { id: current, action: "preview" });
      const canvas = await fromImage(new Blob([buf], { type: "image/png" }));
      const text = await recognize(canvas);
      setOcrText(text);
      notify("已完成离线文字识别");
    } catch (e) {
      notify("识字失败 · " + String(e));
    } finally {
      setBusy(false);
    }
  }

  if (!native) {
    return (
      <div className="clip-images-workspace">
        <div className="empty flex-1">
          <span className="clip-images-empty-icon" aria-hidden="true">
            <ImageIcon size={22} />
          </span>
          <strong>剪贴板图片历史仅在桌面版可用</strong>
          <p>在桌面版复制截图或图片后，可在这里直接预览、再次复制、OCR 识字或保存 PNG。</p>
        </div>
      </div>
    );
  }

  return (
    <div className="clip-images-workspace">
      <div className="clip-images-bar">
        <label className="clip-images-toggle">
          <input
            type="checkbox"
            checked={enabled}
            disabled={busy}
            onChange={(e) => void refresh(e.target.checked)}
          />
          <span>记录剪贴板图片（仅存内存，最多 10 张 / 48 MB，退出即清）</span>
        </label>
        {until > 0 && (
          <span className="clip-images-paused">
            已暂停至 {new Date(until * 1000).toLocaleTimeString()}
          </span>
        )}
        {ids.length > 0 &&
          (confirmClear ? (
            <span className="clip-images-clear-confirm">
              <button
                type="button"
                className="nav-clear-danger"
                disabled={busy}
                onClick={() => {
                  setConfirmClear(false);
                  void refresh(null, true).then(() => notify("已清空剪贴板图片"));
                }}
              >
                确认清空
              </button>
              <button type="button" onClick={() => setConfirmClear(false)}>
                取消
              </button>
            </span>
          ) : (
            <button
              type="button"
              className="clip-images-clear"
              disabled={busy}
              title="清空全部内存图片记录"
              onClick={() => setConfirmClear(true)}
            >
              <Trash2 size={13} /> 清空图片
            </button>
          ))}
      </div>

      {!ids.length ? (
        <div className="empty flex-1">
          <span className="clip-images-empty-icon" aria-hidden="true">
            <ImageIcon size={24} />
          </span>
          <strong>{enabled ? "暂无剪贴板图片" : "剪贴板图片记录已关闭"}</strong>
          <p>
            {enabled
              ? "复制截图、网页图片或聊天图片后，会自动暂存在这里，支持随时再复制或离线识字。"
              : "勾选上方开关后，即可自动记录本机复制的图片（仅存内存，不写磁盘）。"}
          </p>
        </div>
      ) : (
        <main className="clip-images-main">
          <div className="clip-image-grid" role="listbox" aria-label="剪贴板图片列表">
            {ids.map((id, idx) => (
              <button
                key={id}
                type="button"
                role="option"
                aria-selected={id === current}
                className="clip-image-card"
                onClick={() => setSelectedId(id)}
                onDoubleClick={() => void copyImage()}
                title={`图片 #${idx + 1}（单击预览 · 双击复制）`}
              >
                {urls[id] ? (
                  <img src={urls[id]} alt={`剪贴板图片 ${idx + 1}`} draggable={false} />
                ) : (
                  <span className="clip-image-placeholder">加载中…</span>
                )}
                <span className="clip-image-badge">#{idx + 1}</span>
              </button>
            ))}
          </div>

          {current && (
            <aside className="detail clip-image-detail">
              <div className="clip-image-stage">
                {urls[current] ? (
                  <img src={urls[current]} alt="选中图片预览" draggable={false} />
                ) : (
                  <span className="text-slate-500 text-xs">正在加载预览…</span>
                )}
              </div>
              <div className="clip-image-actions">
                <button
                  type="button"
                  className="detail-action detail-action-primary"
                  disabled={busy}
                  onClick={(e) => void copyImage(e.currentTarget)}
                >
                  <Copy size={14} /> 复制图片
                </button>
                <div className="detail-actions-row">
                  <button
                    type="button"
                    className="detail-action"
                    disabled={busy}
                    onClick={() => void runOcr()}
                    title="使用系统离线 OCR 提取图中文字"
                  >
                    <ScanText size={14} /> 识别文字
                  </button>
                  <button
                    type="button"
                    className="detail-action"
                    disabled={busy}
                    onClick={() => void saveImage()}
                    title="另存为 PNG 图片"
                  >
                    <Download size={14} /> 保存 PNG
                  </button>
                </div>
                <button
                  type="button"
                  className="detail-action clip-image-delete"
                  disabled={busy}
                  onClick={() => void deleteImage(current)}
                >
                  <Trash2 size={14} /> 移除这张
                </button>
              </div>
              {ocrText && (
                <div className="clip-image-ocr">
                  <div className="clip-image-ocr-head">
                    <span>识别结果</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        const target = e.currentTarget;
                        void api.copyText(ocrText).then(() => {
                          onCopied?.({ label: "已复制文字", target });
                          notify("已复制识别文字");
                        });
                      }}
                    >
                      <Copy size={12} /> 复制文字
                    </button>
                  </div>
                  <pre>{ocrText}</pre>
                </div>
              )}
            </aside>
          )}
        </main>
      )}
    </div>
  );
}
