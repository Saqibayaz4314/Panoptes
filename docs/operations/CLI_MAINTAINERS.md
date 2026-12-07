# CLI maintainer notes — internal

This file is for the Panoptes team. Keep repository/local-server instructions out of the public `/docs` guide and the npm package README.

## Local development

From the application repository, after installing dependencies:

```powershell
npm run cli:build
npm run cli -- login --server http://127.0.0.1:3107
npm run cli -- whoami
npm run cli -- vm list
npm run cli -- --help
npm run cli:test
```

Use the isolated local test server/database for development, not production credentials. Node.js 22+ is required by the CLI.

## Packaging

Build/test before preparing a package. The CLI manifest includes only `dist` and `README.md` in its `files` allowlist; keep this internal guide outside that package. Use `npm pack --dry-run` from `packages/cli` to inspect the final contents, and inspect the built client for embedded secrets before publishing. The application root remains private.

Publishing is a separate release step. Do not infer a public release from a changed local version number or successful build.

## Release evidence — 27 October 2026

The public registry returned **panoptes-cli 0.1.1**, homepage `https://www.panoptes.software`, Node `>=22`, license `UNLICENSED`, and `pnpt`/`panoptes` executable aliases. Its tarball was inspected without executing package code. The local manifest is **0.2.0** with uncommitted work adding three token-based providers (DigitalOcean/Hetzner/Linode) and the api-keys/ip-allowlist/promo-links/passkeys command groups; none of this is published.

The published package includes approval list/request/approve/reject/execute and Kubernetes deployment list/scale. It does **not** include the newly added dry-run, rollout, PDF/scheduled/shared reports, organization or session command groups. Public docs now avoid presenting those newer commands as available in the installed public client.

Registry metadata: <https://registry.npmjs.org/panoptes-cli/latest>. Package page: <https://www.npmjs.com/package/panoptes-cli>.

The customer-facing README changes here will reach npm only with a separately published release. No publication was performed during this documentation correction.
