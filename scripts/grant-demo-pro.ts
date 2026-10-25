/**
 * Billing maintenance — give the seeded demo org permanent Pro access.
 *
 * The demo org (slug "demo-company", owner admin@demo.local) is seeded with
 * `Organization.plan = "growth"` but NO subscription record, and
 * getOrgEntitlement() derives the enforced tier from the Subscription
 * collection only — so the demo account behaves as Free.
 *
 * This script upserts the demo org's subscription to `growth / active`
 * (permanent, no trial window), so every Pro feature is available for
 * manual testing and demos. Idempotent: safe to re-run.
 *
 * Run with:  npm run grant-demo-pro
 * Preview:   npm run grant-demo-pro -- --dry-run
 *
 * tsx does not auto-load .env.local — parsed manually below.
 */

import fs from "node:fs";
import path from "node:path";
import mongoose from "mongoose";

function loadEnvLocal(): void {
  const file = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(file)) {
    console.warn("[demo-pro] .env.local not found — relying on existing process env");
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

  console.log(`[demo-pro] connecting to ${uri.replace(/\/\/([^:@]+):([^:@]+)@/, "//***:***@")}`);
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  const db = mongoose.connection.db;
  if (!db) throw new Error("No database handle after connect");

  const organizations = db.collection("organizations");
  const subscriptions = db.collection("subscriptions");

  const org = await organizations.findOne({ slug: "demo-company" });
  if (!org) {
    throw new Error('[demo-pro] organization with slug "demo-company" not found — run npm run seed first');
  }

  const before = await subscriptions.findOne({ organizationId: org._id });
  console.log(
    `[demo-pro] org "${org.name}" (${org._id}) — stored plan: ${org.plan}, subscription before: ${
      before ? `${before.plan}/${before.status}` : "none (behaves as Free)"
    }`
  );

  if (dryRun) {
    console.log(`[demo-pro] dry run — would set subscription to growth/active (nothing written)`);
    await mongoose.disconnect();
    return;
  }

  await subscriptions.updateOne(
    { organizationId: org._id },
    {
      $set: {
        plan: "growth",
        status: "active",
        trialStartedAt: null,
        trialEndsAt: null,
        trialReminderSentAt: null,
        trialEndedNotifiedAt: null,
        currentPeriodEnd: null,
        cancelAtPeriodEnd: false,
        cancelAt: null,
        paymentFailedAt: null,
        note: "Demo account — permanent Pro access (scripts/grant-demo-pro.ts)",
        updatedAt: new Date(),
      },
      $setOnInsert: { createdAt: new Date() },
    },
    { upsert: true }
  );

  if (org.plan !== "growth") {
    await organizations.updateOne({ _id: org._id }, { $set: { plan: "growth" } });
  }

  const after = await subscriptions.findOne({ organizationId: org._id }, { projection: { plan: 1, status: 1, trialEndsAt: 1 } });
  console.log(`[demo-pro] done — subscription now: ${after?.plan}/${after?.status} (trialEndsAt: ${after?.trialEndsAt ?? "none"})`);
  console.log("[demo-pro] admin@demo.local can now use every Pro feature.");
  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error("[demo-pro] failed:", err);
  await mongoose.disconnect().catch(() => undefined);
  process.exit(1);
});
