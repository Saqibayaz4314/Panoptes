/**
 * Phase 3 multi-tenancy migration — introduce the Organization tenant boundary.
 *
 * BEFORE (Phase 1/2): every tenant document was owned by an individual
 * `userId`; roles were the global pair ["admin","viewer"] and the first
 * registrant was effectively the only admin for the whole system.
 *
 * AFTER (Phase 3): every user and every tenant document belongs to an
 * Organization. This migration collapses the existing single-deployment data
 * into ONE default organization so nothing is lost:
 *
 *   1. Create a default Organization (idempotent — reused on re-run).
 *   2. Put every user without an organizationId into it. Promote the
 *      pre-existing global admin (earliest by _id) to `owner`; everyone else
 *      keeps their role (admin→admin, viewer→viewer).
 *   3. Backfill organizationId on every root document
 *      (cloudaccounts, k8sclusters, alerts, vmschedules) from its owning
 *      user, and on iacstates from its cloud account.
 *   4. Swap the stale userId-based indexes for the organizationId-based ones
 *      that the Phase 3 models declare.
 *
 * DATA IS NEVER DELETED — only augmented with organizationId, plus the index
 * definition swap in step 4.
 *
 * Idempotent: safe to re-run. Re-runs find the existing default org, backfill
 * only documents still missing organizationId, and skip indexes already in
 * their target shape.
 *
 * Run with: npm run migrate-add-organizations   (tsx scripts/migrate-add-organizations.ts)
 * Optional: DEFAULT_ORG_NAME="Acme Inc" to name the backfilled organization.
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

// Raw driver only (no schema models) so we control ordering: backfill the
// data BEFORE any index build, avoiding a unique-index race on empty orgIds.
type ObjectId = mongoose.Types.ObjectId;

const DEFAULT_SLUG = "default-org";

interface IndexInfo {
  name: string;
  key: Record<string, number | string>;
  unique?: boolean;
}

/** Drop an index by name only when it exists (dropIndex throws otherwise). */
async function dropIfExists(
  collection: mongoose.mongo.Collection,
  present: IndexInfo[],
  name: string
): Promise<void> {
  if (present.some((i) => i.name === name)) {
    console.log(`[migrate]   dropping stale index "${name}"`);
    await collection.dropIndex(name);
  }
}

/**
 * Create an index only when a same-named one isn't already present. Unique
 * builds can fail on pre-existing duplicate data (E11000) — surface a clear
 * remediation instead of aborting the whole migration.
 */
async function ensureIndex(
  collection: mongoose.mongo.Collection,
  present: IndexInfo[],
  key: Record<string, 1 | -1>,
  options: { name: string; unique?: boolean }
): Promise<boolean> {
  if (present.some((i) => i.name === options.name)) {
    console.log(`[migrate]   index "${options.name}" already present — skipping`);
    return true;
  }
  try {
    console.log(
      `[migrate]   creating index "${options.name}"${options.unique ? " (unique)" : ""}`
    );
    await collection.createIndex(key, options);
    return true;
  } catch (err) {
    if ((err as { code?: number }).code === 11000 && options.unique) {
      console.error(
        `[migrate]   ⚠ could not build unique index "${options.name}": duplicate ` +
          `values exist after collapsing tenants into one organization. Resolve ` +
          `the duplicates (e.g. rename clusters that now share a name) and re-run.`
      );
      return false;
    }
    throw err;
  }
}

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
  const organizations = db.collection("organizations");
  const cloudaccounts = db.collection("cloudaccounts");
  const k8sclusters = db.collection("k8sclusters");
  const alerts = db.collection("alerts");
  const vmschedules = db.collection("vmschedules");
  const iacstates = db.collection("iacstates");

  let indexIssues = 0;

  // ── Step 1+2: default org + user backfill ────────────────────────────────
  const userCount = await users.countDocuments();
  if (userCount === 0) {
    console.log(
      "[migrate] no users found — a fresh install creates its org on first " +
        "registration / seed. Nothing to migrate."
    );
    await mongoose.disconnect();
    return;
  }

  // Find-or-create the default organization (idempotent by slug).
  let org = await organizations.findOne({ slug: DEFAULT_SLUG });
  if (!org) {
    // Owner = the earliest pre-existing admin, else the earliest user overall.
    const owner =
      (await users.find({ role: "admin" }).sort({ _id: 1 }).limit(1).next()) ??
      (await users.find({}).sort({ _id: 1 }).limit(1).next());
    if (!owner) throw new Error("unreachable: userCount > 0 but no user found");

    const name = process.env.DEFAULT_ORG_NAME?.trim() || "Default Organization";
    const doc = {
      name,
      // Fixed, well-known slug so re-runs find this same org (idempotency).
      // Real orgs created via the register route get a random suffix; this
      // backfill org intentionally uses the stable "default-org" handle.
      slug: DEFAULT_SLUG,
      plan: "free",
      ownerId: owner._id as ObjectId,
      createdAt: new Date(),
    };
    const res = await organizations.insertOne(doc);
    org = { _id: res.insertedId, ...doc };
    console.log(
      `[migrate] created default organization "${name}" (slug: ${DEFAULT_SLUG}), ` +
        `owner = user ${String(owner._id)}`
    );
  } else {
    console.log(
      `[migrate] reusing existing default organization ${String(org._id)} (slug: ${DEFAULT_SLUG})`
    );
    // Guard against a slug collision from a real org that happens to be
    // "default-org": only proceed if we recognise it as ours by having an owner.
    if (!org.ownerId) {
      throw new Error(
        `Organization with slug "${DEFAULT_SLUG}" exists but has no ownerId — ` +
          `aborting rather than backfill into an unexpected organization.`
      );
    }
  }
  const orgId = org._id as ObjectId;

  // Ensure the org's owner actually holds the "owner" role.
  const ownerPromotion = await users.updateOne(
    { _id: org.ownerId, role: { $ne: "owner" } },
    { $set: { role: "owner" } }
  );
  if (ownerPromotion.modifiedCount > 0) {
    console.log(`[migrate] promoted user ${String(org.ownerId)} → owner`);
  }

  // Place every orgless user into the default org.
  const userBackfill = await users.updateMany(
    { organizationId: { $exists: false } },
    { $set: { organizationId: orgId } }
  );
  console.log(
    `[migrate] users: ${userBackfill.modifiedCount} assigned to the default org ` +
      `(of ${userCount} total)`
  );

  // Map userId → organizationId for per-document backfill (robust to a future
  // multi-org state; collapses to the single default org here).
  const userOrgMap = new Map<string, ObjectId>();
  for await (const u of users.find({}, { projection: { organizationId: 1 } })) {
    if (u.organizationId) userOrgMap.set(String(u._id), u.organizationId as ObjectId);
  }

  // ── Step 3: backfill organizationId on root collections ──────────────────
  async function backfillByUser(
    collection: mongoose.mongo.Collection,
    label: string
  ): Promise<void> {
    let updated = 0;
    for (const [uid, oid] of Array.from(userOrgMap.entries())) {
      const r = await collection.updateMany(
        { userId: new mongoose.Types.ObjectId(uid), organizationId: { $exists: false } },
        { $set: { organizationId: oid } }
      );
      updated += r.modifiedCount;
    }
    // Catch-all: any doc whose userId no longer maps to a user → default org.
    const orphan = await collection.updateMany(
      { organizationId: { $exists: false } },
      { $set: { organizationId: orgId } }
    );
    updated += orphan.modifiedCount;
    if (orphan.modifiedCount > 0) {
      console.log(
        `[migrate]   ${label}: ${orphan.modifiedCount} orphaned doc(s) (no owning ` +
          `user) fell back to the default org`
      );
    }
    console.log(`[migrate] ${label}: ${updated} document(s) backfilled`);
  }

  await backfillByUser(cloudaccounts, "cloudaccounts");
  await backfillByUser(k8sclusters, "k8sclusters");
  await backfillByUser(alerts, "alerts");
  await backfillByUser(vmschedules, "vmschedules");

  // iacstates have no userId — derive the org from their cloud account.
  {
    const acctOrg = new Map<string, ObjectId>();
    for await (const a of cloudaccounts.find(
      {},
      { projection: { organizationId: 1 } }
    )) {
      if (a.organizationId) acctOrg.set(String(a._id), a.organizationId as ObjectId);
    }
    let updated = 0;
    for (const [cid, oid] of Array.from(acctOrg.entries())) {
      const r = await iacstates.updateMany(
        {
          cloudAccountId: new mongoose.Types.ObjectId(cid),
          organizationId: { $exists: false },
        },
        { $set: { organizationId: oid } }
      );
      updated += r.modifiedCount;
    }
    const orphan = await iacstates.updateMany(
      { organizationId: { $exists: false } },
      { $set: { organizationId: orgId } }
    );
    updated += orphan.modifiedCount;
    console.log(`[migrate] iacstates: ${updated} document(s) backfilled`);
  }

  // ── Step 4: swap stale userId-based indexes for organizationId-based ─────
  console.log("[migrate] reconciling indexes…");

  {
    const present = (await cloudaccounts.indexes()) as IndexInfo[];
    await dropIfExists(cloudaccounts, present, "userId_1");
    if (!(await ensureIndex(cloudaccounts, present, { organizationId: 1 }, { name: "organizationId_1" }))) indexIssues++;
  }
  {
    const present = (await k8sclusters.indexes()) as IndexInfo[];
    await dropIfExists(k8sclusters, present, "userId_1_name_1");
    await dropIfExists(k8sclusters, present, "userId_1_status_1");
    if (!(await ensureIndex(k8sclusters, present, { organizationId: 1, name: 1 }, { name: "organizationId_1_name_1", unique: true }))) indexIssues++;
    if (!(await ensureIndex(k8sclusters, present, { organizationId: 1, status: 1 }, { name: "organizationId_1_status_1" }))) indexIssues++;
  }
  {
    const present = (await alerts.indexes()) as IndexInfo[];
    await dropIfExists(alerts, present, "userId_1_triggered_1");
    if (!(await ensureIndex(alerts, present, { organizationId: 1, triggered: 1 }, { name: "organizationId_1_triggered_1" }))) indexIssues++;
  }
  {
    const present = (await vmschedules.indexes()) as IndexInfo[];
    await dropIfExists(vmschedules, present, "resourceId_1_userId_1");
    await dropIfExists(vmschedules, present, "userId_1_createdAt_-1");
    if (!(await ensureIndex(vmschedules, present, { resourceId: 1 }, { name: "resourceId_1", unique: true }))) indexIssues++;
    if (!(await ensureIndex(vmschedules, present, { organizationId: 1, createdAt: -1 }, { name: "organizationId_1_createdAt_-1" }))) indexIssues++;
  }
  {
    const present = (await users.indexes()) as IndexInfo[];
    if (!(await ensureIndex(users, present, { organizationId: 1 }, { name: "organizationId_1" }))) indexIssues++;
  }
  {
    const present = (await organizations.indexes()) as IndexInfo[];
    if (!(await ensureIndex(organizations, present, { slug: 1 }, { name: "slug_1", unique: true }))) indexIssues++;
  }

  // ── Verification ─────────────────────────────────────────────────────────
  const stillMissing = {
    users: await users.countDocuments({ organizationId: { $exists: false } }),
    cloudaccounts: await cloudaccounts.countDocuments({ organizationId: { $exists: false } }),
    k8sclusters: await k8sclusters.countDocuments({ organizationId: { $exists: false } }),
    alerts: await alerts.countDocuments({ organizationId: { $exists: false } }),
    vmschedules: await vmschedules.countDocuments({ organizationId: { $exists: false } }),
    iacstates: await iacstates.countDocuments({ organizationId: { $exists: false } }),
  };
  const missingTotal = Object.values(stillMissing).reduce((a, b) => a + b, 0);

  console.log(
    `[migrate] verification — documents still missing organizationId: ` +
      JSON.stringify(stillMissing)
  );
  if (missingTotal === 0) {
    console.log("[migrate] all tenant documents scoped ✓");
  } else {
    console.error("[migrate] ✗ some documents were not backfilled — investigate above");
    process.exitCode = 1;
  }
  if (indexIssues > 0) {
    console.error(
      `[migrate] ✗ ${indexIssues} index(es) could not be created (see warnings above)`
    );
    process.exitCode = 1;
  }

  await mongoose.disconnect();
  console.log("[migrate] done");
}

main().catch((err) => {
  console.error("[migrate] failed:", err);
  process.exit(1);
});
