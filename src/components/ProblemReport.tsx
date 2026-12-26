import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Copy, ImagePlus, Trash2 } from "lucide-react";
import { api } from "../api";
import { emptyReport, moveFigure, reportText, type Report } from "../report";
import { reportImage } from "../shot/reportImage";
import { output } from "../shot/source";
import type { Intake } from "../useDeskIntake";

interface Props {
  /** The draft stays in the main window while the editor has focus. */
  intake: Intake;
  /** Start a new capture with the panel hidden. */
  screenshot: () => void;
  /** Surface export failures without clearing the draft. */
  run: (task: () => Promise<unknown>) => void;
  /** Prevent editing while rendering an exported snapshot. */
  busy: boolean;
}

// Avoid retaining object URLs when an image is removed or the workbench closes.
function Thumbnail({
  blob,
  label,
}: {
  /** Redacted PNG, never the source desktop frame. */
  blob: Blob;
  /** Current figure number. */
  label: string;
}) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    const url = URL.createObjectURL(blob);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [blob]);
  return <img src={src || undefined} alt={label} />;
}

// Share one rendering order for the editable draft, numbered text and single clipboard image.
export function ProblemReport({ intake, screenshot, run, busy }: Props) {
  const { draft, setDraft, reportError, setReportError } = intake;
  const { figures } = draft;
  const [clear, confirm] = useState(false);
  const hasContent = !!(
    figures.length ||
    draft.title.trim() ||
    draft.steps.trim() ||
    draft.environment.trim() ||
    draft.expected.trim() ||
    draft.actual.trim()
  );
  const update = (patch: Partial<Report>) => {
    confirm(false);
    setReportError("");
    setDraft((old) => ({ ...old, ...patch }));
  };
  const exportPng = (action: "copy" | "save") =>
    run(async () => {
      const image = await reportImage(draft);
      if (await output(image, action))
        return action === "copy" ? "已复制图文报告，可直接粘贴到工单" : "已保存报告";
    });

  return (
    <fieldset className="report-form" disabled={busy}>
      <div className="desk-actions">
        <button disabled={figures.length >= 8} onClick={screenshot}>
          <ImagePlus size={15} />
          {figures.length ? "继续截图" : "截图"} · {figures.length}/8
        </button>
        <button className="report-copy" disabled={!hasContent} onClick={() => exportPng("copy")}>
          <Copy size={15} />
          复制图文
        </button>
        <button
          disabled={!hasContent}
          onClick={() =>
            run(async () => {
              await api.copyText(reportText(draft));
              return "已复制文字和图注";
            })
          }
        >
          只复制文字
        </button>
        <button disabled={!hasContent} onClick={() => exportPng("save")}>
          保存 PNG
        </button>
      </div>
      <p>截图标注后点「加入报告」。草稿仅本次运行保留，分享前请检查敏感信息。</p>
      {reportError && <p role="alert">{reportError}</p>}
      <input
        aria-label="报告标题"
        placeholder="问题标题"
        maxLength={100}
        value={draft.title}
        onChange={(e) => update({ title: e.target.value })}
      />
      <input
        aria-label="复现环境"
        placeholder="环境 · 系统、版本或设备（可选）"
        maxLength={140}
        value={draft.environment}
        onChange={(e) => update({ environment: e.target.value })}
      />
      {figures.map((figure, i) => (
        <section key={figure.id} className="report-figure" aria-label={"截图 " + (i + 1)}>
          <Thumbnail blob={figure.blob} label={"图 " + (i + 1)} />
          <div>
            <div className="desk-actions">
              <strong>图 {i + 1}</strong>
              <button
                aria-label="上移"
                title="上移"
                disabled={!i}
                onClick={() => update({ figures: moveFigure(figures, i, -1) })}
              >
                <ArrowUp size={14} />
              </button>
              <button
                aria-label="下移"
                title="下移"
                disabled={i === figures.length - 1}
                onClick={() => update({ figures: moveFigure(figures, i, 1) })}
              >
                <ArrowDown size={14} />
              </button>
              <button
                aria-label="移除截图"
                title="移除这张截图"
                onClick={() => update({ figures: figures.filter((f) => f !== figure) })}
              >
                <Trash2 size={14} />
              </button>
            </div>
            <input
              aria-label={"图 " + (i + 1) + " 说明"}
              placeholder="添加图注…"
              maxLength={180}
              value={figure.note}
              onChange={(e) =>
                update({
                  figures: figures.map((f) => (f === figure ? { ...f, note: e.target.value } : f)),
                })
              }
            />
          </div>
        </section>
      ))}
      <textarea
        aria-label="复现步骤"
        placeholder="复现步骤 · 每行一步，自动编号"
        maxLength={1600}
        value={draft.steps}
        onChange={(e) => update({ steps: e.target.value })}
      />
      <div className="report-results">
        <textarea
          aria-label="实际结果"
          placeholder="实际结果"
          maxLength={800}
          value={draft.actual}
          onChange={(e) => update({ actual: e.target.value })}
        />
        <textarea
          aria-label="预期结果"
          placeholder="预期结果"
          maxLength={800}
          value={draft.expected}
          onChange={(e) => update({ expected: e.target.value })}
        />
      </div>
      <div className="desk-actions">
        {clear ? (
          <>
            <p>清空所有文字和截图？</p>
            <button onClick={() => update(emptyReport)}>确认清空</button>
            <button onClick={() => confirm(false)}>取消</button>
          </>
        ) : (
          <button disabled={!hasContent} onClick={() => confirm(true)}>
            清空草稿
          </button>
        )}
      </div>
    </fieldset>
  );
}
