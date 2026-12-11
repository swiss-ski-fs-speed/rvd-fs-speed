# 0001 – Host on GitHub Pages like the Alpine dossier

## Context

The Swiss-Ski default for long-lived tools with data access is Google Cloud / Firebase Hosting.
The Race Venue Dossier for Alpine (race-venue-dossier/rvd) already runs on GitHub Pages with a
GitHub Action that syncs monday and FIS every 15 minutes. FS Speed needs the same app with its own data.

## Decision

Host the FS Speed dossier on GitHub Pages in the organisation swiss-ski-fs-speed, built from the
Alpine page (pinned commit in `upstream.json`) plus `scripts/patch-page.mjs`.
All data files are encrypted with AES-256-GCM (key derived from the page password via PBKDF2,
600 000 iterations); decryption happens only in the browser. Secrets live in GitHub Actions secrets.

## Alternatives

- Firebase Hosting on GCP: house default, but would fork the Alpine pipeline and need its own
  sync service; no shared improvements with the Alpine page.
- Own copy of the Alpine source: harder to keep in sync than a patch on a pinned upstream commit.

## Consequences

- The repository must be public for GitHub Pages on the free plan; only encrypted data and public FIS
  calendar data are committed.
- One shared team password (no personal logins yet). Changing it requires re-encrypting (see README).
- Alpine updates are taken over by changing the SHA in `upstream.json`; failing patch rules stop the build.
