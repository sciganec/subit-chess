# Release Manifest Draft (Gate 1)

**Status:** draft proposal. **Not implemented. Not a release certification.**
**Purpose:** close ROADMAP Gate 1 gap by defining a dedicated release manifest artifact/file.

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

## Integration notes (draft)

- CI release job already computes artifact SHA256 and publishes release body; extend it to emit manifest JSON as release asset.
- Build should remain deterministic; manifest generation must not change engine artifact bytes.
- Do not include secrets or user-local paths.
- Any release behavior change requires explicit user permission.