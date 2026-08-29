/**
 * CloudUnify seed script — resets the database and creates a complete demo
 * environment: two users, three mock cloud fleets (synced so resources +
 * cost records populate), a budget alert and sample audit entries.
 *
 * Idempotent: safe to re-run; it wipes and rebuilds every collection.
 *
 * Run with: npm run seed   (tsx scripts/seed.ts)
 * Note: tsx does not auto-load .env.local — we parse it manually below
 * BEFORE touching any module that reads the environment.
 */

import fs from "node:fs";
import path from "node:path";

// --- manual .env.local loader (tsx has no dotenv) --------------------------
function loadEnvLocal(): void {
  const file = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(file)) {
    console.warn("[seed] .env.local not found — relying on existing process env");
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

// All Mongo-dependent modules are imported DYNAMICALLY inside main(): ES
// static imports would be hoisted above loadEnvLocal(), and db.ts captures
// MONGODB_URI at module-init time, so it would read undefined.

async function main(): Promise<void> {
  const [{ default: bcrypt }, { connectDB }, { syncAccount }, { detectAnomaliesForAccount }, UserMod, AccountMod, ResourceMod, CostMod, AlertMod, AuditMod, ScheduleMod, AnomalyMod, AiLogMod, K8sMod, SecFindingMod, DriftMod, IacMod] =
    await Promise.all([
      import("bcryptjs"),
      import("../src/lib/db"),
      import("../src/lib/sync/engine"),
      import("../src/lib/ai/anomaly"),
      import("../src/models/User"),
      import("../src/models/CloudAccount"),
      import("../src/models/Resource"),
      import("../src/models/CostRecord"),
      import("../src/models/Alert"),
      import("../src/models/AuditLog"),
      import("../src/models/VmSchedule"),
      import("../src/models/CostAnomaly"),
      import("../src/models/AiQueryLog"),
      import("../src/models/K8sCluster"),
      import("../src/models/SecurityFinding"),
      import("../src/models/DriftFinding"),
      import("../src/models/IacState"),
    ]);
  const User = UserMod.default;
  const CloudAccount = AccountMod.default;
  const Resource = ResourceMod.default;
  const CostRecord = CostMod.default;
  const Alert = AlertMod.default;
  const AuditLog = AuditMod.default;
  const VmSchedule = ScheduleMod.default;
  const CostAnomaly = AnomalyMod.default;
  const AiQueryLog = AiLogMod.default;
  const K8sCluster = K8sMod.default;
  const SecurityFinding = SecFindingMod.default;
  const DriftFinding = DriftMod.default;
  const IacState = IacMod.default;

  await connectDB();

  // --- wipe guard -------------------------------------------------------------
  // Refuse to destroy data in any database that isn't one of the known
  // CloudUnify databases unless explicitly confirmed with --yes.
  const { default: mongoose } = await import("mongoose");
  const dbName = mongoose.connection.db?.databaseName ?? "";
  const confirmed = process.argv.includes("--yes");
  if (dbName !== "cloudunify" && dbName !== "cloudunify_dev" && !confirmed) {
    throw new Error(
      `[seed] refusing to wipe database "${dbName}" — it is not "cloudunify" ` +
        `or "cloudunify_dev". Point MONGODB_URI at a dev database, or re-run ` +
        `with --yes to seed "${dbName}" anyway.`
    );
  }

  console.warn(
    "\n[seed] WARNING: wiping collections (users, cloudaccounts, resources, " +
      "costrecords, alerts, auditlogs, vmschedules, costanomalies, " +
      "aiquerylogs, k8sclusters, securityfindings, driftfindings, " +
      "iacstates) before reseeding.\n"
  );
  await Promise.all([
    User.deleteMany({}),
    CloudAccount.deleteMany({}),
    Resource.deleteMany({}),
    CostRecord.deleteMany({}),
    Alert.deleteMany({}),
    AuditLog.deleteMany({}),
    VmSchedule.deleteMany({}),
    CostAnomaly.deleteMany({}),
    AiQueryLog.deleteMany({}),
    // Phase 2 collections — wipe them too so re-seeding never leaves
    // orphaned kubernetes/security/drift/IaC documents behind.
    K8sCluster.deleteMany({}),
    SecurityFinding.deleteMany({}),
    DriftFinding.deleteMany({}),
    IacState.deleteMany({}),
  ]);

  // --- users ----------------------------------------------------------------
  const [adminHash, viewerHash] = await Promise.all([
    bcrypt.hash("demo1234", 10),
    bcrypt.hash("demo1234", 10),
  ]);

  const [admin, viewer] = await Promise.all([
    User.create({ name: "Demo Admin", email: "admin@demo.local", passwordHash: adminHash, role: "admin" }),
    User.create({ name: "Demo Viewer", email: "viewer@demo.local", passwordHash: viewerHash, role: "viewer" }),
  ]);
  console.log(`[seed] users: ${admin.email} (admin), ${viewer.email} (viewer)`);

  // --- mock cloud accounts ----------------------------------------------------
  const accounts = await CloudAccount.create([
    { userId: admin._id, provider: "aws", label: "AWS Production", isMock: true, region: "us-east-1", status: "connected" },
    { userId: admin._id, provider: "gcp", label: "GCP Staging", isMock: true, region: "us-central1", status: "connected" },
    { userId: admin._id, provider: "azure", label: "Azure Client A", isMock: true, region: "eastus", status: "connected" },
  ]);
  console.log(`[seed] cloud accounts: ${accounts.map((a) => a.label).join(", ")}`);

  // --- initial sync so resources + cost records populate ---------------------
  let totalResources = 0;
  let totalCosts = 0;
  for (const account of accounts) {
    const summary = await syncAccount(String(account._id));
    totalResources += summary.resources;
    totalCosts += summary.costs;
    console.log(
      `[seed] synced "${summary.label}" (${summary.provider}): ` +
        `${summary.resources} resources, ${summary.costs} cost records`
    );
  }

  // --- cost-spike demo: bump one service's current-month spend +75% ----------
  // Gives the anomaly detector (and its banner/page) something to show
  // without waiting for a real spend jump. Detection already ran during the
  // sync above on clean data; re-running after the spike records the finding.
  const spikeAccount = accounts[0];
  const now = new Date();
  const spike = await CostRecord.findOneAndUpdate(
    {
      cloudAccountId: spikeAccount._id,
      periodStart: new Date(now.getFullYear(), now.getMonth(), 1),
    },
    { $mul: { amount: 1.75 } },
    { sort: { amount: -1 }, new: true }
  );
  if (spike) {
    const report = await detectAnomaliesForAccount(String(spikeAccount._id));
    console.log(
      `[seed] cost spike: "${spike.service}" (${spikeAccount.provider}) +75% ` +
        `this month → ${report.recorded} anomaly finding(s)`
    );
  }

  // --- sample budget alert (overall spend, USD 2500) ---------------------------
  await Alert.create({
    userId: admin._id,
    type: "budget_threshold",
    thresholdAmount: 2500,
    provider: null,
    triggered: false,
  });
  console.log("[seed] alert: overall budget threshold $2500");

  // --- sample audit trail --------------------------------------------------------
  await AuditLog.insertMany([
    { userId: admin._id, action: "account_connected", resourceId: null, details: { provider: "aws", label: "AWS Production", isMock: true } },
    { userId: admin._id, action: "account_connected", resourceId: null, details: { provider: "gcp", label: "GCP Staging", isMock: true } },
    { userId: admin._id, action: "account_connected", resourceId: null, details: { provider: "azure", label: "Azure Client A", isMock: true } },
    { userId: admin._id, action: "alert_created", resourceId: null, details: { type: "budget_threshold", thresholdAmount: 2500 } },
  ]);

  // --- final verification -----------------------------------------------------------
  const [resourceCount, costCount] = await Promise.all([
    Resource.countDocuments(),
    CostRecord.countDocuments(),
  ]);
  console.log(
    `\n[seed] DONE — totals: ${resourceCount} resources, ${costCount} cost records ` +
      `(per-account: ${accounts
        .map((a) => `${a.label}=${a.provider}`)
        .join(", ")})`
  );
  console.log("[seed] login: admin@demo.local / demo1234  ·  viewer@demo.local / demo1234");
}

main()
  .then(async () => {
    // Mongoose connection is cached globally; disconnect so tsx can exit.
    const { default: mongoose } = await import("mongoose");
    await mongoose.disconnect();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error("[seed] failed:", err);
    const { default: mongoose } = await import("mongoose");
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
  });
