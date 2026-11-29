# Evidence Commit Summary

**Status:** factual summary of this evidence commit.
**Base HEAD:** `40302f4816fdf7618c8ff349a1a052abec3cc3eb` (pre-commit)
**Date:** 2026-11-28
**Scope:** tests/docs/research evidence only. **No engine/default behavior change. No strength/Elo claim.**

## Included changes

- `tests/engine.movegen_oracle.mjs`
  - R-02/R-15: independent movegen oracle hardening; curated edge FENs, deterministic seeded fuzz, make/unmake state checks, perft cross-checks.
  - Opt-in env knobs (defaults preserve current bounded behavior): `MOVEGEN_ORACLE_SEEDS`, `MOVEGEN_ORACLE_GAMES`, `MOVEGEN_ORACLE_PLIES`, `MOVEGEN_ORACLE_EXTRA_PERFT`, `MOVEGEN_ORACLE_MAX_MS`.
  - Default: `35423 position checks, 450794 perft nodes cross-checked (seeds=5 games=60 plies=120 extraPerft=0 maxMs=0)`.
- `tests/engine.search_regressions.mjs`
  - R-04/R-05: expanded deterministic regressions for qsearch in-check/no-stand-pat, promotions/EP/quiet promotion, futility/LMR mate regressions, NMP pawn-only guard, claimable threefold not terminal (ADR 0020/0022 aligned), PV replay legality, warm-TT PV replay/stability, TT generation bump/legal best, TT/repetition-history interaction, LMR/futility/LMP/historyMalus tactical exceptions.
- `tests/engine.smp_stress.mjs`
  - R-07/R-08: bounded SMP stress coverage (helpers 0/1/2, mixed depth/time, start/stop cycles, legality/finite-score/completed checks). In `test:engine`.
- `tests/engine.smp_soak.mjs`
  - R-07/R-08: opt-in bounded/deterministic SMP soak, not in `test:engine`. Profiles: `short/medium/long`, shared-TT sanity checks.
- `docs/VERIFICATION_SNAPSHOT_v3.0.17.md`, `docs/INVARIANT-COVERAGE.md`
  - Factual snapshot/traceability update (not certified), provenance and opt-in evidence recorded.
- `docs/RELEASE_MANIFEST_DRAFT.md`
  - Draft release-manifest spec only; not implemented, not a release certification.
- `bench/fens/CHECKSUMS`
  - Metadata-only correction to the actual 48-position `openings.epd` SHA-256, with explicit user permission; regenerated manifest reports `checksumsMatch: true`.
- Cross-Game research artifacts (explicit user permission): `docs/theory/SUBIT_CHESS_ Cross_Game_Intelligence_v1.0.md`, `results/cross_game_manifest.mjs`, `results/cross_game_logger.mjs`, `results/cross_game_clusters.mjs`, `results/cross_game_probe.mjs`, `tests/engine.cross_game_invariants.mjs`, `tests/engine.cross_game_clusters.mjs`, `tests/engine.cross_game_probe.mjs`, `results/cross_game_assessment.md`.
  - Standalone/research-only, outside `test:engine`, default-off, no engine behavior change. Step 3 was weak descriptive signal; Step 4 verdict was `no-out-of-sample-signal`; Step 5 decision: stop at research-only.
- SCFA prospect scripts: `results/scfa_prospect_check.mjs`, `results/scfa_prospect_proxy1.mjs`, `results/scfa_prospect_proxy2.mjs`, `results/scfa_prospect_report.mjs`.
  - Research-only/non-binding; no integration or strength claim. Generated JSON reports remain gitignored.

## Verification

- `npm run test:engine` — PASS on this working tree. Re-confirmed 2026-11-28 after the checksum correction and Cross-Game Steps 2-4: `CONFORMANCE OK 832100 passed, 0 failed`; `MOVEGEN_ORACLE OK 35423 position checks, 450794 perft nodes`; `SMP_STRESS OK 303 passed, 0 failed`. Standalone cross-game files are not in `test:engine`.
- Opt-in R-02/R-15: extra-perft `7736841` perft nodes cross-checked (PASS); broader fuzz `70772` position checks (PASS); default-fuzz+extra-perft `35423/7736841` (PASS).
- Opt-in R-07/R-08: smp_soak smoke `212 passed, 0 failed`; medium `10012 passed, 0 failed`; long `50012 passed, 0 failed` (`--profile=long`, 5000/120ms, helpers 1/2).
- Cross-Game standalone suites: `engine.cross_game_invariants.mjs`, `engine.cross_game_clusters.mjs`, `engine.cross_game_probe.mjs` — all PASS after the `CHECKSUMS` correction; regenerated `cross_game_manifest.json` reports `checksumsMatch: true`.

## Not closed / not claimed

- Not a release certification.
- R-02/R-15: not exhaustive proof.
- R-04/R-05: broader but not exhaustive.
- R-07/R-08: long-run concurrency/race/cancellation audit remains open.
- Gate 1 still lacks a dedicated release manifest and cross-environment reproducibility proof.
- Cross-Game Step 6 (ADR + A/B) not opened; no defaults changed.
- No accepted external anchor; no Elo/strength claim.

## Explicitly excluded (user-owned / do not touch)

- `docs/theory/*` deletions, `docs/theory/old/`, `docs/theory/scfa/`, `docs/theory/scl/`, `ver/SUBIT_CHESS_v3.0.17/`.
- All generated `results/*.json` artifacts, including `cross_game_manifest.json`, `cross_game_games.json`, `cross_game_clusters.json`, `cross_game_probe.json`, `cross_game_step2_evidence.json`, `scfa_prospect_report.json`, `test_hardening_optin_evidence.json`. They are gitignored and were not force-added.
