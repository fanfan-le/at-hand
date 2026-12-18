import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Download, Rocket, RotateCw, Sparkles } from "lucide-react";
import type { UpdateHint } from "../companionUpdate";
import "./companion-update.css";

interface Props {
  /** The main window owns the installer and reports its progress. */
  hint: UpdateHint;
  /** Borrow the same native space as the pocket without moving the pet. */
  expand: (expanded: boolean) => void;
  /** Height above the pet after the window expands near a screen edge. */
  offsetY: number;
  /** Place the speech bubble to the right of a left-hand pet. */
  reverse: boolean;
  /** A restart clears in-memory references, so warn before confirming. */
  hasPocket: boolean;
}

export function CompanionUpdate({ hint, expand, offsetY, reverse, hasPocket }: Props) {
  const [open, setOpen] = useState(false);
  const [request, setRequest] = useState<"idle" | "waiting" | "timeout">("idle");
  const { version, phase, progress } = hint;
  const working = phase === "downloading" || phase === "installing";
  const busy = working || phase === "checking" || request === "waiting";
  const failed = phase === "failed" || request === "timeout";

  // Restore the compact frame also on version changes, launcher activation or dismissal.
  useEffect(() => {
    if (!open) return;
    expand(true);
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("keydown", escape);
      expand(false);
    };
  }, [open, expand]);

  // Do not leave a disabled button behind if the other webview cannot respond.
  useEffect(() => {
    if (request !== "waiting") return;
    const timer = setTimeout(() => setRequest("timeout"), 6000);
    return () => clearTimeout(timer);
  }, [request]);
  useEffect(() => setRequest("idle"), [hint]);

  // Opening the badge is a preview. Only the explicit action permits a restart.
  async function confirm() {
    if (busy) return;
    setRequest("waiting");
    try {
      await invoke("companion_update", { version });
    } catch {
      setRequest("timeout");
    }
  }

  const title = working ? (phase === "installing" ? "准备重启啦" : "正在换新装…")
    : failed ? "没赶上，再试一次？" : "捡到新版本啦！";
  const label = working ? "查看升级进度" : "查看新版本";
  const top = Math.max(8 - offsetY, Math.min(-24, 100 - offsetY));
  return (
    <div className="pet-update" data-reverse={reverse} data-busy={working}>
      <button className="pet-update-badge" aria-expanded={open}
        title={label + " v" + version} aria-label={label + " v" + version}
        onClick={() => setOpen(!open)}>
        {working ? <RotateCw size={15}/> : <Download size={16} strokeWidth={2.5}/>}
        <span>v{version}</span>
      </button>
      {open && (
        <section className="pet-update-note" style={{ top }} role="dialog" aria-label="手边升级">
          <div className="pet-update-version"><Sparkles size={13}/>手边 <b title={version}>v{version}</b></div>
          <strong aria-live="polite">{title}</strong>
          {working ? (
            <div className="pet-update-progress">
              <progress max={100} value={progress || undefined} aria-label="升级进度"/>
              <span>{progress ? progress + "%" : "下载中"}</span>
            </div>
          ) : (
            <p>{request === "timeout" ? "暂时没收到回应，请重试。" : failed ? "升级失败，原版本仍可用。"
              : hasPocket ? "重启后暂存会清空，原件保留。" : "升级后手边会重启，请先保存。"}</p>
          )}
          <div className="pet-update-actions">
            <button onClick={() => setOpen(false)}>{working ? "收起" : "稍后"}</button>
            {!working && <button disabled={busy} onClick={confirm}>
              <Rocket size={14}/>{busy ? "准备中…" : failed ? "重新升级" : "现在升级"}
            </button>}
          </div>
        </section>
      )}
    </div>
  );
}
