/**
 * Panoptes seed script — resets the database and creates a complete demo
 * environment: one organization (the tenant boundary), three users spanning
 * the owner / member / viewer roles, a pending teammate invitation, three
 * mock cloud fleets (synced so resources + cost records populate), a budget
 * alert and sample audit entries.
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
  const [{ default: bcrypt }, { connectDB }, { syncAccount }, { detectAnomaliesForAccount }, UserMod, OrgMod, InviteMod, AccountMod, ResourceMod, CostMod, AlertMod, AuditMod, ScheduleMod, AnomalyMod, AiLogMod, K8sMod, SecFindingMod, DriftMod, IacMod, CostRecMod] =
    await Promise.all([
      import("bcryptjs"),
      import("../src/lib/db"),
      import("../src/lib/sync/engine"),
      import("../src/lib/ai/anomaly"),
      import("../src/models/User"),
      import("../src/models/Organization"),
      import("../src/models/Invitation"),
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
      import("../src/models/CostRecommendation"),
    ]);
  const User = UserMod.default;
  const Organization = OrgMod.default;
  const Invitation = InviteMod.default;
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
  const CostRecommendation = CostRecMod.default;

  await connectDB();

  // --- wipe guard -------------------------------------------------------------
  // Refuse to destroy data in any database that isn't one of the known
  // Panoptes databases unless explicitly confirmed with --yes.
  const { default: mongoose } = await import("mongoose");
  const dbName = mongoose.connection.db?.databaseName ?? "";
  const confirmed = process.argv.includes("--yes");
  if (dbName !== "panoptes" && dbName !== "panoptes_dev" && dbName !== "panoptes" && dbName !== "panoptes_dev" && !confirmed) {
    throw new Error(
      `[seed] refusing to wipe database "${dbName}" — it is not "panoptes" ` +
        `or "panoptes_dev". Point MONGODB_URI at a dev database, or re-run ` +
      `with --yes to seed "${dbName}" anyway.`
    );
  }

  console.warn(
    "\n[seed] WARNING: wiping collections (organizations, invitations, users, " +
      "cloudaccounts, resources, costrecords, alerts, auditlogs, vmschedules, " +
      "costanomalies, aiquerylogs, k8sclusters, securityfindings, " +
      "driftfindings, iacstates, costrecommendations) before reseeding.\n"
  );
  await Promise.all([
    Organization.deleteMany({}),
    Invitation.deleteMany({}),
    User.deleteMany({}),
    CloudAccount.deleteMany({}),
    Resource.deleteMany({}),
    CostRecord.deleteMany({}),
    Alert.deleteMany({}),
    AuditLog.deleteMany({}),
    VmSchedule.deleteMany({}),
    CostAnomaly.deleteMany({}),
    AiQueryLog.deleteMany({}),
    K8sCluster.deleteMany({}),
    SecurityFinding.deleteMany({}),
    DriftFinding.deleteMany({}),
    IacState.deleteMany({}),
    CostRecommendation.deleteMany({}),
  ]);

  // --- organization (tenant boundary) + users -------------------------------
  const { default: mongooseForIds } = await import("mongoose");
  const { generateInviteToken, INVITE_TTL_DAYS } = await import("../src/lib/tenancy");

  // Pre-generate the owner's _id so the Organization can reference it as
  // ownerId before the user document exists (mirrors the register route).
  const ownerId = new mongooseForIds.Types.ObjectId();
  const org = await Organization.create({
    name: "Demo Company",
    slug: "demo-company",
    plan: "growth",
    ownerId,
  });
  console.log(`[seed] organization: ${org.name} (slug: ${org.slug}, plan: ${org.plan})`);

  const [ownerHash, memberHash, viewerHash] = await Promise.all([
    bcrypt.hash("demo1234", 10),
    bcrypt.hash("demo1234", 10),
    bcrypt.hash("demo1234", 10),
  ]);

  const [admin, member, viewer] = await Promise.all([
    User.create({ _id: ownerId, name: "Demo Owner", email: "admin@demo.local", passwordHash: ownerHash, role: "owner", organizationId: org._id }),
    User.create({ name: "Demo Member", email: "member@demo.local", passwordHash: memberHash, role: "member", organizationId: org._id }),
    User.create({ name: "Demo Viewer", email: "viewer@demo.local", passwordHash: viewerHash, role: "viewer", organizationId: org._id }),
  ]);
  console.log(
    `[seed] users: ${admin.email} (owner), ${member.email} (member), ${viewer.email} (viewer)`
  );

  // A pending invitation so the "join an existing org" flow is demoable
  // out of the box: register with this email + token to become an admin.
  const inviteToken = generateInviteToken();
  await Invitation.create({
    organizationId: org._id,
    email: "invitee@demo.local",
    role: "admin",
    token: inviteToken,
    invitedByUserId: admin._id,
    expiresAt: new Date(Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000),
  });
  console.log(
    `[seed] invitation: invitee@demo.local (admin) → /register?invite=${inviteToken}`
  );

  // --- mock cloud accounts ----------------------------------------------------
  const accounts = await CloudAccount.create([
    { organizationId: org._id, userId: admin._id, provider: "aws", label: "AWS Production", isMock: true, region: "us-east-1", status: "connected" },
    { organizationId: org._id, userId: admin._id, provider: "gcp", label: "GCP Staging", isMock: true, region: "us-central1", status: "connected" },
    { organizationId: org._id, userId: admin._id, provider: "azure", label: "Azure Client A", isMock: true, region: "eastus", status: "connected" },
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
    organizationId: org._id,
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
  const [resourceCount, costCount, recCount] = await Promise.all([
    Resource.countDocuments(),
    CostRecord.countDocuments(),
    CostRecommendation.countDocuments(),
  ]);
  console.log(
    `\n[seed] DONE — totals: ${resourceCount} resources, ${costCount} cost records, ${recCount} optimization recommendations ` +
      `(per-account: ${accounts
        .map((a) => `${a.label}=${a.provider}`)
        .join(", ")})`
  );
  console.log(
    "[seed] login (all / demo1234):  admin@demo.local (owner)  ·  " +
      "member@demo.local (member)  ·  viewer@demo.local (viewer)"
  );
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
