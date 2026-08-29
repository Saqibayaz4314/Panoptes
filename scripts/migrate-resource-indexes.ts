/**
 * One-time index migration for Phase 2 Module B (Kubernetes support).
 *
 * Replaces the Phase 1 single unique index on `resources`
 *   {cloudAccountId, provider, externalId}  (unique, full collection)
 * with TWO PARTIAL unique indexes:
 *   {cloudAccountId, provider, externalId}  where cloudAccountId exists
 *   {k8sClusterId, externalId}              where k8sClusterId exists
 *
 * The split is what lets k8s resources (keyed by k8sClusterId) share the
 * collection with cloud resources (keyed by cloudAccountId) without either
 * identity colliding. DATA IS NEVER TOUCHED — only index definitions.
 *
 * Idempotent: safe to re-run. Drops only indexes whose key shape matches
 * the old definition and which lack the new partialFilterExpression, then
 * (re)creates the two target indexes under the exact names mongoose will
 * generate from src/models/Resource.ts (so no duplicates appear later).
 *
 * Run with: npm run migrate-resource-indexes   (tsx scripts/migrate-resource-indexes.ts)
 * Note: tsx does not auto-load .env.local — parsed manually BEFORE any
 * module that reads the environment.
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

const COLLECTION = "resources";

/** Target index definitions — names match mongoose's generated names. */
const TARGET_INDEXES = [
  {
    name: "cloudAccountId_1_provider_1_externalId_1",
    key: { cloudAccountId: 1, provider: 1, externalId: 1 },
    unique: true,
    partialFilterExpression: { cloudAccountId: { $exists: true } },
  },
  {
    name: "k8sClusterId_1_externalId_1",
    key: { k8sClusterId: 1, externalId: 1 },
    unique: true,
    partialFilterExpression: { k8sClusterId: { $exists: true } },
  },
] as const;

interface IndexInfo {
  name: string;
  key: Record<string, number | string>;
  unique?: boolean;
  partialFilterExpression?: Record<string, unknown>;
}

function sameKey(a: Record<string, number | string>, b: Record<string, number>): boolean {
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  return bKeys.every((k, i) => aKeys[i] === k && Number(a[k]) === b[k]);
}

function matchesTarget(idx: IndexInfo, target: (typeof TARGET_INDEXES)[number]): boolean {
  return (
    idx.name === target.name &&
    sameKey(idx.key, target.key) &&
    idx.unique === true &&
    JSON.stringify(idx.partialFilterExpression ?? null) ===
      JSON.stringify(target.partialFilterExpression)
  );
}

async function main(): Promise<void> {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error("Missing MONGODB_URI environment variable");
  }

  console.log(`[migrate] connecting to ${uri.replace(/\/\/([^:@]+):([^:@]+)@/, "//***:***@")}`);
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  const collection = mongoose.connection.collection(COLLECTION);

  const docCount = await collection.countDocuments();
  console.log(`[migrate] "${COLLECTION}" holds ${docCount} document(s) — data will not be modified`);

  const before: IndexInfo[] = (await collection.indexes()) as IndexInfo[];
  console.log(`[migrate] existing indexes: ${before.map((i) => i.name).join(", ")}`);

  // 1. Drop the old FULL unique index (and any stale same-named variants
  //    that don't match the target spec). Never drops _id_ or unrelated
  //    indexes.
  for (const idx of before) {
    const isOldFullUnique =
      idx.unique === true &&
      !idx.partialFilterExpression &&
      sameKey(idx.key, { cloudAccountId: 1, provider: 1, externalId: 1 });
    const staleTarget = TARGET_INDEXES.some(
      (t) => idx.name === t.name && !matchesTarget(idx, t)
    );

    if (isOldFullUnique || staleTarget) {
      console.log(`[migrate] dropping index "${idx.name}"`);
      await collection.dropIndex(idx.name);
    }
  }

  // 2. Ensure the two partial unique indexes exist (idempotent).
  const current: IndexInfo[] = (await collection.indexes()) as IndexInfo[];
  for (const target of TARGET_INDEXES) {
    const existing = current.find((i) => i.name === target.name);
    if (existing && matchesTarget(existing, target)) {
      console.log(`[migrate] index "${target.name}" already correct — skipping`);
      continue;
    }
    console.log(`[migrate] creating index "${target.name}" (unique, partial)`);
    await collection.createIndex(target.key, {
      name: target.name,
      unique: true,
      partialFilterExpression: target.partialFilterExpression,
    });
  }

  const after = await collection.indexes();
  const afterCount = await collection.countDocuments();
  console.log(`[migrate] final indexes: ${after.map((i) => i.name).join(", ")}`);
  console.log(
    `[migrate] documents before=${docCount} after=${afterCount} ` +
      (docCount === afterCount ? "— data untouched ✓" : "— COUNT MISMATCH, investigate!")
  );

  if (docCount !== afterCount) {
    process.exitCode = 1;
  }

  await mongoose.disconnect();
  console.log("[migrate] done");
}

main().catch((err) => {
  console.error("[migrate] failed:", err);
  process.exit(1);
});
