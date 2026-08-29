/**
 * MockProvider — deterministic, seeded demo data for CloudUnify.
 *
 * Used when a cloud account has `isMock: true`, so the full dashboard
 * (VMs, storage, billing, actions) can be demoed without real cloud
 * credentials. Everything is derived from a PRNG seeded with the account's
 * label + id, so a given account always shows the same fleet.
 *
 * State transitions (start/stop/restart) mutate a module-level store
 * (stashed on globalThis to survive Next.js dev hot-reloads), so a
 * startVM followed by listVMs reflects the change within the process
 * lifetime. (Mongo writes from the sync job remain the source of truth.)
 */

import type {
  CloudAccountContext,
  CloudProvider,
  CostEntry,
  NormalizedSecurityFinding,
  NormalizedStorage,
  NormalizedVM,
  NormalizedVmStatus,
} from "./types";
import {
  buildOpenPortFinding,
  buildPublicBucketFinding,
} from "@/lib/security/rules";

// ---------------------------------------------------------------------------
// Seeded PRNG (xmur3 string hash -> mulberry32)
// ---------------------------------------------------------------------------

function xmur3(str: string): () => number {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  };
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seededRandom(seedInput: string): () => number {
  return mulberry32(xmur3(seedInput)());
}

// ---------------------------------------------------------------------------
// Per-provider flavor profiles (regions, instance types, services, naming)
// ---------------------------------------------------------------------------

interface ProviderProfile {
  regions: string[];
  instanceTypes: string[];
  /** Cost services with a relative weight of total monthly spend. */
  services: { name: string; weight: number }[];
  /** Prefix for generated external ids, mimicking provider conventions. */
  idPrefix: string;
  /** Vocabulary for generated VM names. */
  nameWords: string[];
  bucketSuffix: string;
  privateIpPrefix: string;
}

const PROFILES: Record<string, ProviderProfile> = {
  aws: {
    regions: ["us-east-1", "eu-west-1", "ap-south-1", "us-west-2"],
    instanceTypes: [
      "t3.micro",
      "t3.medium",
      "t3.large",
      "m5.large",
      "m5.xlarge",
      "c5.xlarge",
      "r5.large",
    ],
    services: [
      { name: "EC2", weight: 0.44 },
      { name: "S3", weight: 0.18 },
      { name: "RDS", weight: 0.27 },
      { name: "DataTransfer", weight: 0.11 },
    ],
    idPrefix: "i-0",
    nameWords: ["api", "web", "worker", "bastion", "cache", "queue", "db-proxy", "cron"],
    bucketSuffix: "-bucket",
    privateIpPrefix: "10.0",
  },
  gcp: {
    regions: ["us-central1", "europe-west1", "asia-south1"],
    instanceTypes: [
      "e2-micro",
      "e2-standard-2",
      "e2-standard-4",
      "n2-standard-2",
      "n2-standard-8",
      "c2-standard-4",
    ],
    services: [
      { name: "Compute Engine", weight: 0.52 },
      { name: "Cloud Storage", weight: 0.2 },
      { name: "BigQuery", weight: 0.28 },
    ],
    idPrefix: "gcp-",
    nameWords: ["svc", "gateway", "etl", "runner", "proxy", "indexer", "scheduler", "edge"],
    bucketSuffix: "-gcs",
    privateIpPrefix: "10.128",
  },
  azure: {
    regions: ["eastus", "westus2", "northeurope", "centralindia"],
    instanceTypes: [
      "Standard_B2s",
      "Standard_B4ms",
      "Standard_D2s_v3",
      "Standard_D4s_v3",
      "Standard_E2s_v3",
      "Standard_F4s_v2",
    ],
    services: [
      { name: "Virtual Machines", weight: 0.48 },
      { name: "Blob Storage", weight: 0.22 },
      { name: "SQL", weight: 0.3 },
    ],
    idPrefix: "az-",
    nameWords: ["app", "batch", "ingest", "auth", "media", "reports", "sync", "monitor"],
    bucketSuffix: "-blob",
    privateIpPrefix: "10.1",
  },
};

const TEAM_NAMES = ["platform", "frontend", "data", "infra", "growth"];
const ENV_TAGS = ["env:production", "env:staging", "env:dev"];
const STORAGE_WORD_POOL = [
  "assets",
  "backups",
  "logs",
  "media",
  "artifacts",
  "etl-staging",
  "cold-archive",
  "customer-uploads",
  "analytics",
  "terraform-state",
];

// ---------------------------------------------------------------------------
// Module-level mutable store (survives Next.js dev hot-reload via globalThis)
// ---------------------------------------------------------------------------

interface MockVmState {
  status: NormalizedVmStatus;
  /** Monotonic counter so restarts/updates are observable. */
  generation: number;
}

interface MockAccountState {
  vms: Map<string, MockVmState>;
}

const globalForMock = globalThis as unknown as {
  cloudunifyMockStore?: Map<string, MockAccountState>;
};

const store: Map<string, MockAccountState> =
  globalForMock.cloudunifyMockStore ?? new Map<string, MockAccountState>();
globalForMock.cloudunifyMockStore = store;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ---------------------------------------------------------------------------
// Fleet generation (pure — derived entirely from the seeded PRNG)
// ---------------------------------------------------------------------------

interface GeneratedVm {
  externalId: string;
  name: string;
  region: string;
  baseStatus: NormalizedVmStatus;
  instanceType: string;
  ipAddress: string;
  publicIpAddress?: string;
  tags: string[];
}

interface GeneratedBucket {
  externalId: string;
  name: string;
  region: string;
  sizeBytes: number;
}

interface GeneratedCostBase {
  /** Baseline monthly spend per service; drifts gently month over month. */
  service: string;
  base: number;
}

function generateFleet(accountKey: string, provider: string) {
  const profile = PROFILES[provider] ?? PROFILES.aws;
  const rand = seededRandom(`cloudunify:${provider}:${accountKey}`);

  const pick = <T,>(arr: T[]): T => arr[Math.floor(rand() * arr.length)];
  const intBetween = (min: number, max: number) =>
    min + Math.floor(rand() * (max - min + 1));

  // --- VMs: 8-15 per account -------------------------------------------
  const vmCount = intBetween(8, 15);
  const vms: GeneratedVm[] = [];
  for (let i = 0; i < vmCount; i++) {
    const region = pick(profile.regions);
    const word = profile.nameWords[i % profile.nameWords.length];
    const env = pick(ENV_TAGS);
    const statusRoll = rand();
    const baseStatus: NormalizedVmStatus =
      statusRoll < 0.55 ? "running" : statusRoll < 0.9 ? "stopped" : "error";

    const hasPublicIp = rand() < 0.4;
    const idTail = Array.from({ length: 16 }, () =>
      "0123456789abcdef"[Math.floor(rand() * 16)]
    ).join("");

    vms.push({
      externalId: `${profile.idPrefix}${idTail}`,
      name: `${word}-${env.split(":")[1]}-${String(i + 1).padStart(2, "0")}`,
      region,
      baseStatus,
      instanceType: pick(profile.instanceTypes),
      ipAddress: `${profile.privateIpPrefix}.${intBetween(0, 255)}.${intBetween(2, 254)}`,
      publicIpAddress: hasPublicIp
        ? `${intBetween(3, 54)}.${intBetween(0, 255)}.${intBetween(0, 255)}.${intBetween(2, 254)}`
        : undefined,
      tags: [env, `team:${pick(TEAM_NAMES)}`, `app:${word}`],
    });
  }

  // --- Storage: 6-10 buckets -------------------------------------------
  const bucketCount = intBetween(6, 10);
  const buckets: GeneratedBucket[] = [];
  const usedWords = new Set<string>();
  for (let i = 0; i < bucketCount; i++) {
    let word = pick(STORAGE_WORD_POOL);
    while (usedWords.has(word)) word = pick(STORAGE_WORD_POOL);
    usedWords.add(word);
    const name = `${accountKey.replace(/[^a-z0-9]/gi, "-").toLowerCase().slice(0, 18)}-${word}${profile.bucketSuffix}`;
    buckets.push({
      externalId: name,
      name,
      region: pick(profile.regions),
      // 40 MB .. 900 GB
      sizeBytes: Math.floor(rand() * (900 * 1024 ** 3 - 40 * 1024 ** 2)) + 40 * 1024 ** 2,
    });
  }

  // --- Cost baselines: total lands in $200-$2000/month -------------------
  const monthlyTotal = 200 + rand() * 1800;
  const costs: GeneratedCostBase[] = profile.services.map((s) => ({
    service: s.name,
    base: monthlyTotal * s.weight * (0.85 + rand() * 0.3),
  }));

  return { vms, buckets, costs };
}

// ---------------------------------------------------------------------------
// MockProvider
// ---------------------------------------------------------------------------

export class MockProvider implements CloudProvider {
  private readonly ctx: CloudAccountContext;
  private readonly accountKey: string;
  /** Seed input must be stable across calls within an account. */
  private readonly seedInput: string;

  constructor(ctx: CloudAccountContext) {
    this.ctx = ctx;
    this.accountKey = ctx.accountId;
    this.seedInput = `${ctx.label}:${ctx.accountId}`;
  }

  private getState(): MockAccountState {
    let state = store.get(this.accountKey);
    if (!state) {
      state = { vms: new Map() };
      store.set(this.accountKey, state);
    }
    return state;
  }

  private profile(): ProviderProfile {
    return PROFILES[this.ctx.provider] ?? PROFILES.aws;
  }

  /** Simulated cloud API latency: 300-800 ms per call. */
  private async simulateLatency(): Promise<void> {
    await sleep(300 + Math.random() * 500);
  }

  async testConnection(): Promise<void> {
    await this.simulateLatency();
    // Mock accounts are always reachable.
  }

  async listVMs(): Promise<NormalizedVM[]> {
    await this.simulateLatency();

    const { vms } = generateFleet(this.seedInput, this.ctx.provider);
    const state = this.getState();
    // Small random-walk jitter: occasionally flip a healthy VM between
    // running/stopped so repeated syncs feel live.
    const jitter = seededRandom(`${this.seedInput}:${Date.now() >> 16}`);

    return vms.map((vm) => {
      let vmState = state.vms.get(vm.externalId);
      if (!vmState) {
        vmState = { status: vm.baseStatus, generation: 0 };
        state.vms.set(vm.externalId, vmState);
      }

      let status = vmState.status;
      // ~6% chance per poll of a running<->stopped transition (skip error VMs).
      if (status !== "error" && jitter() < 0.06) {
        status = status === "running" ? "stopped" : "running";
        vmState.status = status;
        vmState.generation += 1;
      }

      return {
        externalId: vm.externalId,
        name: vm.name,
        region: this.ctx.region ?? vm.region,
        status,
        instanceType: vm.instanceType,
        ipAddress: vm.ipAddress,
        publicIpAddress: vm.publicIpAddress,
        tags: vm.tags,
        rawMeta: {
          source: "mock",
          generation: vmState.generation,
          launchTime: new Date(Date.now() - Math.floor(jitter() * 90) * 86_400_000).toISOString(),
        },
      };
    });
  }

  async listStorage(): Promise<NormalizedStorage[]> {
    await this.simulateLatency();

    const { buckets } = generateFleet(this.seedInput, this.ctx.provider);
    return buckets.map((b) => ({
      externalId: b.externalId,
      name: b.name,
      region: this.ctx.region ?? b.region,
      sizeBytes: b.sizeBytes,
      rawMeta: { source: "mock" },
    }));
  }

  async listCosts(months: number): Promise<CostEntry[]> {
    await this.simulateLatency();

    const { costs } = generateFleet(this.seedInput, this.ctx.provider);
    const monthCount = Math.max(1, Math.min(12, Math.floor(months) || 6));
    const now = new Date();
    const entries: CostEntry[] = [];

    for (let m = monthCount - 1; m >= 0; m--) {
      const periodStart = new Date(now.getFullYear(), now.getMonth() - m, 1);
      const periodEnd = new Date(now.getFullYear(), now.getMonth() - m + 1, 0, 23, 59, 59);
      const costRand = seededRandom(`${this.seedInput}:cost:${m}`);

      for (const c of costs) {
        // Gentle drift: services trend slightly up/down month over month,
        // plus per-month jitter of +/- 12%.
        const drift = 1 + (monthCount - 1 - m) * ((costRand() - 0.5) * 0.05);
        const jitter = 0.88 + costRand() * 0.24;
        const amount = Math.round(c.base * drift * jitter * 100) / 100;
        entries.push({
          service: c.service,
          amount,
          currency: "USD",
          periodStart,
          periodEnd,
        });
      }
    }

    return entries;
  }

  /**
   * Canned security findings (Module D) so the scanner demos credential-free.
   *
   * Deterministic by construction (no PRNG jitter): the same account always
   * reports the same findings, which keeps the convergence sweep stable.
   * The public-bucket finding references the account's first generated
   * bucket so the UI ties back to the mock fleet. IAM no-MFA check:
   * intentionally SKIPPED in v1 (documented deviation from spec §4).
   *
   * Severities are curated to cover the full ladder (critical/high/medium/
   * low) — the hand-crafted low finding is mock-only storytelling, not a
   * rule-engine output.
   */
  async scanSecurity(): Promise<NormalizedSecurityFinding[]> {
    await this.simulateLatency();

    const profile = this.profile();
    const { buckets } = generateFleet(this.seedInput, this.ctx.provider);
    const publicBucket = buckets[0]?.name ?? `${this.accountKey}-backups${profile.bucketSuffix}`;

    return [
      // critical — remote admin exposed to the world
      buildOpenPortFinding("sg-mock-default", 22, {
        resourceName: "default",
        ruleName: "allow-ssh-anywhere",
        source: "0.0.0.0/0",
      }),
      // high — publicly readable storage
      buildPublicBucketFinding(
        publicBucket,
        "its bucket policy currently grants public access"
      ),
      // medium — database port exposed to the world
      buildOpenPortFinding("sg-mock-database", 3306, {
        resourceName: "database-tier",
        ruleName: "allow-mysql-anywhere",
        source: "0.0.0.0/0",
      }),
      // low (curated mock-only) — risky port open to a very broad internal range
      {
        externalId: "sg-mock-internal:1433",
        findingType: "open_port",
        severity: "low",
        description:
          'SQL Server (1433) is reachable from the broad range 10.0.0.0/8 via "internal-shared".',
        recommendation:
          "Narrow the source range to the specific subnets that run queries against this database.",
        details: {
          port: 1433,
          source: "10.0.0.0/8",
          ruleName: "internal-shared",
          resourceName: "internal-shared",
        },
      },
    ];
  }

  async startVM(externalId: string): Promise<void> {
    await this.simulateLatency();
    const state = this.getState();
    const vm = state.vms.get(externalId);
    if (!vm) {
      throw new Error(`Mock VM ${externalId} not found in account ${this.accountKey}`);
    }
    vm.status = "running";
    vm.generation += 1;
  }

  async stopVM(externalId: string): Promise<void> {
    await this.simulateLatency();
    const state = this.getState();
    const vm = state.vms.get(externalId);
    if (!vm) {
      throw new Error(`Mock VM ${externalId} not found in account ${this.accountKey}`);
    }
    vm.status = "stopped";
    vm.generation += 1;
  }

  async restartVM(externalId: string): Promise<void> {
    await this.simulateLatency();
    const state = this.getState();
    const vm = state.vms.get(externalId);
    if (!vm) {
      throw new Error(`Mock VM ${externalId} not found in account ${this.accountKey}`);
    }
    // Restart ends in running state.
    vm.status = "running";
    vm.generation += 1;
  }
}
