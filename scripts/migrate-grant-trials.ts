/**
 * Billing migration — give every EXISTING organization its one Pro trial.
 *
 * New organizations get a 14-day trial automatically at registration. Orgs
 * created before billing existed have no subscription record (they behave as
 * Free), so they never got one. This script creates a `trialing` Pro record
 * for each such org, starting now.
 *
 *   - Orgs that already have ANY subscription record are left untouched
 *     (never extends, restarts or downgrades anything).
 *   - Idempotent: safe to re-run.
 *   - Nothing is deleted.
 *
 * Run with:  npm run migrate-grant-trials
 * Preview:   npm run migrate-grant-trials -- --dry-run
 * Optional:  TRIAL_DAYS=14 (default 14)
 *
 * tsx does not auto-load .env.local — parsed manually below.
 */

import fs from "node:fs";
import path from "node:path";
import mongoose from "mongoose";

function loadEnvLocal(): void {
  const file = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(file)) {
    console.warn("[migrate] .env.local not found — relying on existing process env");
    return;
  }
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) {
      process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  }
}

loadEnvLocal();

async function main(): Promise<void> {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("Missing MONGODB_URI environment variable");

  const dryRun = process.argv.includes("--dry-run");
  const days = Math.max(1, Number.parseInt(process.env.TRIAL_DAYS ?? "14", 10) || 14);

  console.log(`[migrate] connecting to ${uri.replace(/\/\/([^:@]+):([^:@]+)@/, "//***:***@")}`);
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  const db = mongoose.connection.db;
  if (!db) throw new Error("No database handle after connect");

  const organizations = db.collection("organizations");
  const subscriptions = db.collection("subscriptions");

  const now = new Date();
  const trialEndsAt = new Date(now.getTime() + days * 86_400_000);

  let total = 0;
  let granted = 0;
  let skipped = 0;

  for await (const org of organizations.find({}, { projection: { _id: 1, name: 1 } })) {
    total++;
    const exists = await subscriptions.findOne({ organizationId: org._id }, { projection: { _id: 1 } });
    if (exists) {
      skipped++;
      continue;
    }
    if (dryRun) {
      console.log(`[dry-run] would grant ${days}-day trial to "${org.name}" (${org._id})`);
      granted++;
      continue;
    }
    // $setOnInsert + upsert: a concurrent registration/run can't double-create.
    const res = await subscriptions.updateOne(
      { organizationId: org._id },
      {
        $setOnInsert: {
          organizationId: org._id,
          plan: "growth",
          status: "trialing",
          trialStartedAt: now,
          trialEndsAt,
          trialReminderSentAt: null,
          currentPeriodEnd: null,
          createdAt: now,
          updatedAt: now,
        },
      },
      { upsert: true }
    );
    if (res.upsertedCount > 0) {
      granted++;
      console.log(`[migrate] granted ${days}-day trial to "${org.name}" (${org._id})`);
    } else {
      skipped++;
    }
  }

  console.log(
    `[migrate] done${dryRun ? " (dry run — nothing written)" : ""}: ${total} organizations, ${granted} ${dryRun ? "would be granted" : "granted"}, ${skipped} already had a subscription`
  );
  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error("[migrate] failed:", err);
  await mongoose.disconnect().catch(() => undefined);
  process.exit(1);
});
