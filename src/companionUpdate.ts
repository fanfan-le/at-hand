import type { UpdateState } from "./types";

export type UpdateHint = {
  version: string;
  phase: "ready" | "checking" | "downloading" | "installing" | "failed";
  progress: number;
};

// An unavailable content length leaves progress at zero until the updater finishes.
export function companionHint(state: UpdateState, banner: string): UpdateHint {
  const progress = state.progress ?? 0;
  const phase = state.downloading ? (progress === 100 ? "installing" : "downloading")
    : state.checking ? "checking"
    : state.error && state.progress !== undefined ? "failed" : "ready";
  return { version: banner, phase, progress };
}

// A null request is only a status refresh, including when the companion wakes.
export function canInstallHint(hint: UpdateHint, requested: string | null, pending?: string) {
  return !!requested && requested === hint.version && requested === pending
    && (hint.phase === "ready" || hint.phase === "failed");
}
