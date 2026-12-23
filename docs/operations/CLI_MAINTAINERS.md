# CLI maintainer notes

Use Node 22 and run npm ci at the application root. CLI contract tests check the server routes in this checkout. Use a disposable local database and explicit loopback profiles.

~~~sh
npm run cli:test
npm run cli -- status --server http://127.0.0.1:3000
cd packages/cli
npm pack --dry-run
~~~

On 24 December 2026 the maintainer confirmed npm version 0.2.1 with Apache-2.0 metadata. This version includes LICENSE and NOTICE. Version 0.2.0 was published with UNLICENSED metadata. The compiled JavaScript is identical between the two local archives.

Review the archive for the manifest, compiled JavaScript, README, changelog and both legal files. Verify both aliases in an isolated installation. The root package stays private to prevent accidental application publication to npm. Publish only with separate approval and check the latest tag after processing.
