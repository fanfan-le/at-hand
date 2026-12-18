import "./quick-tags.css";

const tones = ["blue", "purple", "teal", "rose", "amber"] as const;

// Explicit environment labels always keep the same meaning. Custom labels use a stable palette.
export function tagTone(tag: string) {
  const key = tag.trim().toLowerCase();
  if (["生产", "正式", "prod", "production"].includes(key)) return "rose";
  if (["测试", "test", "staging", "uat"].includes(key)) return "amber";
  if (["开发", "研发", "dev", "development"].includes(key)) return "blue";
  let hash = 0;
  for (const char of key) hash = (Math.imul(hash, 31) + char.codePointAt(0)!) >>> 0;
  return tones[hash % tones.length];
}

interface Props {
  /** Persisted labels only. Never infer an environment from a URL or title. */
  tags: string[];
  /** Omit to render informational labels in the detail view. */
  onSelect?: (tag: string) => void;
  /** Compact rows show the remaining count with all labels in its tooltip. */
  limit?: number;
}

// A tag click searches for that label without opening or copying the parent record.
export function QuickTags({ tags, onSelect, limit = tags.length }: Props) {
  const labels = [...new Set(tags.map(tag => tag.trim()).filter(Boolean))];
  return <span className="quick-tags">
    {labels.slice(0, limit).map(tag => onSelect
      ? <button key={tag} type="button" className="quick-tag" data-tone={tagTone(tag)}
          title={"搜索标签 " + tag} aria-label={"搜索标签 " + tag}
          onClick={event => { event.stopPropagation(); onSelect(tag); }}
          onDoubleClick={event => event.stopPropagation()}><span>{tag}</span></button>
      : <span key={tag} className="quick-tag" data-tone={tagTone(tag)} title={tag}><span>{tag}</span></span>)}
    {labels.length > limit && <span className="quick-tag-more" title={labels.join("、")}>+{labels.length - limit}</span>}
  </span>;
}
