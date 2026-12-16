import React, { useState } from "react";
import { X, Pin } from "lucide-react";
import type { QuickItem, QuickKind } from "../types";

interface Props {
  initial?: QuickItem | null;
  defaultKind: QuickKind;
  onClose: () => void;
  onSave: (item: QuickItem) => Promise<void>;
}

const KIND_OPTIONS: { value: QuickKind; label: string; placeholder: string }[] = [
  { value: "ip", label: "IP / 端口", placeholder: "例如：10.20.12.13 或 10.20.8.41:8443" },
  { value: "url", label: "常用网址", placeholder: "例如：https://git.company.local/dashboard" },
  { value: "invoice", label: "开票 / 财务信息", placeholder: "输入公司抬头、税号、开户行与账号..." },
  { value: "command", label: "命令 / SQL", placeholder: "例如：docker logs -f --tail 200 gateway" },
  { value: "snippet", label: "话术 / 常用文本", placeholder: "输入高频回复话术、地址或说明片段..." },
];

export const QuickItemModal: React.FC<Props> = ({ initial, defaultKind, onClose, onSave }) => {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [kind, setKind] = useState<QuickKind>(initial?.kind ?? defaultKind);
  const [value, setValue] = useState(initial?.value ?? "");
  const [note, setNote] = useState(initial?.note ?? "");
  const [tagsText, setTagsText] = useState(initial?.tags.join(", ") ?? "");
  const [pinned, setPinned] = useState(initial?.pinned ?? false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const currentKindMeta = KIND_OPTIONS.find((k) => k.value === kind) ?? KIND_OPTIONS[0];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !value.trim()) return;
    setSaving(true);
    try {
      const tags = tagsText
        .split(/[,，\s]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      await onSave({
        id: initial?.id ?? "",
        title: title.trim(),
        kind,
        value: value.trim(),
        note: note.trim(),
        tags,
        role: initial?.role ?? "all",
        pinned,
        useCount: initial?.useCount ?? 0,
        updatedAt: initial?.updatedAt ?? 0,
      });
      onClose();
    } catch (err) {
      setError("保存失败 · " + String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="常用速查项"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-800/25 backdrop-blur-sm p-4"
    >
      <div className="quick-modal w-full max-w-lg rounded-2xl bg-slate-50 border border-white/90 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-300/60">
          <h2 className="text-sm font-semibold text-slate-950">
            {initial?.id ? "编辑常用速查项" : "新增常用速查项"}
          </h2>
          <button
            aria-label="关闭编辑"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-600 hover:text-slate-950 hover:bg-slate-200/65"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-3 text-xs overflow-y-auto">
          <div className="grid gap-3">
            <div>
              <label className="block text-slate-600 mb-1">分类类型</label>
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as QuickKind)}
                className="w-full rounded-lg bg-white/85 border border-slate-300 px-2.5 py-2 text-slate-950 focus:outline-none focus:border-blue-500"
              >
                {KIND_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-slate-600 mb-1">名称（支持拼音首字母秒搜）</label>
            <input
              type="text"
              required
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：测试环境跳板机、公司开票信息、禅道入口..."
              className="w-full rounded-lg bg-white/85 border border-slate-300 px-3 py-2 text-slate-950 focus:outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-slate-600 mb-1">
              {kind === "invoice"
                ? "开票资料（每行用「字段：内容」可单独复制）"
                : "内容（回车复制或打开）"}
            </label>
            <textarea
              required
              rows={3}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={currentKindMeta.placeholder}
              className="w-full rounded-lg bg-white/85 border border-slate-300 px-3 py-2 font-mono text-slate-950 focus:outline-none focus:border-blue-500 resize-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-600 mb-1">标签（逗号或空格分隔）</label>
              <input
                type="text"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="内网, 测试, 开票"
                className="w-full rounded-lg bg-white/85 border border-slate-300 px-3 py-2 text-slate-950 focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block text-slate-600 mb-1">备注说明</label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="补充用途说明（可选）"
                className="w-full rounded-lg bg-white/85 border border-slate-300 px-3 py-2 text-slate-950 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          {error && (
            <p role="alert" className="text-rose-700">
              {error}
            </p>
          )}
          <div className="flex items-center justify-between pt-2 border-t border-slate-300/60">
            <button
              type="button"
              onClick={() => setPinned((p) => !p)}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border transition-colors ${
                pinned
                  ? "bg-amber-500/15 border-amber-500/50 text-amber-800"
                  : "bg-white/85 border-slate-300 text-slate-600 hover:text-slate-800"
              }`}
            >
              <Pin className="w-3.5 h-3.5" />
              {pinned ? "已置顶" : "置顶显示"}
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 rounded-lg bg-slate-200/65 text-slate-700 hover:bg-slate-200"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={saving || !title.trim() || !value.trim()}
                className="px-4 py-1.5 rounded-lg primary-glass disabled:opacity-50"
              >
                {saving ? "保存中..." : "保存"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
