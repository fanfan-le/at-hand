// Pure positioning and text helpers for the floating hover tooltip.

export interface RectLike {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface TooltipPosition {
  left: number;
  top: number;
  placement: "bottom" | "top";
}

/** Position a tooltip below the anchor, flipping above near the bottom edge and clamping horizontally. */
export function placeTooltip(
  anchor: RectLike,
  tip: { width: number; height: number },
  viewport: { width: number; height: number },
  gap = 7,
  margin = 8,
): TooltipPosition {
  const centerX = anchor.left + anchor.width / 2;
  const maxLeft = Math.max(margin, viewport.width - tip.width - margin);
  const left = Math.max(margin, Math.min(Math.round(centerX - tip.width / 2), maxLeft));

  const belowTop = anchor.bottom + gap;
  const aboveTop = anchor.top - tip.height - gap;
  const fitsBelow = belowTop + tip.height + margin <= viewport.height;
  const fitsAbove = aboveTop >= margin;

  if (fitsBelow || (!fitsAbove && viewport.height - anchor.bottom >= anchor.top)) {
    const maxTop = Math.max(margin, viewport.height - tip.height - margin);
    return {
      left,
      top: Math.max(margin, Math.min(Math.round(belowTop), maxTop)),
      placement: "bottom",
    };
  }
  return {
    left,
    top: Math.max(margin, Math.round(aboveTop)),
    placement: "top",
  };
}

/** Pick concise tooltip copy from explicit data-tip, title, or fallback aria-label on icon buttons. */
export function extractTooltipText(info: {
  dataTip?: string | null;
  title?: string | null;
  ariaLabel?: string | null;
  isCompactIconControl?: boolean;
}): string {
  const explicit = (info.dataTip || info.title || "").trim();
  if (explicit) return explicit;
  if (info.isCompactIconControl) {
    return (info.ariaLabel || "").trim();
  }
  return "";
}
