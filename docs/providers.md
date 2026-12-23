# Provider capabilities

This matrix describes the existing adapters and routes. It is a development reference, not a live interoperability certification. Effective access depends on account permissions, region, plan and organization role. Start with read access and synthetic fixtures. Never submit keys or cluster files with an issue.

| Platform / Source | Auth Method | Inventory | Spend / Billing | Security Posture | Operations & Remediation |
|---|---|---|---|---|---|
| **AWS** | Access Key + Secret Key *(Role ARN not yet implemented)* | EC2 VMs, S3 buckets (all regions) | Cost Explorer (monthly) | Open ports (`22, 3389, 3306, 1433`), public S3, root/IAM user MFA, unencrypted EBS, S3 logging & versioning | Start, Stop, Restart, Resize VM, Block S3 public access, Revoke SG rule, Auto-stop schedules |
| **Google Cloud (GCP)** | Service Account JSON | Compute Engine VMs, GCS buckets | BigQuery Billing Export (optional; net of credits) | Firewall open ports, public GCS buckets, GCS logging & versioning | Start, Stop, Restart, Resize VM, Block bucket public access, Auto-stop schedules |
| **Azure** | Service Principal (`tenantId`, `clientId`, `clientSecret`, `subscriptionId`) | ARM VMs, Storage Accounts | Consumption `usageDetails` *(scope-dependent)* | NSG open ports, public storage containers, HTTPS-only transport enforcement | Start, Stop (deallocate), Restart, Resize VM, Block public access, Revoke NSG rule, Auto-stop schedules |
| **DigitalOcean** | Scoped / Personal API Token | Droplets, Block Volumes | Monthly invoices | — | Start, Stop, Restart, Resize Droplet, Auto-stop schedules |
| **Hetzner Cloud** | Read/Write API Token | Servers, Volumes | *Unavailable (Hetzner exposes no billing API)* | — | Start, Stop, Restart, Resize Server, Auto-stop schedules |
| **Linode (Akamai)** | Personal API Token | Linode Instances, Volumes | Monthly invoice line items | — | Start, Stop, Restart, Resize Linode, Auto-stop schedules |
| **Kubernetes** | Validated `kubeconfig` (EKS, GKE, AKS, self-managed) | Nodes, Pods, Namespaces, Deployments, Events | — | Strict `kubeconfig` validation (512 KB cap, no YAML aliases, no `exec`/`auth-provider`/file paths, TLS verify required) | Metrics Server CPU/RAM (if installed), Pod logs tail, Pod restart/delete, Deployment scale, Rollout history, Rollback & Restart |
| **Terraform / OpenTofu** | Uploaded `.tfstate` v4 JSON (up to 5 MB) | Managed `vm` & `storage` state entries | — | Prototype-pollution guard + pre-storage secret-leak scan (`AWS`, `GCP`, `Azure`, `Stripe`, `Slack`, private keys) | Compare state vs cached cloud snapshot (`unmanaged`, `missing_in_cloud`, `attribute_mismatch` on `instanceType`, `region`, `status`) |

## Troubleshooting by integration

- AWS inventory and Cost Explorer need separate permissions. A successful VM listing does not establish billing access.
- GCP inventory can work without a billing export. Check the [BigQuery setup](operations/GCP_BILLING_SETUP.md) when costs are missing.
- Azure consumption depends on subscription scope. Confirm the service principal can read the selected subscription.
- DigitalOcean and Linode report invoice data. Check the billing period before comparing it with current inventory.
- Treat unavailable Hetzner billing as unknown, never as zero.
- Kubernetes metrics depend on Metrics Server. Reject unsupported kubeconfig auth plugins instead of enabling execution. Pod logs may contain private data.

See [provider dispatch](../src/lib/providers/index.ts) and [cluster code](../src/lib/k8s).
