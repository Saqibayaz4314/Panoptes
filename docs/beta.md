# Community beta release candidate

Proposed app tag v0.1.0-beta.1, subject to upstream tag verification. This is a draft. The app manifest remains 0.1.0 and the CLI has an independent version.

## Release notes

- Before upgrading, set PROMO_LINK_ADMIN_EMAILS for owners who manage promo links. Unconfigured deployments now deny promo management.

Explore synthetic organizations and costs offline, generate local settings without overwriting existing keys, and inspect service health through a local CLI profile. The full server still contains commercial modules. The demo is read-only and separate from the authenticated dashboard.

Use [installation instructions](community.md) with Node 22 and MongoDB 7. The published CLI 0.2.1 includes Apache-2.0 metadata. Test login, inventory and approvals against a disposable candidate server. For upgrades, back up the database and keys, preserve environment overrides, review the loopback port change and rebuild. No schema migration was added in this change. Roll back the image and matching configuration together.

## Maintainer checklist

- [x] Apply Apache 2.0 to first-party source including commercial modules with owner approval.
- [ ] Confirm private disclosure channel and third-party notices. Review current files and history before changing visibility.
- [ ] Check upstream tags, npm owners, registry metadata, CLI compatibility and exact archive file list.
- [ ] Run clean checks from [verification](community.md#verification) on Linux and Windows. Record versions, results and commit in release notes.
- [ ] Start a fresh Compose stack, check health and registration, exercise synthetic login and inventory, restart and confirm persistence.
- [ ] Verify all public links and synthetic screenshots. Resolve blocking dependency findings.
- [ ] Obtain explicit approval before tagging, publishing or deploying. Keep CLI publication separate.

## Suggested repository listing

Multi-cloud inventory, cost visibility and Kubernetes operations with organization-scoped approvals and a Node.js CLI.

Topics include multicloud, kubernetes, finops, nextjs, typescript, mongodb and cli.

## Beginner issue drafts

1. **Check demo accessibility with keyboard navigation.** Verify both workspace summaries toggle with Space and Enter. Document focus order and add visible focus styling where necessary.
2. **Test CLI help on narrow terminals.** Capture 80-column output with color disabled. Add a fixture for long provider commands and keep examples readable.
3. **Add a health response fixture to the API guide.** Generate synthetic healthy and degraded JSON from the health contract. Check field names against the handler and avoid operational details.
