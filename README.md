# Race Venue Dossier · FS Speed

Internal overview for Swiss-Ski FEA, Freestyle Speed (Snowboard Cross, Ski Cross, Snowboard Alpine).
Same app as the Alpine dossier ([race-venue-dossier/rvd](https://github.com/race-venue-dossier/rvd)), with its own data.
All data in this repository is encrypted; the page only opens with the password.

Page: https://swiss-ski-fs-speed.github.io/rvd-fs-speed/

## Sources

| Source | What appears on the page |
| --- | --- |
| FIS calendar (SB: SBX, PGS, PSL · FS: SX) | Events, races, start times, cancellations, SUI results on race days |
| monday «RVD Sync FS Speed» | Files, links, videos, notes, athletes at start per event |
| monday «RVD Sync FS Speed», group «Allgemein (alle Events)» | Documents for every event of the area in column «Sportart» (SBX / SX / SBA, empty = all) |
| monday «Sport Science Support» (Sport = Freestyle, items «WC/WM SX …», «WC SBA …», «WC SBX …») | FEA staff on site / Command Center |
| monday doc «Gegenhangkamera», sections «# Venues …» (not the alpine «# Venues») | Camera positions on the event page, matched by venue name |

## Setup (once)

1. **Secrets** (Settings → Secrets and variables → Actions):
   - `RVD_PASS` – page password. `key.json` is created from it on the first sync run.
   - `MONDAY_TOKEN` – monday API token (needs read access to the boards and the doc above).
2. **Pages** (Settings → Pages): Deploy from branch `main`, folder `/ (root)`.
3. **Actions** → «Seite bauen» → Run workflow (builds `index.html`), then «monday-Sync» → Run workflow.

Changing the password: replace `RVD_PASS`, delete `key.json` and `data/core.sha`, run «monday-Sync».
Previously synced files in `monasset/` must then be deleted too (they were encrypted with the old key).

## How it is built

- `.github/workflows/build-page.yml` fetches the Alpine page at the commit in `upstream.json` and applies
  `scripts/patch-page.mjs`. To take over Alpine improvements, change the SHA. If a patch rule no longer matches,
  the build stops and the current page stays as it is.
- `.github/workflows/monday-sync.yml` runs every 15 minutes: `scripts/build-core.mjs` (key, events from the FIS
  calendar), `scripts/sync-monday.mjs` (monday, FIS, doc) and commits `data/`, `monasset/`.
- Test the FIS parser without saving: Actions → monday-Sync → Run workflow with `fis_test` = `cal`.
