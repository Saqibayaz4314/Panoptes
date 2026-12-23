# Working in Panoptes

Next.js App Router handlers live in src/app/api. Check src/lib/session, roles, orgCache and src/models before changing access or resource scope. Providers are selected in src/lib/providers/index.ts. Keep Kubernetes validation separate. Background work starts via src/instrumentation.ts. The Node CLI uses packages/cli/src/commands.ts and a separate compiler.

Use Node 22 and npm ci at the root. Run npm run lint, npm run typecheck, npm test, npm run test:local, npm run cli:test, npm run docs:check and npm run build. CLI tests compile first. Keep Next build and type checks sequential. Use disposable local configuration and synthetic fixtures. Never connect production accounts, run migrations, seed shared data, deploy or publish during checks. Preserve local edits. Keep billing, admin, evidence and identity material out of release artifacts pending owner review.
