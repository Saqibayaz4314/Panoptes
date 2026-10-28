/**
 * Feature 8 migration — introduce the OrgMembership collection.
 *
 * BEFORE: a user's org-relative role lived only on the User document
 * (`organizationId` + `role`).
 *
 * AFTER: every user gets an OrgMembership row for their (current)
 * organization. `User.organizationId`/`User.role` keep meaning "the org this
 * user is ACTIVE in"; membership rows become the source of truth for
 * org-relative roles across all orgs a user belongs to.
 *
 * Idempotent: safe to re-run. Existing (userId, organizationId) rows are
 * skipped; only users missing a row are backfilled. Also builds the unique
 * (userId, organizationId) index the model declares.
 *
 * Run with: npm run migrate-add-memberships   (tsx scripts/migrate-add-memberships.ts)
 * Note: tsx does not auto-load .env.local — parsed manually BEFORE any module
 * that reads the environment.
 */

import fs from "node:fs";
import path from "node:path";
import mongoose from "mongoose";

// --- manual .env.local loader (tsx has no dotenv) --------------------------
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
  if (!uri) {
    throw new Error("Missing MONGODB_URI environment variable");
  }

  console.log(
    `[migrate] connecting to ${uri.replace(/\/\/([^:@]+):([^:@]+)@/, "//***:***@")}`
  );
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  const db = mongoose.connection.db;
  if (!db) throw new Error("No database handle after connect");

  const users = db.collection("users");
  const memberships = db.collection("orgmemberships");

  // ── Backfill one membership row per user ─────────────────────────────────
  let inserted = 0;
  let skipped = 0;
  let missingOrg = 0;
  for await (const u of users.find(
    {},
    { projection: { organizationId: 1, role: 1 } }
  )) {
    if (!u.organizationId) {
      console.warn(
        `[migrate] skipping user ${String(u._id)} — no organizationId ` +
          `(run migrate-add-organizations first)`
      );
      missingOrg += 1;
      continue;
    }
    const existing = await memberships.findOne({
      userId: u._id,
      organizationId: u.organizationId,
    });
    if (existing) {
      skipped += 1;
      continue;
    }
    await memberships.insertOne({
      userId: u._id,
      organizationId: u.organizationId,
      role: u.role ?? "member",
      createdAt: new Date(),
    });
    inserted += 1;
  }

  // ── Index reconciliation ─────────────────────────────────────────────────
  const indexIssues: string[] = [];
  const present = await memberships.indexes();
  if (!present.some((i) => i.name === "userId_1_organizationId_1")) {
    try {
      await memberships.createIndex(
        { userId: 1, organizationId: 1 },
        { name: "userId_1_organizationId_1", unique: true }
      );
      console.log('[migrate]   created unique index "userId_1_organizationId_1"');
    } catch (err) {
      if ((err as { code?: number }).code === 11000) {
        indexIssues.push(
          'userId_1_organizationId_1: duplicate (userId, organizationId) rows exist'
        );
      } else {
        throw err;
      }
    }
  } else {
    console.log('[migrate]   index "userId_1_organizationId_1" already present');
  }
  if (!present.some((i) => i.name === "organizationId_1_role_1")) {
    await memberships.createIndex(
      { organizationId: 1, role: 1 },
      { name: "organizationId_1_role_1" }
    );
    console.log('[migrate]   created index "organizationId_1_role_1"');
  } else {
    console.log('[migrate]   index "organizationId_1_role_1" already present');
  }

  // ── Verification ─────────────────────────────────────────────────────────
  const orgLinkedUsers = await users.countDocuments({
    organizationId: { $exists: true },
  });
  const membershipCount = await memberships.countDocuments();
  console.log(
    `[migrate] done — ${inserted} membership row(s) created, ${skipped} already ` +
      `present, ${missingOrg} orgless user(s) skipped. ` +
      `${membershipCount} membership rows for ${orgLinkedUsers} org-linked users.`
  );
  if (indexIssues.length > 0) {
    console.error(`[migrate] ✗ ${indexIssues.join("; ")}`);
    process.exitCode = 1;
  }
  if (membershipCount < orgLinkedUsers) {
    console.warn(
      "[migrate] ⚠ fewer membership rows than org-linked users — re-run the " +
        "migration or inspect users without a row."
    );
  }

  await mongoose.disconnect();
  console.log("[migrate] disconnected");
}

main().catch((err) => {
  console.error("[migrate] failed:", err);
  process.exit(1);
});
