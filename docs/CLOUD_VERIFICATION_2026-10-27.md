# Cloud verification and collection safety — 27 October 2026

> Later on 27 October: the GCP Standard/Detailed BigQuery billing-export importer was implemented. Its configuration, limits and acceptance status are in [GCP billing setup](GCP_BILLING_SETUP.md). Earlier references below to missing GCP ingestion describe the pre-implementation checkpoint; real GCP account verification remains pending.

Current project: `D:/client/Panoptes`, branch `master`, base `f6fe87b` plus existing uncommitted work. Changes in this batch are local; no commit, push or deployment is implied. The old `C:/Users/SAMEER/.codex/worktrees/b268/Panoptes` checkout was used only to stage guarded copies and local test evidence.

## What the real account check established

Read-only metadata inspection used the database configured by the current project. Provider verification loaded its existing encrypted credential through the normal provider registry. No credentials, billing amounts, account IDs or resource identifiers are included in this report. No IAM policy, cloud resource or configured-database record was changed.

| Provider | Available account | Observed result | Verdict |
|---|---|---|---|
| AWS | One non-mock account | Basic connection passed. S3 listing returned zero buckets. One-month Cost Explorer request returned 11 service records. VM listing returned zero, **with permission failures in 16 regions**. Saved inventory for this account was also empty. | Connection and billing reads work for this account. VM inventory is **not verified**: empty results are not evidence of an empty fleet. Non-empty bucket/resource normalization and actions still need acceptance. |
| GCP | Existing accounts are mock/demo | No real GCP credentials were available in the configured account records. Standard/Detailed BigQuery billing-export ingestion is implemented and fixture-verified. | Real connection/inventory/security/actions and a real billing-export acceptance remain unverified. |
| Azure | Existing accounts are mock/demo | No real Azure credentials were available in the configured account records. | Real connection/inventory/billing/security/actions remain unverified. |

AWS regional VM failures were classified from provider responses as permission denied: `ap-northeast-1`, `ap-northeast-2`, `ap-northeast-3`, `ap-south-1`, `ap-southeast-1`, `ca-central-1`, `eu-central-1`, `eu-north-1`, `eu-west-1`, `eu-west-2`, `eu-west-3`, `sa-east-1`, `us-east-1`, `us-east-2`, `us-west-1`, `us-west-2`.

The AWS basic probe calls `DescribeRegions`; VM discovery separately calls `DescribeInstances`. The connected identity needs effective `ec2:DescribeInstances` permission in the intended regions. An explicit deny, permissions boundary, session policy or organization SCP can still prevent access. The check did not identify which particular policy produced the denial. An authorized AWS administrator must resolve that configuration; no access policy was changed during this task.

## Fixed in this batch

- Added per-account collection health, separate from the basic connection badge. API and Settings show complete/partial/failed collection, the check time and safe explanations. Credential rotation invalidates old collection evidence. Legacy accounts show that collection has not yet been checked until the next sync.
- Partial AWS region or GCP zone listings can no longer make the sync sweep delete omitted VM records and their schedules. Complete empty listings can still remove resources that actually disappeared.
- A plan-limited scan retains prior records; capacity for retained IDs is reserved before adding new IDs. A lower plan does not silently delete the previous inventory.
- AWS S3 inventory follows continuation pages; unknown bucket location is no longer invented as `us-east-1`. Legacy `EU` bucket locations normalize to `eu-west-1`.
- AWS Cost Explorer follows continuation pages, combines split service rows, rejects repeated tokens, and uses the requested calendar-month window including the current partial month. Cost Explorer's exclusive end means today's incomplete usage is not included. These request contracts follow [S3 ListBuckets](https://docs.aws.amazon.com/AmazonS3/latest/API/API_ListBuckets.html) and [GetCostAndUsage](https://docs.aws.amazon.com/aws-cost-management/latest/APIReference/API_GetCostAndUsage.html).
- Disabled/failed AWS billing, GCP billing-export configuration or query failures, and Azure billing gaps now produce collection warnings. Missing records are not presented as proof of zero spend in Settings or the billing empty state.
- Azure discards a month that hit its row cap, contains uninterpretable rows, or mixes currencies for the same service. Incomplete totals do not replace stored full-month observations. Complete months can still be collected. This does not solve cross-service/cross-account currency conversion.
- Billing failures continue to allow inventory sync, preserve old cost records and suppress that sync's cost alert/anomaly evaluation when its billing evidence is missing or incomplete.
- Unmeasured live storage usage is now `null`, displayed as **Not measured**. Previously stored placeholder zeros refresh on the next successful storage sync; no bulk production migration was run.
- A duplicate in-progress manual sync returns a conflict instead of a false successful zero-resource response.
- Public SaaS documentation, Settings connection-test wording and billing notices explain the actual scope. Settings no longer falsely says Panoptes only ever uses read-only access; optional write actions need their corresponding permissions.

## Verification

- Full regression suite: **1,150 tests across 76 files passed**.
- TypeScript check and ESLint for changed source passed.
- Real-provider acceptance was read-only and limited to the AWS results above. SDK regression tests remain mocked; they do not certify GCP or Azure accounts.
- Isolated local MongoDB tests verify partial-scan retention of an existing VM and schedule, later removal after a complete empty scan, and persistence of unknown storage size as null.
- Authenticated HTTP and browser acceptance passed: safe account serialization, desktop/mobile collection details without page overflow, Not measured storage, truthful empty billing and updated customer documentation. No uncaught browser JavaScript errors were observed. See [runtime results](cloud-evidence-2026-10-27/runtime.txt), [desktop](cloud-evidence-2026-10-27/settings-desktop.png), [mobile](cloud-evidence-2026-10-27/settings-mobile.png), and [test summary](cloud-evidence-2026-10-27/verification.txt). All temporary test fixtures were removed from the isolated local database after the run.
- No production build, deployment, CLI publication or cloud-write acceptance is claimed by this batch. The previous security batch's build evidence remains separate.

## Customer steps after these changes are released

1. Open **Settings → Connected cloud accounts**. A green connection badge only describes the basic probe.
2. For the current AWS identity, ask the AWS administrator to permit VM reads in the intended regions, accounting for explicit denies and organization restrictions. Enter rotated credentials only through Panoptes' connection/re-authentication form if a replacement is needed.
3. Select **Sync now**, then inspect **View collection details**. Check which collection failed and compare a known resource's ID and region with the provider console. Retained records from an incomplete scan may be stale.
4. Connect actual GCP and Azure test accounts through Settings to complete their acceptance. Do not paste secret keys into chat or documentation.
5. Compare billing currency, period and scope independently. GCP actual spend requires a configured BigQuery Standard or Detailed export; a billing account ID alone is not enough. The provider bill remains authoritative.
6. Verify security checks and any intended cloud write separately, in an explicitly authorized test environment. Collection health does not certify those workflows.

## Next gaps, in order

1. Correct AWS read permissions and repeat inventory acceptance against a known VM; add real GCP/Azure acceptance accounts. Confirm known resources, pagination and stale-resource removal using provider-console observations.
2. Persist security scan coverage and prevent unreadable checks from falsely resolving existing findings. Current selected security checks can still skip permission failures.
3. Validate the implemented GCP billing-export importer with a real read-only account. Confirm currency, period, project scope, credits, charts, alerts, exports and forecasts against the provider bill.
4. Improve durable sync/execution coordination across processes. The existing sync guard is process-local; this batch does not establish cross-worker atomicity, reconciliation or recovery.
5. Continue the approval policy/recovery, Kubernetes boundaries, customer feature UI and lifecycle work listed in [the security checkpoint](SECURITY_FIXES_2026-10-27.md).

No claim that all clouds or the product are 100% complete is supported by these findings.
