# 🔭 Panoptes — Unified Multi-Cloud Management Platform

> **"All-Seeing Cloud Intelligence"**  
> One dashboard to monitor, secure, and optimize your entire cloud infrastructure across AWS, Azure, and GCP.

---

## 🚀 What is Panoptes?

Panoptes is a **production-ready, multi-tenant SaaS platform** that gives engineering teams a single pane of glass across multiple cloud providers. Instead of switching between AWS Console, Azure Portal, and GCP Console — Panoptes unifies everything: resources, costs, security issues, Kubernetes clusters, and infrastructure drift in one coherent dashboard.

Built for **startups, DevOps engineers, and platform teams** who manage complex multi-cloud infrastructure and need real-time visibility without the $20,000/year price tag of enterprise tools.

---

## ✅ Current Features (Production-Ready)

### ☁️ Multi-Cloud Inventory
- Connect **AWS, Azure, and GCP** accounts from one place
- Unified inventory of **VMs, Storage Buckets, and Kubernetes clusters**
- Live VM controls: **Start, Stop, Restart** directly from dashboard
- **VM Schedules** — auto-stop VMs at specific times to save cost
- Real-time sync engine with background cron jobs

### 💰 Billing & Cost Intelligence
- Current month spend by provider with trend charts
- Per-service cost breakdown (EC2, S3, Lambda, etc.)
- **Cost Anomaly Detection** — ML baseline comparison, spike alerts
- **Budget Alerts** — set thresholds, get email notifications
- 6-month historical spend trend analysis
- Excel export of billing data (VIP-styled spreadsheets)

### 🛡️ Security Posture Management
- **Automated security scanning** across all connected accounts
- Detects: public S3 buckets, world-open ports, IAM misconfigurations
- Findings by severity: Critical, High, Medium, Low
- Acknowledge, resolve, and track findings over time
- **Slack alerts** — instant notification on new critical findings
- Excel export of security findings

### 🔄 IaC Drift Detection
- Upload **Terraform state files** and compare against live cloud
- Automatically detect when infrastructure deviates from code
- Drift findings with resource-level detail
- Excel export of drift report

### 🤖 AI Copilot (Google Gemini / Groq)
- Natural language cloud queries:
  - *"Which EC2 instances cost the most this month?"*
  - *"Show me all anomalies with over 50% spike"*
  - *"How much am I overspending on EC2?"*
- Context-aware: uses your real synced cloud data
- 10 queries/minute rate limiting

### ☸️ Kubernetes Management (Current)
- Connect **EKS (AWS), GKE (GCP), AKS (Azure)** clusters via kubeconfig
- View **Clusters, Nodes, Pods** in tabbed dashboard
- **Pod Logs** — view real-time logs directly from dashboard
- **Pod Restart** — restart pods without kubectl
- **Namespace Management** — list namespaces per cluster
- Deployment scaling API (backend ready)

### 🔔 Alerts & Notifications
- Budget threshold alerts with email
- **Slack Incoming Webhook** integration
- **Outbound Webhooks** with HMAC-SHA256 signing for any HTTP endpoint
- Real-time alert dashboard

### 🔐 Security & Auth
- Email/password authentication with NextAuth.js
- **TOTP 2FA** for destructive actions (cluster delete, account disconnect)
- **Team RBAC** — Admin and Viewer roles with invitation system
- **Audit Log** — immutable record of every action (CSV export)
- Rate limiting, CSRF protection, origin guards

### ⚙️ Settings & Management
- **Multi-tenant organizations** — each org gets isolated data
- Team invitations via email
- Profile management, password change
- Two-factor authentication setup
- Webhook endpoint management
- Slack integration management

### 📊 System & DevOps
- **Public Status Page** (`/status`) — real-time DB latency, uptime, memory
- **Health Check API** (`/api/health`) — for monitoring/uptime tools
- **Plans & Pricing page** — Free / Pro / Enterprise tier display
- SEO: sitemap.xml, robots.txt, Open Graph meta tags
- Custom 404 / 500 error pages
- Docker + docker-compose ready deployment

---

## 🚧 Planned Features — Kubernetes V2 (Next Phase)

The next major release extends the Kubernetes module with **5 powerful new capabilities**:

### 1. 📦 Deployment Management UI
> **Backend API already built — UI coming in V2**
- View all Deployments across namespaces
- Scale replicas up/down directly from dashboard
- See deployment status, desired vs available replicas
- Filter by namespace, cluster

### 2. 💻 Pod Terminal (Web Shell)
> **Access a shell inside any running container — no kubectl needed**
- Browser-based terminal using WebSockets
- Exec into any running pod container
- Full PTY support (colors, interactive programs)
- Access controls: only Admins can use terminal

### 3. 🗑️ Pod Management (Delete & Force Restart)
> **Manage pods directly from the Panoptes UI**
- Delete individual pods (with 2FA confirmation)
- Force restart pods
- Bulk pod operations across namespaces
- Confirmation dialogs with audit logging

### 4. 📈 CPU & Memory Usage Charts
> **Real-time resource utilization per node and cluster**
- Live CPU usage % per node (from Metrics Server)
- Memory usage and limits per node
- Historical usage trend charts (24h, 7d)
- Color-coded capacity warnings (>80% = orange, >90% = red)

### 5. 📋 Cluster Activity / Audit
> **K8s-specific event and activity feed**
- Kubernetes Events feed per cluster (Warnings, Normal)
- Track pod crashes, OOM kills, scheduling failures
- Filter by namespace and event type
- Timeline view of cluster activity

---

## 🏗️ Technical Architecture

```
Frontend:     Next.js 14 (App Router) + TypeScript + Tailwind CSS
Backend:      Next.js API Routes (Node.js serverless)
Database:     MongoDB (Mongoose ODM) — fully multi-tenant
Auth:         NextAuth.js (JWT sessions, TOTP 2FA)
AI:           Google Gemini / Groq API
Cloud SDKs:   AWS SDK v3, Azure SDK, GCP SDK
Email:        Nodemailer (HTML templates)
Deployment:   Vercel / Docker / docker-compose
```

### Key Architecture Principles
- **Multi-tenancy by design** — every query scoped by `organizationId`
- **Provider-agnostic** — add new cloud providers by implementing one interface
- **Security-first** — HMAC-signed webhooks, rate limiting, CSRF guards, audit logs
- **Background sync** — cron-based resource sync separate from API layer

---

## 📊 Project Scale

| Metric | Count |
|--------|-------|
| Lines of Code | ~39,000+ |
| Source Files | 251 |
| API Endpoints | 65+ |
| Database Models | 20 |
| React Components | 50+ |
| Dashboard Pages | 22 |

---

## 🎯 Target Market

- **Primary:** Tech startups and SMBs (50–500 employees) running multi-cloud infrastructure
- **Secondary:** DevOps engineers and platform teams at mid-size companies
- **Pakistani market:** 2,000+ tech companies with growing cloud adoption

### Competitive Advantage
| | Panoptes | Datadog | CloudHealth |
|---|---|---|---|
| Price | **$49/month** | $$$$ | $$$$ |
| Multi-cloud | ✅ | ✅ | ✅ |
| AI Copilot | ✅ | ❌ | ❌ |
| IaC Drift | ✅ | ❌ | ❌ |
| Open-source friendly | ✅ | ❌ | ❌ |

---

## 💼 Business Model

| Plan | Price | Features |
|------|-------|---------|
| **Free** | $0/month | 2 accounts, 50 resources, basic monitoring |
| **Pro** | $49/month | Unlimited accounts, AI, Slack, advanced features |
| **Enterprise** | Custom | SSO/SAML, SLA, on-prem, unlimited seats |

---

## 🚀 Getting Started

```bash
# Clone & install
git clone https://github.com/your-org/panoptes.git
cd panoptes
npm install

# Configure environment
cp .env.example .env.local
# Fill in: MONGODB_URI, NEXTAUTH_SECRET, AWS/Azure/GCP keys, GROQ_API_KEY

# Run development server
npm run dev
```

Visit `http://localhost:3000`

---

## 📁 Project Structure

```
src/
├── app/
│   ├── (dashboard)/     # All authenticated pages
│   │   ├── billing/     # Cost & billing dashboard
│   │   ├── kubernetes/  # K8s cluster management
│   │   ├── security/    # Security posture
│   │   ├── iac-drift/   # Terraform drift detection
│   │   ├── settings/    # User & org settings
│   │   └── ...
│   ├── api/             # 65+ REST API endpoints
│   └── status/          # Public status page
├── components/          # 50+ React components
├── lib/
│   ├── providers/       # AWS, Azure, GCP adapters
│   ├── ai/              # Gemini/Groq AI client
│   ├── k8s/             # Kubernetes provider
│   └── sync/            # Background sync engine
└── models/              # 20 MongoDB models
```

---

*Panoptes — Making cloud infrastructure visible, simple, and affordable.*
