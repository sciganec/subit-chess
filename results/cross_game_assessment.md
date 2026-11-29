# Cross-Game Intelligence — Step 5 Factual Assessment (Research-Only)

**Status:** factual research summary. **Non-binding. Not a release artifact. Not a canonical SUBIT-∞ conformance claim. No Elo/strength claim.**
**Date:** 2026-11-28
**HEAD:** `40302f4816fdf7618c8ff349a1a052abec3cc3eb` (unchanged by this work)

## Decision

**Stop at research-only. Do not open Step 6 (ADR + A/B).** No user permission for a default change, ADR, or external-anchor track was given. No such permission is implied by this document.

## What was actually executed

| Step | Artifact | Result |
|---|---|---|
| 0. Scope freeze | `docs/theory/SUBIT_CHESS_ Cross_Game_Intelligence_v1.0.md` | Read-only, default-off, standard-chess-only, no online learning / cross-variant / TT reuse / move ordering. |
| 1. Provenance harness | `results/cross_game_manifest.mjs` → gitignored `results/cross_game_manifest.json` | Found checksum drift; with explicit user permission `CHECKSUMS` was refreshed to the actual 48-position hash. Regenerated manifest: `checksumsMatch: true`. Gate **passed** (metadata correction only). |
| 2. Read-only logger | `results/cross_game_logger.mjs`, `tests/engine.cross_game_invariants.mjs` | PASS (`16` records default; `12` bounded records in guardrail test). ADR 0016/0019/0020/0022/0023 checks hold. |
| 3. Descriptive clustering | `results/cross_game_clusters.mjs`, `tests/engine.cross_game_clusters.mjs` | PASS. 2 disjoint samples × 144 records. 5/10 views stable above baseline but **weak** (min-sample ARI 0.014-0.076; max single-sample 0.088). |
| 4. Predictive probe | `results/cross_game_probe.mjs`, `tests/engine.cross_game_probe.mjs` | PASS guardrails; verdict **no-out-of-sample-signal**. Train AUC 0.7714/0.7243 (overfit); validation AUC 0.5945/0.6332 but accuracy 0.6597/0.6458 below majority baselines 0.6806/0.6944. |

All Step 2-4 scripts are standalone and **not** wired into `test:engine`. `npm run test:engine` remained PASS throughout (`CONFORMANCE OK 832100 passed, 0 failed`).

## What the evidence supports

- Read-only instrumentation can be produced without changing engine defaults or ADR guardrails (Step 2).
- There is a weak, directionally consistent descriptive association between some component views and a current-position pawn-structure opening family (Step 3). Magnitudes are small and family cardinality differs across samples (29 vs 18), so this is not a robust finding.
- The same-position depth-flip target is **not** predicted above a majority baseline out-of-sample under a strict no-cycle split (Step 4). Training performance exceeds validation performance, consistent with overfitting.

## What the evidence does not support

- No claim that cross-game context improves move choice, decision quality, calibration, or strength.
- No accepted external anchor; no Elo or strength language.
- No authorization to reintroduce structural/context ordering (ADR 0023), scalar `U(P)` (ADR 0019), cross-root TT reuse (ADR 0022), or online learning.
- No certification of release or canonical SUBIT-∞ conformance.
- No basis for a default-on A/B: the gate to Step 6 requires explicit user permission, a narrow new ADR, and a fresh pre-registered strict-no-cycle A/B. None of those exist.

## Open, unresolved items

- **Gate 1 checksum drift: resolved.** `bench/fens/CHECKSUMS` was refreshed to `3A3CD1A8...AB98` with explicit user permission on 2026-11-28; manifest reports `checksumsMatch: true`. This does not close the remaining Gate 1 items (dedicated release manifest, cross-environment reproducibility proof), and does not authorize Step 6.
- **Step 3 signal strength:** weak; would need a larger, independently sampled corpus before treating it as more than descriptive.
- **Step 4:** the chosen logistic probe overfits; no out-of-sample advantage. Re-running with a different model would require fresh pre-registration, not post-hoc threshold tuning.

## Repository state

- No engine source or default behavior changed.
- No commit, tag, push, release, or `npm run release` performed.
- User-owned dirty/untracked paths untouched: `docs/theory/*` deletions, `docs/theory/old/`, `docs/theory/scfa/`, `docs/theory/scl/`, `ver/SUBIT_CHESS_v3.0.17/`.
- All generated JSON artifacts are gitignored by `.gitignore: results/*.json`.
- Cross-Game filename kept with the space (`docs/theory/SUBIT_CHESS_ Cross_Game_Intelligence_v1.0.md`) per user decision.
