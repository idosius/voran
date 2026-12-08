# 8. Build and release

Date: 2026-12-08. Status: accepted. Files: `build.mjs`, `scripts/amo-signed.mjs`.

## Build

- Release builds are minified and carry no sourcemaps: they would ship inside the zip.
- Firefox runs the background script as an event page and needs an add-on ID. Signed self-hosted installs check an update file written by the release workflow.
- Firefox minimum version is ESR 140, the first that knows `data_collection_permissions`. Selected page text is sent to the chosen provider, which that key declares. The Android minimum (142) only silences `web-ext lint`: Voran does not support Android, which has no context menus.

## AMO signing (`scripts/amo-signed.mjs`)

- `web-ext sign` fails when the version was uploaded before, for example by a release run that timed out waiting for approval. The release workflow runs this script first: it waits for AMO to sign that version and downloads the file.
- Only a re-run (`GITHUB_RUN_ATTEMPT` above 1) picks up a version AMO already has: a re-run builds the same commit, while a new push that keeps the version would ship an XPI built from older code.
- Exit codes: 0 signed file downloaded; 64 AMO has no such version (upload it with `web-ext sign`); 65 the version is from an earlier commit (AMO never takes a version number twice, so only a version bump can release this commit); 1 AMO rejected it, the wait timed out or a request failed. 64 and 65 are above the codes Node itself exits with (1 to 14), so a crash never reads as one of them.
- AMO accepts JWTs that expire at most 5 minutes after they are issued.
- Usage: `node scripts/amo-signed.mjs <extension dir> <destination .xpi> <timeout seconds>`, with `AMO_JWT_ISSUER` and `AMO_JWT_SECRET` set.
