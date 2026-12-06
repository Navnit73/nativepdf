// Runs once per server start. Schedules the retention purge so "guest files are deleted after
// 24 hours" holds without anyone pressing the cleanup button.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  (await import("@/lib/process-priority")).preferOomKillOfThisProcess();
  const { purgeExpiredDocuments } = await import("@/lib/document-service");

  const run = () =>
    purgeExpiredDocuments().catch((err) => console.error("[retention] purge failed", err));

  // shortcut: in-process timer, one per server instance; move to a real cron if you run many replicas.
  setInterval(run, 60 * 60 * 1000).unref();
  setTimeout(run, 60 * 1000).unref();
}
