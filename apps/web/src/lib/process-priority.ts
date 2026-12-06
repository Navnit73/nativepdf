import fs from "node:fs";

/** Shared VPS: if memory runs out, the kernel should kill this app before other sites (Linux only). */
export function preferOomKillOfThisProcess(score = 300): void {
  try {
    fs.writeFileSync("/proc/self/oom_score_adj", String(score));
  } catch {
    // Not Linux, or /proc unavailable: nothing to do.
  }
}
