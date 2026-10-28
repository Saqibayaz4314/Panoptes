# Google Cloud actual billing — setup and implementation status

Implemented 27 October 2026 in the current `D:/client/Panoptes` master working tree. This replaces the previous limitation that the GCP adapter always returned an empty cost list. The integration is implemented and can be exercised with fixtures. **Real GCP account acceptance is pending**, as requested by the founder; no GCP account/export is currently available. Local implementation does not imply production deployment.

## What Panoptes imports

Panoptes reads Google's **Standard usage cost** or **Detailed usage cost** BigQuery export and imports costs for the **connected project**, grouped by service and UTC usage month. The normal sync looks back six calendar months, including the current partial month.

Net cost includes the exported cost plus credits. Negative adjustments and zero net totals are retained. Non-USD rows use Google's exported `currency_conversion_rate`; the stored amount is USD. Source currencies, gross and credit amounts in USD, usage-month basis and latest source export timestamp are saved alongside each cost record. The formula follows Google's [export schema and conversion definition](https://docs.cloud.google.com/billing/docs/how-to/export-data-bigquery-tables/standard-usage).

This is exported usage cost, not a generated customer invoice or a promise of final invoice reconciliation. Usage-month totals may differ from invoice-month totals because of reporting delays and adjustments. Charges without an attributed project, such as some account-level charges, are excluded. Only history actually present in the export is available; enabling it today does not guarantee six months of backfill. FOCUS-format exports are not supported.

## Set up the Google side

1. Have your authorized cloud/billing administrator enable **Billing → Billing export → BigQuery export → Standard usage cost** or **Detailed usage cost**. Select the desired dataset and wait for the export table to receive data. Panoptes does not create the dataset or enable the export for you. Follow [Google's export setup instructions](https://docs.cloud.google.com/billing/docs/how-to/export-data-bigquery-setup).
2. Note the full table ID, `project.dataset.table`, and its dataset location, such as `US`, `EU` or `us-central1`. Copy the ID without SQL/backticks. Use one export table, not a wildcard combining Standard and Detailed exports.
3. Enable the BigQuery API on the query project. Give the service account used by Panoptes **BigQuery Data Viewer** (`roles/bigquery.dataViewer`) on the export dataset/table, and **BigQuery Job User** (`roles/bigquery.jobUser`) on the project that runs queries. The two projects may differ. The identity's existing Compute/Storage permissions are still needed for inventory.
4. Keep the service-account key private. Enter it only in Panoptes' connection form. Do not put it in this document, chat, issue trackers or source control.

BigQuery storage and query processing can incur charges on your Google account. Panoptes caps each query at **1 GiB maximum bytes billed**, limits its execution and result size, and uses cached query results when Google can reuse them. This is a per-query limit, not a monthly budget. Billing query jobs read the export; they do not modify source tables or infrastructure. Google documents query billing limits in [the BigQuery job configuration reference](https://docs.cloud.google.com/bigquery/docs/reference/rest/v2/Job).

## Configure Panoptes

Open **Settings → Connected cloud accounts → Connect account → GCP**. For an existing connection use **Re-auth**.

| Field | What to enter |
|---|---|
| Service account JSON | Full key JSON for the dedicated identity |
| Project ID | The project whose inventory and charges Panoptes should show; defaults to the key's `project_id` |
| Billing export table | Full Standard/Detailed export table ID: `project.dataset.table` |
| Billing export location | Exact dataset location, required with an export table |
| Billing query project ID | Optional project to run/bill the query in; defaults to the export table's project |
| Billing account ID | Optional billing-account filter; it does not replace export configuration |

Leave the export fields blank to connect inventory only. If you provide a table, location is required. Re-authentication replaces the credential configuration: re-enter the export fields to keep billing enabled. Connect each GCP project once per workspace to avoid duplicate account totals.

After saving, select **Sync now**. The connection probe verifies basic access; the sync verifies billing separately. Open **View collection details** in the account row, then **Cost analysis**. Compare the same project, UTC usage period, credits and USD basis with Google Billing. A label in the interface does not replace this first-account acceptance check.

## How errors behave

| Result | Behavior / next step |
|---|---|
| No export configured | Inventory remains usable; billing is marked unavailable with setup guidance |
| No rows for this project/window | No fabricated zero-cost record is saved; check project selection, export history and delivery delay |
| Permission denied | Check dataset/table Data Viewer, query-project Job User, API enablement and organization restrictions |
| Table/location not found | Correct the table ID and exact location |
| Query exceeds 1 GiB | The import fails safely and retains prior costs; contact support or use a compatible scoped/partitioned export view |
| Timeout, later-page failure, repeated page, over 10,000 aggregate rows or malformed currency/period data | The result is rejected as a whole; prior costs remain intact |
| Source export timestamp older than 72 hours | Costs can still import, but a freshness warning is shown; inactivity and delayed export can both cause this |

Every sync upserts by account/service/month, so repeated reads do not append duplicate charges. Corrections returned in later exports replace the previous grouped amount. Missing/failed exports do not erase old cost observations. Billing failures do not prevent inventory sync, and that sync does not evaluate cost alerts/anomalies as if failed billing were fresh. The existing system-wide currency behavior for other providers remains a separate review item.

## Validation and pitch wording

The importer has automated tests for configuration validation, SQL identifier injection, project/account parameter binding, credits, negative/zero costs, currency conversion evidence, month boundaries, pagination, timeout/cancellation, errors, query limits and previous-data retention. Local HTTP/browser tests exercise the form and stored billing presentation. Exact final test results are recorded with this batch's evidence.

The SQL text and BigQuery job contract have been reviewed against Google's documentation. Fixture/mocked-transport tests do **not** execute SQL in BigQuery, establish real IAM access or reconcile a real bill. These are the outstanding acceptance steps:

1. Connect an authorized GCP project with a populated Standard/Detailed export.
2. Run the query/sync and compare multiple services, one credited charge, the current partial month and a prior month against the same project/usage/FX basis.
3. Confirm denied-access, wrong-location and query-limit responses with that test account; restore the intended configuration.
4. Verify repeat syncs and a later exported adjustment do not duplicate amounts.

Accurate pitch wording now: **“Panoptes includes a GCP billing integration that imports project-level costs and credits from Google Cloud's BigQuery billing export. Real-account validation is the next acceptance step.”** Once a real account passes the checks above, update this statement and attach the evidence. Do not claim automatic whole-billing-account coverage, real-time billing or exact invoice matching.

Implementation: `src/lib/providers/gcpBillingConfig.ts`, `gcpBilling.ts`, GCP adapter, cloud connection form/validation, cost-source persistence and public `/docs`. SDK: `@google-cloud/bigquery` pinned to `9.5.0`.
