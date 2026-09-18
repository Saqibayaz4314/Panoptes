# Local Setup Guide

## Prerequisites

- Node.js 20+
- MongoDB (local or Atlas)
- Git

## 1. Clone and Install

```bash
git clone <repo-url>
cd Panoptes
npm install
```

## 2. Environment Variables

Copy the example file and fill in the values:

```bash
cp .env.example .env.local
```

### Required Variables

| Variable | Description | Example |
|----------|-------------|---------|
| `MONGODB_URI` | MongoDB connection string | `mongodb://localhost:27017/panoptes` |
| `NEXTAUTH_URL` | Full app URL (must match browser URL) | `http://localhost:3000` |
| `NEXTAUTH_SECRET` | Random 32+ char secret | `openssl rand -base64 32` |
| `ENCRYPTION_KEY` | 64-char hex key for AES-256-GCM | `openssl rand -hex 32` |
| `NEXT_PUBLIC_APP_URL` | Same as NEXTAUTH_URL | `http://localhost:3000` |

### Optional Variables

| Variable | Description |
|----------|-------------|
| `OPENAI_API_KEY` | Enables AI Copilot |
| `GOOGLE_CLIENT_ID` | Google OAuth login |
| `GOOGLE_CLIENT_SECRET` | Google OAuth login |
| `SMTP_HOST` | Email notifications |
| `SMTP_PORT` | Email port (default: 587) |
| `SMTP_USER` | Email username |
| `SMTP_PASS` | Email password |
| `SMTP_FROM` | Sender address |

## 3. Generate Required Secrets

```bash
# NEXTAUTH_SECRET
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"

# ENCRYPTION_KEY
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

## 4. Seed Demo Data (Optional)

```bash
npm run seed
```

This creates a demo organization with mock cloud data so you can explore the UI without real cloud credentials.

## 5. Run Development Server

```bash
npm run dev
```

Open http://localhost:3000

**Default demo credentials (after seeding):**
- Email: `admin@demo.local`
- Password: `demo1234`

## 6. Run Tests

```bash
npm test
```

Expected: all 355+ tests pass.

## 7. Type Check

```bash
npm run typecheck
```

Expected: zero errors.

## 8. Lint

```bash
npm run lint
```

## Cloud Account Connection

To connect real cloud accounts, you need provider-specific credentials:

### AWS
- IAM Role with Cross-Account Trust Policy
- Read-only permissions: `ReadOnlyAccess` managed policy
- Note the Role ARN and External ID

### Azure
- App Registration in Azure AD
- Client ID, Client Secret, Tenant ID, Subscription ID
- Reader role on the subscription

### GCP
- Service Account with Viewer role
- Download the JSON key file
- Enable: Compute Engine API, Cloud Storage API, Cloud Billing API

## Database Migrations

If upgrading from an older version:

```bash
# Add organizations to existing users
npm run migrate-add-organizations

# Add database indexes for resources
npm run migrate-resource-indexes
```

## Production Notes

- Set `NEXTAUTH_URL` to your `https://` production URL
- Use a secrets manager for `ENCRYPTION_KEY` in production
- Configure Nginx/reverse proxy to set `X-Forwarded-For` correctly
- See `nginx.conf.example` for the recommended proxy configuration
