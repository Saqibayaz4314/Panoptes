/**
 * Next.js instrumentation hook — runs once at server startup (not per
 * request). This is where CloudUnify boots its background scheduler.
 *
 * Requires `experimental.instrumentationHook: true` in next.config.mjs
 * (Next 14 spelling). The dynamic import keeps node-cron + mongoose out of
 * the edge/middleware runtime.
 */

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { registerCronJobs } = await import("@/lib/sync/scheduler");
    registerCronJobs();
  }
}
