import { useEffect, useRef } from "react";
import { Braces, Clock, Link2, ShieldAlert, Sparkles, X } from "lucide-react";
import type { ClipboardSense } from "../clipboardSense";
import "./companion-update.css";

interface Props {
  sense: ClipboardSense;
  expand: (expanded: boolean) => void;
  offsetY: number;
  reverse: boolean;
  onApply: (sense: ClipboardSense) => void;
  onDismiss: () => void;
}

const SENSE_ICONS = {
  timestamp: Clock,
  json: Braces,
  url: Link2,
  sensitive: ShieldAlert,
} as const;

export function CompanionSense({ sense, expand, offsetY, reverse, onApply, onDismiss }: Props) {
  const hovered = useRef(false);
  const timer = useRef<number>();

  useEffect(() => {
    expand(true);
    const arm = () => {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        if (!hovered.current) onDismiss();
      }, 6500);
    };
    arm();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onDismiss();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(timer.current);
      window.removeEventListener("keydown", onKey);
      expand(false);
    };
  }, [sense, expand, onDismiss]);

  const Icon = SENSE_ICONS[sense.kind];
  const top = Math.max(8 - offsetY, Math.min(-18, 108 - offsetY));

  return (
    <div className="pet-update pet-sense" data-reverse={reverse}>
      <section
        className="pet-update-note pet-sense-note"
        style={{ top }}
        role="status"
        aria-label={sense.badge}
        onPointerEnter={() => {
          hovered.current = true;
          window.clearTimeout(timer.current);
        }}
        onPointerLeave={() => {
          hovered.current = false;
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(onDismiss, 2600);
        }}
      >
        <div className="pet-sense-head">
          <span className="pet-update-version">
            <Icon size={13} />
            <b>{sense.badge}</b>
          </span>
          <button
            type="button"
            className="pet-sense-close"
            aria-label="关闭提示"
            onClick={onDismiss}
          >
            <X size={13} />
          </button>
        </div>
        <strong className="pet-sense-title" title={sense.title}>
          {sense.title}
        </strong>
        <p className="pet-sense-preview" title={sense.preview}>
          {sense.preview}
        </p>
        <div className="pet-update-actions">
          <button type="button" onClick={onDismiss}>
            忽略
          </button>
          <button type="button" onClick={() => onApply(sense)}>
            <Sparkles size={13} />
            {sense.actionLabel}
          </button>
        </div>
      </section>
    </div>
  );
}
