// Post-recording preview dialog supporting MP4/WebM <-> GIF switching, Save As, Copy Path, Pocket & VDI delivery.
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Briefcase, Copy, Download, Film, Send, X } from "lucide-react";
import { api, isTauriEnv, withPicker } from "../api";
import {
  convertVideoBlobToGif,
  formatRecordBytes,
  formatRecordTime,
  type RecordFormat,
  type RecordedAsset,
} from "./encode";
import "./record.css";

interface Props {
  /** Newly recorded asset metadata and managed file paths. */
  asset: RecordedAsset;
  /** Close preview modal. */
  onClose: () => void;
  /** Toast notification helper from App. */
  notify: (msg: string) => void;
  /** Add recorded file to 随手口袋. */
  onAddPocket: (path: string) => Promise<void>;
  /** Add recorded file to VDI 投递 queue and switch to VDI tab. */
  onSendVdi: (path: string) => void;
}

export function RecordPreview({ asset, onClose, notify, onAddPocket, onSendVdi }: Props) {
  const native = isTauriEnv();
  const isWebm = !!asset.mp4Path?.toLowerCase().endsWith(".webm");
  const videoExt = isWebm ? "webm" : "mp4";
  const videoMime = isWebm ? "video/webm" : "video/mp4";

  const [format, setFormat] = useState<RecordFormat>(asset.primaryFormat);
  // Keep managed temp paths intact for repeated `record_save_as` calls; track exported paths separately.
  const [managedMp4Path] = useState<string | null>(asset.mp4Path);
  const [managedGifPath, setManagedGifPath] = useState<string | null>(asset.gifPath);
  const [savedMp4Path, setSavedMp4Path] = useState<string | null>(null);
  const [savedGifPath, setSavedGifPath] = useState<string | null>(null);

  const [mp4Url, setMp4Url] = useState<string>(asset.previewMp4Url || "");
  const [gifUrl, setGifUrl] = useState<string>(asset.previewGifUrl || "");
  const [mp4Blob, setMp4Blob] = useState<Blob | null>(null);
  const [mp4Bytes, setMp4Bytes] = useState<number>(asset.primaryFormat === "mp4" ? asset.bytes : 0);
  const [gifBytes, setGifBytes] = useState<number>(asset.primaryFormat === "gif" ? asset.bytes : 0);
  const [converting, setConverting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const generatedGifUrl = useRef<string | null>(null);

  // Load the primary recorded file bytes into a blob URL for inline playback.
  useEffect(() => {
    let disposed = false;
    const ownedUrls: string[] = [];

    const loadNative = async () => {
      try {
        if (asset.mp4Path) {
          const raw = await invoke<ArrayBuffer>("record_read_file", { path: asset.mp4Path });
          if (disposed) return;
          const blob = new Blob([raw], { type: videoMime });
          const url = URL.createObjectURL(blob);
          ownedUrls.push(url);
          setMp4Blob(blob);
          setMp4Url(url);
          setMp4Bytes(raw.byteLength);
        }
        if (asset.gifPath) {
          const raw = await invoke<ArrayBuffer>("record_read_file", { path: asset.gifPath });
          if (disposed) return;
          const blob = new Blob([raw], { type: "image/gif" });
          const url = URL.createObjectURL(blob);
          ownedUrls.push(url);
          setGifUrl(url);
          setGifBytes(raw.byteLength);
        }
      } catch (e) {
        if (!disposed) setError("读取录屏预览失败 · " + String(e));
      }
    };

    if (native) {
      void loadNative();
    } else if (asset.previewMp4Url) {
      void fetch(asset.previewMp4Url)
        .then((r) => r.blob())
        .then((b) => {
          if (!disposed) setMp4Blob(b);
        })
        .catch(() => {});
    }

    return () => {
      disposed = true;
      for (const u of ownedUrls) URL.revokeObjectURL(u);
      if (generatedGifUrl.current) {
        URL.revokeObjectURL(generatedGifUrl.current);
        generatedGifUrl.current = null;
      }
    };
  }, [asset, native, videoMime]);

  // Convert MP4/WebM -> GIF on demand the first time the user switches to the GIF tab.
  useEffect(() => {
    if (format !== "gif" || gifUrl || !mp4Blob) return;
    let cancelled = false;
    setConverting(true);
    setProgress(0);
    setError("");
    void (async () => {
      try {
        const gifData = await convertVideoBlobToGif(mp4Blob, {
          maxWidth: 760,
          fps: 10,
          onProgress: (r) => {
            if (!cancelled) setProgress(Math.round(r * 100));
          },
        });
        if (cancelled) return;
        const blob = new Blob([new Uint8Array(gifData)], { type: "image/gif" });
        const url = URL.createObjectURL(blob);
        generatedGifUrl.current = url;
        setGifUrl(url);
        setGifBytes(gifData.byteLength);
        if (native) {
          const saved = await invoke<{ path: string; bytes: number }>("record_store_variant", gifData, {
            headers: { "x-ext": "gif" },
          });
          if (!cancelled) {
            setManagedGifPath(saved.path);
            setGifBytes(saved.bytes);
          }
        } else {
          setManagedGifPath("/示例/手边录屏-演示.gif");
        }
      } catch (e) {
        if (!cancelled) setError("转换 GIF 失败 · " + String(e));
      } finally {
        if (!cancelled) setConverting(false);
      }
    })();
    return () => {
      cancelled = true;
      setConverting(false);
    };
  }, [format, gifUrl, mp4Blob, native]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const managedPath = format === "gif" ? managedGifPath : managedMp4Path;
  const activePath = format === "gif" ? (savedGifPath ?? managedGifPath) : (savedMp4Path ?? managedMp4Path);
  const activeUrl = format === "gif" ? gifUrl : mp4Url;
  const activeBytes = format === "gif" ? gifBytes : mp4Bytes;
  const activeExt = format === "gif" ? "gif" : videoExt;
  const ready = format === "gif" ? !converting && !!gifUrl : !!mp4Url;

  const handleSave = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setError("");
    try {
      if (!native) {
        if (activeUrl) {
          const a = document.createElement("a");
          a.href = activeUrl;
          a.download = `手边录屏-演示.${activeExt}`;
          a.click();
          notify(`已触发 ${activeExt.toUpperCase()} 下载`);
        }
        return;
      }
      if (!managedPath) throw new Error("当前格式尚未生成");
      const saved = await withPicker(() => invoke<string | null>("record_save_as", { path: managedPath }));
      if (saved) {
        if (format === "gif") setSavedGifPath(saved);
        else setSavedMp4Path(saved);
        notify("已保存录屏文件");
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleCopyPath = async () => {
    if (!activePath || busy) return;
    try {
      await api.copyText(activePath);
      notify("已复制录屏路径");
    } catch (e) {
      setError(String(e));
    }
  };

  const handlePocket = async () => {
    if (!activePath || busy) return;
    setBusy(true);
    try {
      await onAddPocket(activePath);
      notify(`已将 ${activeExt.toUpperCase()} 放入随手口袋`);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleVdi = () => {
    if (!activePath || busy) return;
    onSendVdi(activePath);
    notify(`已将 ${activeExt.toUpperCase()} 加入 VDI 投递清单`);
    onClose();
  };

  return (
    <div
      className="rec-preview-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="录屏预览"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="rec-preview-modal">
        <div className="rec-preview-head">
          <div className="rec-preview-title">
            <Film size={16} />
            <strong>录屏预览</strong>
            <span className="rec-preview-meta">
              {asset.width}×{asset.height} · {formatRecordTime(asset.durationMs)}
              {activeBytes > 0 ? ` · ${formatRecordBytes(activeBytes)}` : ""}
            </span>
          </div>

          <div className="rec-format-tabs" role="group" aria-label="切换导出格式">
            <button
              type="button"
              aria-pressed={format === "mp4"}
              disabled={!managedMp4Path && !mp4Url}
              onClick={() => setFormat("mp4")}
            >
              {isWebm ? "WebM 视频" : "MP4 视频"}
            </button>
            <button
              type="button"
              aria-pressed={format === "gif"}
              disabled={!mp4Blob && !gifUrl}
              onClick={() => setFormat("gif")}
            >
              GIF 动图
            </button>
          </div>

          <button type="button" className="rec-preview-close" title="关闭预览 (Esc)" aria-label="关闭预览" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="rec-preview-stage">
          {format === "mp4" && mp4Url ? (
            <video
              key={mp4Url}
              className="rec-preview-media"
              src={mp4Url}
              controls
              autoPlay
              loop
              muted
              playsInline
            />
          ) : format === "gif" && gifUrl ? (
            <img className="rec-preview-media" src={gifUrl} alt="录屏 GIF 动图预览" />
          ) : (
            <div className="rec-preview-loading" role="status">
              <span>{converting ? `正在生成 GIF 动图 ${progress}%…` : "正在加载录屏预览…"}</span>
              {converting && (
                <div className="rec-preview-progress">
                  <span style={{ width: `${Math.max(6, progress)}%` }} />
                </div>
              )}
            </div>
          )}
        </div>

        {error && (
          <div className="rec-preview-error" role="alert">
            {error}
          </div>
        )}

        <div className="rec-preview-actions">
          <button type="button" disabled={!ready || !activePath || busy} onClick={() => void handleCopyPath()}>
            <Copy size={14} />复制路径
          </button>
          <button type="button" disabled={!ready || !activePath || busy} onClick={() => void handlePocket()}>
            <Briefcase size={14} />放入随手口袋
          </button>
          <button type="button" disabled={!ready || !activePath || busy} onClick={handleVdi}>
            <Send size={14} />VDI 投递
          </button>
          <button type="button" className="primary" disabled={!ready || busy} onClick={() => void handleSave()}>
            <Download size={14} />保存 {activeExt.toUpperCase()}
          </button>
        </div>
      </div>
    </div>
  );
}
