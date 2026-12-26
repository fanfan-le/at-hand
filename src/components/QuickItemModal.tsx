import React, { useRef, useState } from "react";
import { Globe, X, Pin } from "lucide-react";
import { sitePage, websiteAddress } from "../siteIcons";
import { isQuickDraft } from "../launcher";
import { tagTone } from "./QuickTags";
import type { QuickItem, QuickKind } from "../types";

interface Props {
  initial?: QuickItem | null;
  defaultKind: QuickKind;
  onClose: () => void;
  onSave: (item: QuickItem) => Promise<void>;
}

const KIND_OPTIONS: { value: QuickKind; label: string; placeholder: string }[] = [
  { value: "url", label: "常用网址", placeholder: "例如：https://git.company.local/dashboard" },
  { value: "ip", label: "IP / 端口", placeholder: "例如：10.20.12.13 或 10.20.8.41:8443" },
  { value: "invoice", label: "开票 / 财务信息", placeholder: "输入公司抬头、税号、开户行与账号..." },
  { value: "command", label: "命令 / SQL", placeholder: "例如：docker logs -f --tail 200 gateway" },
  { value: "snippet", label: "常用文本 / 话术", placeholder: "输入回复、地址或一段常用文字" },
];

export const QuickItemModal: React.FC<Props> = ({ initial = null, defaultKind, onClose, onSave }) => {
  const adding = isQuickDraft(initial);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [kind, setKind] = useState<QuickKind>(initial?.kind ?? defaultKind);
  const [value, setValue] = useState(initial?.value ?? "");
  const [note, setNote] = useState(initial?.note ?? "");
  const [tagsText, setTagsText] = useState(initial?.tags.join(", ") ?? "");
  const [pinned, setPinned] = useState(initial?.pinned ?? false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const tags = tagsText.split(/[,，\s]+/).filter(Boolean);

  // Suggestions are explicit choices. Keep every custom label and never guess the environment.
  function toggleTag(tag: string) {
    setTagsText((tags.includes(tag) ? tags.filter(value => value !== tag) : [...tags, tag]).join(", "));
  }

  const currentKindMeta = KIND_OPTIONS.find((k) => k.value === kind) ?? KIND_OPTIONS[0];

  const website = kind === "url";
  const address = website ? websiteAddress(value) : "";
  const page = sitePage(address);
  const host = page ? new URL(page).host : "";
  const form = useRef<HTMLFormElement>(null);
  const backdropPress = useRef(false);

  // Keep user-entered names authoritative. If left blank on a URL, fall back to its host.
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || !value.trim() || (!website && !title.trim())) return;
    if (website && !address) {
      form.current?.scrollTo(0, 0);
      return setError("请输入有效的 HTTP 或 HTTPS 网址");
    }
    setSaving(true);
    try {
      const name = title.trim() || host;
      const tags = tagsText
        .split(/[,，\s]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      await onSave({
        id: initial?.id ?? "",
        title: name,
        kind,
        value: website ? address : value.trim(),
        note: note.trim(),
        tags,
        role: initial?.role ?? "all",
        pinned,
        useCount: initial?.useCount ?? 0,
        updatedAt: initial?.updatedAt ?? 0,
      });
      // Saving can finish after an outside click. Never close a newer editor session.
      if (form.current) onClose();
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
      // Only existing entries dismiss on backdrop clicks. Dragging a selection out never cancels.
      onPointerDown={event => { backdropPress.current = event.button === 0 && event.target === event.currentTarget; }}
      onPointerCancel={() => { backdropPress.current = false; }}
      onClick={event => {
        if (!adding && backdropPress.current && event.target === event.currentTarget) onClose();
        backdropPress.current = false;
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-800/25 backdrop-blur-sm p-4"
    >
      <div className="quick-modal w-full max-w-lg rounded-2xl bg-slate-50 border border-white/90 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-300/60">
          <h2 className="text-sm font-semibold text-slate-950">
            {adding ? "存到常用" : "编辑常用内容"}
          </h2>
          <button
            aria-label="关闭编辑"
            title="关闭 (Esc)"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-600 hover:text-slate-950 hover:bg-slate-200/65"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form id="quick-item-form" ref={form} data-website={website} onSubmit={handleSubmit} className="p-4 space-y-3 text-xs overflow-y-auto">
          {website && error && <p role="alert" className="text-red-700">{error}</p>}
          <div className="grid gap-3">
            <div className="site-field">
              <label htmlFor="quick-kind" className="block text-slate-600 mb-1">类型</label>
              <select id="quick-kind"
                disabled={saving}
                value={kind}
                onChange={(e) => { setError(""); setKind(e.target.value as QuickKind); }}
                className="w-full rounded-lg bg-white/85 border border-slate-300 px-2.5 py-2 text-slate-950 focus:outline-none focus:border-accent"
              >
                {KIND_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {website && (
            <div className="site-field">
              <label htmlFor="quick-address" className="block text-slate-600 mb-1">网址</label>
              <div className="flex items-center gap-2 rounded-lg bg-white/85 border border-slate-300 px-2.5 py-2 focus-within:border-accent">
                <Globe size={19} className="text-slate-500 shrink-0" />
                <input id="quick-address" required autoFocus inputMode="url" autoComplete="off"
                  disabled={saving} value={value} placeholder={currentKindMeta.placeholder}
                  onChange={(e) => { setError(""); setValue(e.target.value); }}
                  className="min-w-0 flex-1 bg-transparent text-slate-950 focus:outline-none" />
              </div>
            </div>
          )}

          <div className="site-field">
            <label htmlFor="quick-title" className="block text-slate-600 mb-1">名称</label>
            <input
              id="quick-title"
              type="text"
              required={!website}
              disabled={saving}
              autoFocus={!website}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={website ? (host ? `留空则使用 ${host}` : "例如 研发控制台、项目文档") : "例如 会议地址、开票信息、报价回复"}
              className="w-full rounded-lg bg-white/85 border border-slate-300 px-3 py-2 text-slate-950 focus:outline-none focus:border-accent"
            />
          </div>

          {!website && (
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
                className="w-full rounded-lg bg-white/85 border border-slate-300 px-3 py-2 font-mono text-slate-950 focus:outline-none focus:border-accent resize-none"
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="quick-tags" className="block text-slate-600 mb-1">标签（逗号或空格分隔）</label>
              <input
                type="text"
                id="quick-tags"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="例如 开发, 测试, AI"
                className="w-full rounded-lg bg-white/85 border border-slate-300 px-3 py-2 text-slate-950 focus:outline-none focus:border-accent"
              />
              <div className="tag-suggestions" aria-label="常用标签">
                {["开发", "测试", "生产", "AI", "工作", "常用"].map(tag =>
                  <button key={tag} type="button" disabled={saving} className="quick-tag" data-tone={tagTone(tag)}
                    aria-pressed={tags.includes(tag)} onClick={() => toggleTag(tag)}>{tag}</button>)}
              </div>
            </div>
            <div>
              <label className="block text-slate-600 mb-1">备注说明</label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="补充用途说明（可选）"
                className="w-full rounded-lg bg-white/85 border border-slate-300 px-3 py-2 text-slate-950 focus:outline-none focus:border-accent"
              />
            </div>
          </div>

          {!website && error && (
            <p role="alert" className="text-rose-700">
              {error}
            </p>
          )}
        </form>

        {/* Keep actions outside the scrolling fields so the last row stays unobstructed. */}
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-t border-slate-300/60 text-xs">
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
              form="quick-item-form"
              disabled={saving || (!website && !title.trim()) || !value.trim()}
              className="px-4 py-1.5 rounded-lg primary-glass disabled:opacity-50"
            >
              {saving ? "保存中..." : "保存"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
