# Panoptes CLI

The optional terminal client for your [Panoptes](https://panoptes.software) workspace. Use your existing account to inspect supported cloud resources, costs and security findings, and perform actions permitted by your plan and team role.

The web dashboard works without installing this client. The CLI connects to the hosted Panoptes service; customers do not need application source code or a local server.

## Install and sign in

Requires Node.js 22 or newer and npm. Check the version and owner before installing the [panoptes-cli package](https://www.npmjs.com/package/panoptes-cli):

```sh
npm install -g panoptes-cli
pnpt -v
pnpt login
pnpt whoami
pnpt status
```

`pnpt login` asks for your Panoptes email and password; password input is hidden and the password is not saved. The default service is `https://www.panoptes.software`. If already signed in, run `pnpt logout` before switching accounts. `panoptes` is an alias for `pnpt`.

Google-only accounts cannot use this password-based CLI sign-in. Use the web dashboard for those accounts. Browser/device sign-in is not yet available in this client.

## Local server

Run these commands against a trusted, running development instance. A profile stores the server address. Session files live under the CLI configuration directory. Keep it private and use PANOPTES_CONFIG_DIR to isolate test runs.

~~~sh
pnpt profile set local --server http://127.0.0.1:3000
pnpt status --profile local
pnpt login --profile local
pnpt whoami --profile local
~~~

Server precedence is --server, PANOPTES_SERVER, selected profile, then hosted default. HTTP works only on loopback. The offline demo has no login API.

## Read-only commands

```sh
pnpt overview
pnpt vm list
pnpt aws vm list --region us-east-1
pnpt azure vm list
pnpt gcp vm list
pnpt digitalocean vm list
pnpt hetzner vm list
pnpt linode vm list
pnpt security findings --severity critical
pnpt approvals list
pnpt k8s deployments list CLUSTER_ID
```

Resource and cluster IDs are Panoptes IDs from list output, not cloud display names. Check the active account and workspace before taking an action.

## Help and changes

```sh
pnpt --help
pnpt aws vm --help
pnpt vm stop --help
pnpt approvals request --help
pnpt approvals execute --help
```

The installed version's help is the source of truth for supported commands and flags. New beta workflows may require a newer client release and corresponding service access. CLI access does not bypass subscription limits, team roles, approval requirements or enabled two-factor authentication.

Writes require confirmation where supported. Inspect the target and intended effect first. A timeout can occur after a provider accepts a change: check the dashboard and audit log before retrying. The CLI does not automatically retry writes.

The client does not create missing product capabilities such as S3 object management, pod shells or enterprise SSO. For current feature limits, see the [Panoptes user guide](https://panoptes.software/docs).

## Session security

```sh
pnpt logout
```

The client creates its own sign-in session and does not import browser cookies. Treat session files as credentials; do not share them. Windows sessions use current-user DPAPI encryption. Linux/macOS session files use owner-only permissions rather than an OS keychain.

Session expiry and revocation follow the selected service. On the current service implementation, changing/resetting a password or signing out everywhere invalidates older sessions too. Older deployed versions may differ. Contact support if you need help revoking an account's access.

## Troubleshooting

- **Authentication required:** sign in again. Google-only accounts should use the dashboard.
- **Plan or permission denied:** check Plans and ask the workspace owner/admin about your role.
- **Two-factor code rejected:** wait for a fresh authenticator code; codes are single-use.
- **Unknown command:** check `pnpt -v` and `pnpt --help`, then check whether an official update is available.
- **Timeout during a change:** inspect the action's status before submitting another request.

For assistance, email [panoptes.cloud@gmail.com](mailto:panoptes.cloud@gmail.com) with the CLI version, command, time and sanitized error. Never send passwords, session files, cloud credentials or kubeconfigs.

## License

The source in this checkout is licensed under the [Apache License 2.0](LICENSE). See [NOTICE](NOTICE) for attribution. The earlier npm archive for 0.2.0 carried UNLICENSED metadata.
