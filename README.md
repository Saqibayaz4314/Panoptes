<img src="public/logo-mark.png" alt="Panoptes" width="56">

# Panoptes

![Node.js 22](docs/node.svg)

**Community preview · [Apache License 2.0](LICENSE)**

Panoptes brings cloud inventory, spend and approval requests into one workspace. Operators can trace a cost alert to the affected account, inspect the latest synchronized resources and review proposed actions before changing infrastructure.

[Website](https://panoptes-rho.vercel.app) · [Setup and self-hosting](docs/community.md) · [CLI](packages/cli/README.md) · [API](docs/api.md) · [Release checklist](docs/beta.md)

## Try it offline

With Node.js 22, run the following from the repository root.

~~~sh
npm run demo
~~~

Open [the local demo](http://127.0.0.1:4173) and expand Juniper Labs to compare two synthetic workspaces. Stop with Ctrl+C. You can also open [the standalone page](demo/index.html) directly. It uses no database, credentials or provider connections. Its read-only data resets on reload.

## Dashboard preview

![Panoptes overview with sample spend, resource counts and alerts](public/landing/overview-dark.webp)

The screenshot shows a synthetic workspace in the full application. The offline demo above is a smaller, read-only walkthrough.

## What works in the full application

- Search synchronized VMs and storage across AWS, Azure, GCP, DigitalOcean, Hetzner and Linode. [Provider coverage](docs/providers.md) varies for billing and remediation.
- Inspect Kubernetes workloads, review cluster events and compare uploaded infrastructure state with inventory.
- Review cost anomalies, security findings, scheduled operations, approvals and audit events. Check freshness before acting on a snapshot.

Next.js serves the React dashboard and API. The CLI uses the same HTTP routes. Mongoose stores organization data in MongoDB. A persistent Node process schedules synchronization. See [architecture and limitations](docs/community.md#architecture).

## Source and hosted services

The project license covers Panoptes source code, including the CLI, dashboard, subscription logic and commercial modules. Operating a hosted instance requires separate infrastructure and service credentials. The application retains plan checks and can make real changes. Use the offline demo for a read-only walkthrough.

## Local development

Use a clean checkout with Node.js 22, npm and a disposable local MongoDB 7 instance.

~~~sh
npm ci
npm run setup:local
npm run dev
~~~

Open [localhost](http://localhost:3000). For Docker, generate the environment once with the same setup command and run `docker compose up --build` instead of starting MongoDB and Next separately. See [configuration, verification and cleanup](docs/community.md).

## CLI

~~~sh
npm run cli:build
npm run cli -- --help
npm run cli -- status --server http://127.0.0.1:3000
~~~

Install the published [panoptes-cli 0.2.1](https://www.npmjs.com/package/panoptes-cli/v/0.2.1) with `npm install -g panoptes-cli@0.2.1`. Both `pnpt` and `panoptes` default to the hosted service. See [local profiles and sign-in](packages/cli/README.md) before using credentials.

## Project status

Run `npm test`, `npm run cli:test` and `npm run test:local` for the application, client and offline checks. See the [roadmap](ROADMAP.md), [changes](CHANGELOG.md), [contribution guide](CONTRIBUTING.md), [support](SUPPORT.md) and [security policy](SECURITY.md).

Panoptes source is licensed under the [Apache License 2.0](LICENSE). See [NOTICE](NOTICE) for attribution. Third-party components retain their own terms. See the [dependency inventory](THIRD_PARTY_NOTICES.md).
