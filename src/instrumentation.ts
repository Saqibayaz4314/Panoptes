/**
 * Next.js instrumentation hook — runs once at server startup (not per
 * request). This is where Panoptes boots its background scheduler.
 *
 * Requires `experimental.instrumentationHook: true` in next.config.mjs
 * (Next 14 spelling). The dynamic import keeps node-cron + mongoose out of
 * the edge/middleware runtime.
 *
 * Vercel serverless: in-process node-cron timers do not survive lambda
 * freezes and their module load just adds cold-start latency, so the
 * scheduler is skipped unless ENABLE_IN_PROCESS_CRON=true opts back in
 * (e.g. an always-warm worker). Local/Docker keep the scheduler intact.
 */

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    // Vercel serverless: in-process node-cron timers do not survive lambda
    // freezes and their module load just adds cold-start latency, so the
    // scheduler is skipped unless ENABLE_IN_PROCESS_CRON=true opts back in
    // (e.g. an always-warm worker). Local/Docker keep the scheduler intact.
    const vercelServerless =
      process.env.VERCEL === "1" &&
      process.env.ENABLE_IN_PROCESS_CRON !== "true";
    if (!vercelServerless) {
      const { registerCronJobs } = await import("@/lib/sync/scheduler");
      registerCronJobs();
    }
  }
}
