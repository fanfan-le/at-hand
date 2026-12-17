import { useEffect, useState } from "react";
import { Languages, Search, Copy } from "lucide-react";
import { open } from "@tauri-apps/plugin-shell";
import { isTauriEnv } from "../api";
import { lookupUrl } from "../lookup";
import type { Intake } from "../useDeskIntake";
import { AddressCopies } from "./AddressCopies";

interface Props {
  /** Current shortcut preference and last selection. */
  intake: Intake;
  /** Only the visible, edited text can be sent to a provider. */
  text: string;
  /** Copy a single address or the full plain text. */
  copy: (text: string) => void;
  /** Shared workbench error and busy feedback. */
  run: (task: () => Promise<unknown>) => void;
  /** Keep actions disabled during OS clipboard operations. */
  busy: boolean;
}

// Resolving a selection is entirely local. Explicitly confirm the destination before opening a site.
export function SelectionActions({ intake, text, copy, run, busy }: Props) {
  const [lookup, confirm] = useState<"search" | "translate">();
  useEffect(() => confirm(undefined), [text, intake.selection]);
  const provider = lookup === "search" ? "必应搜索" : "Google 翻译";
  const disabled = busy || !text.trim();
  return (
    <>
      {isTauriEnv() && (
        <div className="desk-actions">
          <button
            aria-pressed={intake.enabled}
            onClick={() => run(() => intake.bind(!intake.enabled, true))}
          >
            {intake.enabled ? "划词已开启" : "开启划词"}
          </button>
          <p>选中文字后按 Ctrl + Shift + 6</p>
        </div>
      )}
      {intake.warning && <p role="alert">{intake.warning}</p>}
      {intake.selection.error && (
        <p role="alert">{intake.selection.error}{text && " 下方保留了之前的编辑内容。"}</p>
      )}
      <div className="desk-actions">
        <button disabled={disabled} onClick={() => copy(text)}>
          <Copy size={15} />
          复制纯文本
        </button>
        <button disabled={disabled} onClick={() => confirm("translate")}>
          <Languages size={15} />
          翻译
        </button>
        <button disabled={disabled} onClick={() => confirm("search")}>
          <Search size={15} />
          网页搜索
        </button>
      </div>
      {lookup && (
        <div className="desk-actions" role="group" aria-label="确认联网查询">
          <p>将下方文字发送至{provider}，内容可能保留在浏览器历史中。请先移除敏感信息。</p>
          <button
            disabled={disabled}
            onClick={() =>
              run(async () => {
                const url = lookupUrl(lookup, text);
                if (isTauriEnv()) await open(url);
                else window.open(url, "_blank", "noopener,noreferrer");
                confirm(undefined);
              })
            }
          >
            前往{provider}
          </button>
          <button onClick={() => confirm(undefined)}>取消</button>
        </div>
      )}
      <AddressCopies text={text} copy={copy} busy={busy} />
    </>
  );
}
