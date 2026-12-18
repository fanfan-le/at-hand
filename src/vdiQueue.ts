export type Outcome = { dest: string } | { error: string };

// Retry and bulk removal share the same boundary. A successful delivery stays in the list.
export function pendingPaths(files: string[], results: ReadonlyMap<string, Outcome>) {
  return files.filter(path => {
    const result = results.get(path);
    return !result || "error" in result;
  });
}

// Only remove the paths the user saw. An incoming batch can already be queued by the time React commits.
export function withoutPaths(current: string[], removed: string[]) {
  const paths = new Set(removed);
  return current.filter(path => !paths.has(path));
}
