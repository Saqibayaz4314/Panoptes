# Contributing to Panoptes

Start with the [offline demo and setup](docs/community.md). Discuss scope before large changes. Read the [Apache License 2.0](LICENSE), including section 5, before submitting a contribution. Only submit work you have the right to contribute.

1. Branch from the current default branch with a short name such as feat/cli-status, fix/resource-filter or docs/local-setup.
2. Keep TypeScript strict and use the surrounding style. Validate inputs at the route boundary. Preserve organization filters, authorization checks and audit events. Use the adapter registry for cloud behavior.
3. Write a regression test with synthetic data. Include a denied case for permissions and an unrelated organization for queries. Keep cloud and billing traffic mocked.
4. Run the [verification commands](docs/community.md#verification). Update CLI help, examples, API notes and the changelog as applicable.
5. Use a focused commit subject such as “fix(cli) reject invalid profile URLs”. Include rationale, verification results, skipped checks, compatibility and rollback notes in the PR. Attach only synthetic screenshots.

Never include credentials, production exports or account details. Follow the [code of conduct](CODE_OF_CONDUCT.md) and [private reporting guidance](SECURITY.md).
