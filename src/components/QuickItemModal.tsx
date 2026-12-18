import React, { useEffect, useRef, useState } from "react";
import { Globe, X, Pin } from "lucide-react";
import { autoSiteIcons, cachedIcon, previewWebsite, sitePage, websiteAddress, type WebsitePreview } from "../siteIcons";
import type { QuickItem, QuickKind } from "../types";

interface Props {
  initial?: QuickItem | null;
  defaultKind: QuickKind;
  onClose: () => void;
  /** Apply the icon preference only after the bookmark has been saved successfully. */
  onSave: (item: QuickItem, automaticIcons: boolean, preview?: WebsitePreview) => Promise<void>;
}

const KIND_OPTIONS: { value: QuickKind; label: string; placeholder: string }[] = [
  { value: "ip", label: "IP / 端口", placeholder: "例如：10.20.12.13 或 10.20.8.41:8443" },
  { value: "url", label: "常用网址", placeholder: "例如：https://git.company.local/dashboard" },
  { value: "invoice", label: "开票 / 财务信息", placeholder: "输入公司抬头、税号、开户行与账号..." },
  { value: "command", label: "命令 / SQL", placeholder: "例如：docker logs -f --tail 200 gateway" },
  { value: "snippet", label: "常用文本 / 话术", placeholder: "输入回复、地址或一段常用文字" },
];

export const QuickItemModal: React.FC<Props> = ({ initial, defaultKind, onClose, onSave }) => {
  const [title, setTitle] = useState<string | undefined>(initial?.title || undefined);
  const [kind, setKind] = useState<QuickKind>(initial?.kind ?? defaultKind);
  const [value, setValue] = useState(initial?.value ?? "");
  const [note, setNote] = useState(initial?.note ?? "");
  const [tagsText, setTagsText] = useState(initial?.tags.join(", ") ?? "");
  const [automaticIcons, setAutomaticIcons] = useState(autoSiteIcons);
  const [pinned, setPinned] = useState(initial?.pinned ?? false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const currentKindMeta = KIND_OPTIONS.find((k) => k.value === kind) ?? KIND_OPTIONS[0];

  const website = kind === "url";
  const address = website ? websiteAddress(value) : "";
  const page = sitePage(address);
  const host = page ? new URL(page).host : "";
  const [retry, setRetry] = useState<WebsitePreview>();
  const lookup = automaticIcons && !!page && (!initial?.id || initial.kind !== "url"
    || sitePage(initial.value) !== page || !title?.trim() || retry?.page === page);
  const [preview, setPreview] = useState<{ page: string; title?: string; png?: string }>();
  const current = lookup && preview?.page === page ? preview : undefined;
  const icon = current?.png || cachedIcon(page);
  const request = useRef<WebsitePreview>();
  const form = useRef<HTMLFormElement>(null);

  // Pasting then immediately saving must share the same lookup as the debounced preview.
  function getPreview(site: string) {
    if (request.current?.page !== site) request.current = previewWebsite(site);
    return request.current;
  }

  // A late response from a previous address must never replace the current site's name or icon.
  useEffect(() => {
    if (!lookup) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const result = getPreview(page);
      void result.title.then((name) => {
        if (cancelled) return;
        setPreview({ page, title: name });
        if (result === retry) {
          if (name) setTitle(name);
          else setError("未读到网页标题，已保留原名称");
        }
      });
      void Promise.all([result.title, result.icon]).then(([name, png]) => {
        if (!cancelled) setPreview({ page, title: name, png });
      });
    }, retry?.page === page ? 0 : 450);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [page, lookup, retry]);

  // Only replace a prior name when the user requests it and the page supplies a title.
  function retryTitle() {
    const result = previewWebsite(page);
    request.current = result;
    setRetry(result);
    setPreview(undefined);
    setError("");
  }

  // Keep user-entered names authoritative. If offline, the site host is a usable title.
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || !value.trim() || (!website && !title?.trim())) return;
    if (website && !address) {
      form.current?.scrollTo(0, 0);
      return setError("请输入有效的 HTTP 或 HTTPS 网址");
    }
    setSaving(true);
    try {
      const site = lookup ? getPreview(page) : undefined;
      const name = (retry && retry === site && await retry.title) || title?.trim() || (await site?.title) || host;
      if (!form.current) return;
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
      }, automaticIcons, site);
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
            {initial?.id ? "编辑常用内容" : "存到常用"}
          </h2>
          <button
            aria-label="关闭编辑"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-600 hover:text-slate-950 hover:bg-slate-200/65"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form ref={form} data-website={website} onSubmit={handleSubmit} className="p-4 space-y-3 text-xs overflow-y-auto">
          {website && error && <p role="alert" className="text-red-700">{error}</p>}
          <div className="grid gap-3">
            <div className="site-field">
              <label htmlFor="quick-kind" className="block text-slate-600 mb-1">类型</label>
              <select id="quick-kind"
                disabled={saving}
                value={kind}
                onChange={(e) => { setRetry(undefined); setError(""); setKind(e.target.value as QuickKind); }}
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

          {website && (
            <div className="site-field">
              <label htmlFor="quick-address" className="block text-slate-600 mb-1">网址</label>
              <div className="flex items-center gap-2 rounded-lg bg-white/85 border border-slate-300 px-2.5 py-2 focus-within:border-blue-500">
                {icon ? <img src={icon} alt="" className="w-5 h-5 rounded shrink-0" />
                  : <Globe size={19} className="text-slate-500 shrink-0" />}
                <input id="quick-address" required autoFocus inputMode="url" autoComplete="off"
                  disabled={saving} value={value} placeholder={currentKindMeta.placeholder}
                  onChange={(e) => { setRetry(undefined); setError(""); setValue(e.target.value); }}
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
              value={title ?? current?.title ?? ""}
              onChange={(e) => { setRetry(undefined); setTitle(e.target.value); }}
              placeholder={website ? current?.title || host || "输入网址后自动识别" : "例如 会议地址、开票信息、报价回复"}
              className="w-full rounded-lg bg-white/85 border border-slate-300 px-3 py-2 text-slate-950 focus:outline-none focus:border-blue-500"
            />
            {website && page && automaticIcons && title?.trim() && (
              <button type="button" className="site-status" disabled={saving}
                title="使用网页标题，保存后生效" onClick={retryTitle}>{retry && !current ? "识别中…" : "重新识别"}</button>
            )}
            {website && page && !title?.trim() && (
              <span className="site-status" role="status">
                {lookup && current?.title === undefined ? "识别中…" : current?.title ? "已识别" : "使用地址"}
              </span>
            )}
          </div>

          {website && (
            <label className="flex items-center gap-2 text-slate-600">
              <input type="checkbox" checked={automaticIcons} disabled={saving}
                onChange={(e) => { setRetry(undefined); setAutomaticIcons(e.target.checked); }} />
              自动识别新旧网址的标签页标题和图标（访问页面路径，不发送参数或 Cookie）
            </label>
          )}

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
                className="w-full rounded-lg bg-white/85 border border-slate-300 px-3 py-2 font-mono text-slate-950 focus:outline-none focus:border-blue-500 resize-none"
              />
            </div>
          )}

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

          {!website && error && (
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
                disabled={saving || (!website && !title?.trim()) || !value.trim()}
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
