/**
 * CloudUnify vault key rotation.
 *
 * Re-encrypts EVERY stored ciphertext with the PRIMARY encryption key:
 *   1. cloudAccounts.encryptedCredentials   (cloud provider credentials)
 *   2. k8sClusters.encryptedKubeconfig      (Kubernetes kubeconfigs)
 *   3. users.twoFactorSecret                (TOTP 2FA secrets)
 *   4. iacStates.encryptedRawState          (uploaded Terraform states)
 * Collections/fields that do not exist yet are skipped gracefully.
 * Documents already on the primary key are left untouched.
 *
 * Runbook (README has the full version):
 *   1. Generate a new key:   openssl rand -hex 32
 *   2. Set env:
 *        CREDENTIAL_ENCRYPTION_KEY=<new key>
 *        PREVIOUS_CREDENTIAL_ENCRYPTION_KEY=<old key>
 *      (or CREDENTIAL_ENCRYPTION_KEYS="<new>:<old>") and RESTART the app —
 *      decryption keeps working immediately (keys are tried in order).
 *   3. Run this script against the same environment:
 *        npx tsx scripts/rotate-encryption-key.ts
 *   4. Once it reports zero remaining old-key documents, drop the old key
 *      from the environment and restart again.
 *
 * Run with: npx tsx scripts/rotate-encryption-key.ts   (npm run rotate-key)
 * Note: tsx does not auto-load .env.local — parsed manually below BEFORE
 * touching any module that reads the environment.
 */

import fs from "node:fs";
import path from "node:path";
// Type-only import (erased at runtime — does not defeat the dynamic
// imports used below to load env first).
import type { Types } from "mongoose";

// --- manual .env.local loader (tsx has no dotenv) --------------------------
function loadEnvLocal(): void {
  const file = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(file)) {
    console.warn(
      "[rotate-key] .env.local not found — relying on existing process env"
    );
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

interface DocWithCiphertext {
  _id: unknown;
}

/**
 * Walk a Mongoose model's documents, re-encrypting the given ciphertext
 * field wherever it is still protected by a retired key.
 */
async function rotateCollection(
  label: string,
  docs: DocWithCiphertext[],
  read: (doc: DocWithCiphertext) => string | null | undefined,
  write: (id: unknown, updated: string) => Promise<void>
): Promise<{ rotated: number; failed: number }> {
  let rotated = 0;
  let failed = 0;

  // Imported dynamically so loadEnvLocal() runs first (see file header).
  const { reEncryptIfNeeded } = await import("../src/lib/crypto");

  for (const doc of docs) {
    const ciphertext = read(doc);
    if (!ciphertext) continue; // nothing encrypted (e.g. mock accounts)

    try {
      const updated = reEncryptIfNeeded(ciphertext);
      if (updated !== ciphertext) {
        await write(doc._id, updated);
        rotated += 1;
      }
    } catch (err) {
      failed += 1;
      // Never print the ciphertext itself — only the document id.
      console.error(
        `[rotate-key] ${label}: could not decrypt document ${String(doc._id)} — ` +
          "is the previous key configured? (PREVIOUS_CREDENTIAL_ENCRYPTION_KEY)",
        err instanceof Error ? err.message : err
      );
    }
  }

  console.log(
    `[rotate-key] ${label}: ${docs.length} document(s) scanned, ` +
      `${rotated} re-encrypted, ${failed} failed`
  );
  return { rotated, failed };
}

async function main(): Promise<void> {
  // All Mongo-dependent modules imported dynamically — see seed.ts for why.
  const [{ connectDB }, { default: CloudAccount }, mongoose] =
    await Promise.all([
      import("../src/lib/db"),
      import("../src/models/CloudAccount"),
      import("mongoose"),
    ]);

  await connectDB();

  const totals = { rotated: 0, failed: 0 };

  // 1. Cloud account credentials.
  const accounts = await CloudAccount.find({}).select(
    "+encryptedCredentials"
  );
  const accountResult = await rotateCollection(
    "cloudAccounts",
    accounts as unknown as DocWithCiphertext[],
    (doc) =>
      (doc as unknown as { encryptedCredentials?: string })
        .encryptedCredentials,
    (id, updated) =>
      CloudAccount.updateOne(
        { _id: id },
        { $set: { encryptedCredentials: updated } }
      ).then(() => undefined)
  );
  totals.rotated += accountResult.rotated;
  totals.failed += accountResult.failed;

  // 2. Kubernetes cluster kubeconfigs — the model may not exist yet
  //    (added by the K8s workstream). Handle gracefully via the raw
  //    collection so this script works before AND after that module lands.
  const db = mongoose.connection.db;
  const k8sCollections = db
    ? await db.listCollections({ name: "k8sclusters" }).toArray()
    : [];

  if (k8sCollections.length > 0 && db) {
    const collection = db.collection("k8sclusters");
    const clusters = await collection
      .find({ encryptedKubeconfig: { $exists: true } })
      .project({ encryptedKubeconfig: 1 })
      .toArray();
    const clusterResult = await rotateCollection(
      "k8sClusters",
      clusters as unknown as DocWithCiphertext[],
      (doc) =>
        (doc as unknown as { encryptedKubeconfig?: string })
          .encryptedKubeconfig,
      (id, updated) =>
        collection
          .updateOne(
            { _id: id as Types.ObjectId },
            { $set: { encryptedKubeconfig: updated } }
          )
          .then(() => undefined)
    );
    totals.rotated += clusterResult.rotated;
    totals.failed += clusterResult.failed;
  } else {
    console.log(
      "[rotate-key] k8sClusters collection not present — skipped"
    );
  }

  // 3. TOTP 2FA secrets — users.twoFactorSecret is vault ciphertext of the
  //    same credentials grade (encryptJSON of {secret, createdAt}).
  const userCollections = db
    ? await db.listCollections({ name: "users" }).toArray()
    : [];

  if (userCollections.length > 0 && db) {
    const collection = db.collection("users");
    const users = await collection
      .find({ twoFactorSecret: { $exists: true, $type: "string" } })
      .project({ twoFactorSecret: 1 })
      .toArray();
    const userResult = await rotateCollection(
      "users.twoFactorSecret",
      users as unknown as DocWithCiphertext[],
      (doc) =>
        (doc as unknown as { twoFactorSecret?: string }).twoFactorSecret,
      (id, updated) =>
        collection
          .updateOne(
            { _id: id as Types.ObjectId },
            { $set: { twoFactorSecret: updated } }
          )
          .then(() => undefined)
    );
    totals.rotated += userResult.rotated;
    totals.failed += userResult.failed;
  } else {
    console.log("[rotate-key] users collection not present — skipped");
  }

  // 4. Terraform state snapshots — iacStates.encryptedRawState is the raw
  //    tfstate encrypted with the same vault (credentials-grade).
  const iacCollections = db
    ? await db.listCollections({ name: "iacstates" }).toArray()
    : [];

  if (iacCollections.length > 0 && db) {
    const collection = db.collection("iacstates");
    const states = await collection
      .find({ encryptedRawState: { $exists: true } })
      .project({ encryptedRawState: 1 })
      .toArray();
    const stateResult = await rotateCollection(
      "iacStates.encryptedRawState",
      states as unknown as DocWithCiphertext[],
      (doc) =>
        (doc as unknown as { encryptedRawState?: string })
          .encryptedRawState,
      (id, updated) =>
        collection
          .updateOne(
            { _id: id as Types.ObjectId },
            { $set: { encryptedRawState: updated } }
          )
          .then(() => undefined)
    );
    totals.rotated += stateResult.rotated;
    totals.failed += stateResult.failed;
  } else {
    console.log("[rotate-key] iacStates collection not present — skipped");
  }

  console.log(
    `[rotate-key] done: ${totals.rotated} document(s) re-encrypted with the primary key, ` +
      `${totals.failed} failure(s)`
  );

  await mongoose.disconnect();

  if (totals.failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("[rotate-key] fatal:", err);
  process.exit(1);
});
