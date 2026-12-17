export interface Figure {
  id: string;
  blob: Blob;
  note: string;
}

export interface Report {
  title: string;
  environment: string;
  steps: string;
  actual: string;
  expected: string;
  figures: Figure[];
}

export const emptyReport: Report = {
  title: "",
  environment: "",
  steps: "",
  actual: "",
  expected: "",
  figures: [],
};

// Keep the caption attached to its screenshot. Numbering follows the current visual order.
export function moveFigure(figures: Figure[], index: number, delta: -1 | 1) {
  const to = index + delta;
  if (!figures[index] || !figures[to]) return figures;
  const next = figures.slice();
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

export function figureLabel(figure: Figure, index: number) {
  return "图 " + (index + 1) + (figure.note.trim() ? " · " + figure.note.trim() : "");
}

// Omit unfilled sections. Never infer a user's machine, account or environment.
export function reportText(draft: Report, captions = true) {
  const steps = draft.steps
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  return [
    draft.title.trim() || "问题报告",
    draft.environment.trim() && "环境 · " + draft.environment.trim(),
    steps.length && "复现步骤\n" + steps.map((s, i) => i + 1 + ". " + s).join("\n"),
    draft.actual.trim() && "实际结果\n" + draft.actual.trim(),
    draft.expected.trim() && "预期结果\n" + draft.expected.trim(),
    captions && draft.figures.map(figureLabel).join("\n"),
  ]
    .filter(Boolean)
    .join("\n\n");
}
