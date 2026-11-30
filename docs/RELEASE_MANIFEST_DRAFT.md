# Release Manifest Draft (Gate 1)

**Status:** standalone generator implemented. **Not wired into CI/release. Not a release certification.**
**Purpose:** close the ROADMAP Gate 1 gap by defining a dedicated release manifest artifact/file.

## Goal

For each release/tag candidate, produce a machine-readable manifest capturing:

- `schemaVersion`
- `packageVersion`
- `gitCommit`
- `gitTag` (if any)
- `buildDateUtc`
- `nodeVersion`
- `platform` / CI runner info
- `buildCommand` (e.g. `npm run build`)
- `artifact.path`
- `artifact.sha256`
- `indexCopyMatchesArtifact` (boolean)
- `fenSuites[]`: path + sha256 (at minimum `bench/fens/openings.epd`, include any gate/eval suites used)
- `parameters`: canonical engine default parameter snapshot/hash (or path+sha256 to exported params file)
- `tests`: commands run + pass/fail summary + log/artifact refs
- `notes`: explicit "No Elo gain claim / no accepted external anchor" where applicable

## Proposed format

- `release/release-manifest.v<version>.json` (committed or attached to release artifact)
- Optional human-readable companion: `release/release-manifest.v<version>.md`

## Minimal JSON shape (example)

```json
{
  "schemaVersion": 1,
  "packageVersion": "3.0.17",
  "gitCommit": "<sha>",
  "gitTag": "v3.0.17",
  "buildDateUtc": "2026-11-27T00:00:00Z",
  "nodeVersion": "v20.x",
  "platform": "ubuntu-latest",
  "buildCommand": "npm run build",
  "artifact": {
    "path": "src/subit_chess_v3.0.17.html",
    "sha256": "<sha256>"
  },
  "indexCopyMatchesArtifact": true,
  "fenSuites": [
    { "path": "bench/fens/openings.epd", "sha256": "<sha256>" }
  ],
  "parameters": {
    "path": "results/params.defaults.v3.0.17.json",
    "sha256": "<sha256>"
  },
  "tests": {
    "test:engine": "pass",
    "test:app": "pass"
  },
  "notes": [
    "Not a release certification.",
    "No Elo gain claim without accepted external anchor."
  ]
}
```

## Implemented standalone (2026-11-29)

- Generator: `release/release_manifest.mjs`.
- Guardrail test: `tests/release.manifest.mjs` (standalone, **not** in `test:engine`/`test`).
- npm scripts: `npm run manifest:release`, `npm run test:manifest`.
- Output: gitignored `results/release-manifest.v<version>.json`; never committed or force-added.
- The generator records `packageVersion`, HEAD/tag, UTC timestamp, Node/platform, artifact path+SHA256, `index.html` copy comparison, all `CHECKSUMS` FEN suites, canonical default-parameter hash, declared test commands with explicit `not-recorded-by-generator` status, and non-certification/no-Elo notes.
- Verified on HEAD: `notCertification=true`, `noStrengthClaim=true`, `externalAnchorAccepted=false`, `indexCopyMatchesArtifact=true`, `fenSuites=3`, `checksumsMatch=true`, artifact SHA-256 `87A38B18EAFD91046F0ECBFD115505184A276C3E018F40A75ACBCBD006B9A41D`.
- Remote CI evidence for commit `8e10acb`: [run 46324684903](https://github.com/sciganec/subit-chess/actions/runs/46324684903) completed `success`; Ubuntu Node 20/22 rebuild checks both logged the same `87a38b18...b9a41d` hash, and engine/app/match-smoke jobs succeeded. Cross-environment reproducibility proof and remote CI status are therefore recorded. The manifest is still **not** emitted as a release asset.
- Remote CI evidence after ADR 0024: [run 46329027687](https://github.com/sciganec/subit-chess/actions/runs/46329027687) for commit `368f6d0` completed `success`; Node 20/22 rebuilds again logged `87a38b18...b9a41d`, and the engine job logged `smp_race: 53 passed, 0 failed` / `SMP_RACE OK`. The artifact hash did not change because the SMP modules are Node-only and are not bundled into the browser HTML.

## Integration notes (not wired)

- CI release job already computes artifact SHA256 and publishes release body; extending it to emit the manifest as a release asset is **not done** and would be a release behavior change.
- Manifest generation does not run `npm run build`, tag, push, or change engine artifact bytes. A 2026-11-29 rebuild check found the committed dev HTML was stale relative to sources (`49BF9DFA...C3D299` → `87A38B18...B9A41D`, diff = default-off `Eval.KingZone`/`KingAttack`/`PassedKing` UCI options). The artifact and `index.html` were rebuilt and committed; `test:app`, `test:manifest` and the regenerated manifest all PASS. The drift is recorded as resolved for this dev candidate, with no eval/search default change. A later ADR 0024 source fix touched only Node-only SMP helper modules (`src/engine/smp.mjs`, `src/engine/smp_worker.mjs`), which are not part of the browser bundle; re-running `npm run build` produced the same `87A38B18...B9A41D` artifact, so no new artifact-hash update was needed.
- No secrets or user-local paths are included.
- Any CI/release wiring requires explicit user permission.