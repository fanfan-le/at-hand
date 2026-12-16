import React, { useState } from "react";
import { X, Pin } from "lucide-react";
import type { QuickItem, QuickKind, RoleScope } from "../types";

interface Props {
  initial?: QuickItem | null;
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

const ROLE_OPTIONS: { value: RoleScope; label: string }[] = [
  { value: "all", label: "全员通用" },
  { value: "rd", label: "研发" },
  { value: "marketing", label: "市场" },
  { value: "finance", label: "财务" },
];

export const QuickItemModal: React.FC<Props> = ({ initial, onClose, onSave }) => {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [kind, setKind] = useState<QuickKind>(initial?.kind ?? "ip");
  const [value, setValue] = useState(initial?.value ?? "");
  const [note, setNote] = useState(initial?.note ?? "");
  const [tagsText, setTagsText] = useState(initial?.tags.join(", ") ?? "");
  const [role, setRole] = useState<RoleScope>(initial?.role ?? "all");
  const [pinned, setPinned] = useState(initial?.pinned ?? false);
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
        role,
        pinned,
        useCount: initial?.useCount ?? 0,
        updatedAt: initial?.updatedAt ?? 0,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg rounded-2xl bg-[#161b22] border border-zinc-700/80 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-800">
          <h2 className="text-sm font-semibold text-zinc-100">
            {initial?.id ? "编辑常用速查项" : "新增常用速查项"}
          </h2>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-zinc-400 mb-1">分类类型</label>
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as QuickKind)}
                className="w-full rounded-lg bg-[#0d1117] border border-zinc-700 px-2.5 py-2 text-zinc-100 focus:outline-none focus:border-sky-500"
              >
                {KIND_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-zinc-400 mb-1">适用角色</label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as RoleScope)}
                className="w-full rounded-lg bg-[#0d1117] border border-zinc-700 px-2.5 py-2 text-zinc-100 focus:outline-none focus:border-sky-500"
              >
                {ROLE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-zinc-400 mb-1">名称（支持拼音首字母秒搜）</label>
            <input
              type="text"
              required
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：测试环境跳板机、公司开票信息、禅道入口..."
              className="w-full rounded-lg bg-[#0d1117] border border-zinc-700 px-3 py-2 text-zinc-100 focus:outline-none focus:border-sky-500"
            />
          </div>

          <div>
            <label className="block text-zinc-400 mb-1">内容值（回车即复制或直接打开）</label>
            <textarea
              required
              rows={3}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={currentKindMeta.placeholder}
              className="w-full rounded-lg bg-[#0d1117] border border-zinc-700 px-3 py-2 font-mono text-zinc-100 focus:outline-none focus:border-sky-500 resize-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-zinc-400 mb-1">标签（逗号或空格分隔）</label>
              <input
                type="text"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="内网, 测试, 开票"
                className="w-full rounded-lg bg-[#0d1117] border border-zinc-700 px-3 py-2 text-zinc-100 focus:outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <label className="block text-zinc-400 mb-1">备注说明</label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="补充用途说明（可选）"
                className="w-full rounded-lg bg-[#0d1117] border border-zinc-700 px-3 py-2 text-zinc-100 focus:outline-none focus:border-sky-500"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-zinc-800">
            <button
              type="button"
              onClick={() => setPinned((p) => !p)}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border transition-colors ${
                pinned
                  ? "bg-amber-500/15 border-amber-500/50 text-amber-300"
                  : "bg-[#0d1117] border-zinc-700 text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Pin className="w-3.5 h-3.5" />
              {pinned ? "已置顶" : "置顶显示"}
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 rounded-lg bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-1.5 rounded-lg bg-sky-500 text-slate-950 font-semibold hover:bg-sky-400 disabled:opacity-50"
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
