# SUBIT-CHESS v3.0.17 — Verification Snapshot (Not Certified)

**Status:** development candidate verification snapshot. **Not a release certification.**
**Snapshot date:** 2026-11-28 (updated after test-hardening + cross-game Steps 2-5 pass)
**Base HEAD commit:** `40302f4816fdf7618c8ff349a1a052abec3cc3eb` (`v3.0.16 dev: correct false R-04 mate-in-2 case in audit snapshot`, 2026-11-27T23:08:37Z)
**Branch:** `main` (synced with `origin/main` at snapshot time)
**Evidence set:** includes test-hardening/traceability changes (`tests/engine.eval.mjs`, `tests/engine.movegen_oracle.mjs`, `tests/engine.search_regressions.mjs`, `tests/engine.smp_stress.mjs`, `docs/INVARIANT-COVERAGE.md`) and opt-in/prospect/draft/research artifacts (`tests/engine.smp_soak.mjs`, `release/release_manifest.mjs`, `tests/release.manifest.mjs`, `docs/RELEASE_MANIFEST_DRAFT.md`, `docs/theory/scgi/01_SUBIT_CHESS_CROSS_GAME_INTELLIGENCE_v1.0.md`, `results/cross_game_manifest.mjs`, `results/cross_game_logger.mjs`, `results/cross_game_clusters.mjs`, `results/cross_game_probe.mjs`, `tests/engine.cross_game_invariants.mjs`, `tests/engine.cross_game_clusters.mjs`, `tests/engine.cross_game_probe.mjs`, `results/scfa_prospect_*.mjs`, `results/test_hardening_*.md`); JSON reports under `results/*.json` are gitignored (including `cross_game_manifest.json`, `cross_game_games.json`, `cross_game_step2_evidence.json`, `cross_game_clusters.json`, `cross_game_probe.json`, `scfa_prospect_report.json`, `test_hardening_optin_evidence.json`, `release-manifest.v3.0.17.json`). The cross-game file is a research-only/non-binding idea, not a conformance or strength claim. Verification below was executed on the pre-commit working tree. User-owned dirty/untracked files were left untouched.

## Identity

| Item | Value |
|---|---|
| `package.json` version | `3.0.17` |
| README candidate | `v3.0.17 development candidate` |
| Candidate HTML | `src/subit_chess_v3.0.17.html` |
| Candidate HTML SHA-256 | `87A38B18EAFD91046F0ECBFD115505184A276C3E018F40A75ACBCBD006B9A41D` |
| Last release snapshot | `ver/SUBIT_CHESS_v3.0.16/subit_chess_v3.0.16.html` |
| v3.0.16.0 snapshot SHA-256 | `BAD962E44EA413FCBE0473644318451C50DE0EB3F01DBCFFF1079F83BDE53FCC` |

## Executed checks (this snapshot)

| Check | Result | Notes |
|---|---:|---|
| `node tests/core.perft.mjs` | PASS | Core perft suite reported `CORE OK`. |
| `node tests/engine.conformance.mjs` | PASS | `832100 passed, 0 failed (5934 positions, 759552 isAttacked, 23346 SEE)`. |
| `node tests/engine.movegen_oracle.mjs` | PASS | Independent pseudo-legal generation oracle (not using `Position.generateMoves`); default run `35423 position checks + 450794 perft nodes cross-checked` (`seeds=5 games=60 plies=120 extraPerft=0 maxMs=0`). Includes curated edge FENs, deterministic seeded fuzz, make/unmake state checks, and perft cross-checks. Opt-in knobs: `MOVEGEN_ORACLE_SEEDS/GAMES/PLIES/EXTRA_PERFT/MAX_MS`. Wired into `test:engine`/`test`. Progress on R-02/R-15; not exhaustive proof. |
| `MOVEGEN_ORACLE_SEEDS=1 MOVEGEN_ORACLE_GAMES=1 MOVEGEN_ORACLE_PLIES=10 MOVEGEN_ORACLE_EXTRA_PERFT=1 MOVEGEN_ORACLE_MAX_MS=180000 node tests/engine.movegen_oracle.mjs` | PASS (opt-in) | Opt-in deeper perft cross-check: `36 position checks + 7736841 perft nodes cross-checked` (extra perft includes kiwipete/pos4/pos5 depth 4, pos3 depth 5). Not in `test:engine`; explicit runtime budget. |
| `MOVEGEN_ORACLE_SEEDS=10 MOVEGEN_ORACLE_GAMES=60 MOVEGEN_ORACLE_PLIES=120 MOVEGEN_ORACLE_EXTRA_PERFT=0 MOVEGEN_ORACLE_MAX_MS=180000 node tests/engine.movegen_oracle.mjs` | PASS (opt-in) | Opt-in broader seeded fuzz campaign: `70772 position checks + 450794 perft nodes cross-checked` (same default perft corpus, doubled seeds). Not in `test:engine`; explicit runtime budget. |
| `MOVEGEN_ORACLE_SEEDS=5 MOVEGEN_ORACLE_GAMES=60 MOVEGEN_ORACLE_PLIES=120 MOVEGEN_ORACLE_EXTRA_PERFT=1 MOVEGEN_ORACLE_MAX_MS=300000 node tests/engine.movegen_oracle.mjs` | PASS (opt-in) | Opt-in default-fuzz + extra-perft: `35423 position checks + 7736841 perft nodes cross-checked`. Not in `test:engine`; explicit runtime budget. |
| `node tests/engine.field.mjs` | PASS | `All Field Dynamics checks passed.` |
| `node tests/engine.smp.mjs` | PASS | `smp: 18 passed, 0 failed`. |
| `node tests/engine.smp_stress.mjs` | PASS | Bounded smoke in `test:engine`: repeated search/stop/start cycles, `helpers=0,1,2`, mixed depth/time, legality/finite-score/completed checks; `303 passed, 0 failed`. Not a long-run concurrency proof. |
| `node tests/engine.smp_soak.mjs [iterations] [maxMsPerSearch]` | PASS (opt-in) | Opt-in bounded/deterministic soak, **not** in `test:engine`. Smoke: `node tests/engine.smp_soak.mjs 20 40` -> `212 passed, 0 failed`. Profiles: `--profile=short|medium|long` / `SMP_SOAK_PROFILE`. Shared-TT sanity checks included; not a long-run concurrency proof. |
| `node tests/engine.smp_soak.mjs --profile=medium` | PASS (opt-in) | Opt-in medium campaign: `10012 passed, 0 failed (iterations=1000, maxMs=80, profile=medium)`. Helpers 1/2, bounded deterministic PRNG, shared-TT sanity checks. Not in `test:engine`; not a long-run concurrency proof. |
| `node tests/engine.smp_soak.mjs --profile=long` | PASS (opt-in) | Opt-in long campaign: `50012 passed, 0 failed (iterations=5000, maxMs=120, profile=long)`. Helpers 1/2, bounded deterministic PRNG, shared-TT sanity checks. Not in `test:engine`; bounded evidence, not a long-run concurrency/race/cancellation proof. |
| `node tests/engine.audit311.mjs` | PASS | `AUDIT311: ALL CHECKS PASSED (20 checks)`. |
| `node tests/engine.search_regressions.mjs` | PASS | Targeted R-04/R-05 regressions: qsearch in-check/no-stand-pat, promotion/EP/quiet-promotion, futility/LMR mate regressions, NMP pawn-only guard, claimable threefold not terminal (ADR 0020/0022 aligned), PV replay legality, warm-TT PV replay/stability, TT generation bump/legal best, TT/repetition-history interaction, LMR/futility/LMP/historyMalus tactical exceptions (checks/captures/promotions/recaptures). Deterministic; not exhaustive. |
| `npm run test:engine` | PASS | Executed on this working tree (includes updated `engine.eval`, `engine.verify`, `engine.movegen_oracle`, `engine.search_regressions`, `engine.smp_stress`); completed with all engine suites passing. Re-confirmed 2026-11-28 after Cross-Game Step 2 additions (standalone files are not in `test:engine`): `CONFORMANCE OK 832100 passed, 0 failed`, `MOVEGEN_ORACLE OK 35423 position checks, 450794 perft nodes`, `SMP_STRESS OK 303 passed, 0 failed`. |
| `node src/engine/index.mjs bench` | PASS/recorded | Current HEAD baseline: `d6=9565/8/b1c3, d7=19319/28/d2d4, d8=81246/17/d2d4, total 110130`. |
| `node bench/gauntlet_strength.mjs` | **11/12 PASS, 1 FAIL** | Known pre-existing fail on HEAD: `horizon c3c2 blunder (SF19 g8, d4 guard): got=a8c8 expect=!c3c2 score=192.75 d=4`. Not caused by recent default-off UCI exposure commits; verify before any strength claim. |
| `node results/cross_game_logger.mjs` | PASS (research-only) | Cross-Game Step 2 deterministic read-only logger; default run `games=2, plies=8, depth=3` → `16` records written to gitignored `results/cross_game_games.json`. No timestamp, no engine behavior change, research flags default-off. Not in `test:engine`. |
| `node tests/engine.cross_game_invariants.mjs` | PASS (research-only) | Cross-Game Step 2 standalone guardrail checks (12 bounded records): legal best move, finite score, SEARCH-INV-002 flag, 9-component SVF vector, 8-component uncertainty vector with no scalar field, TT generation progression, repetition sanity, claimable draws not terminal, plan IDs only, deterministic rebuild, no timestamp. **Not** in `test:engine`. |
| `node results/cross_game_clusters.mjs` + `node tests/engine.cross_game_clusters.mjs` | PASS (research-only) | Cross-Game Step 3 descriptive clustering: two disjoint 24-opening samples, 144 records each; deterministic k-means; 5/10 views above seeded-random baseline in both samples but **weak** (min-sample ARI 0.014-0.076). No scalar `U(P)`, no outcome/future features, no engine change. Both standalone, **not** in `test:engine`. |
| `node results/cross_game_probe.mjs` + `node tests/engine.cross_game_probe.mjs` | PASS (research-only) | Cross-Game Step 4 strict no-cycle read-only probe: same-FEN depth-flip target, no outcome/future features. Verdict **no-out-of-sample-signal** (val AUC 0.5945/0.6332, accuracy 0.6597/0.6458 below majority 0.6806/0.6944). Both standalone, **not** in `test:engine`. |
| `node release/release_manifest.mjs` + `node tests/release.manifest.mjs` | PASS (Gate 1, not certification) | Standalone release manifest generator: artifact SHA-256 `87A38B18...B9A41D`, `indexCopyMatchesArtifact=true`, 3 FEN suites with `checksumsMatch=true`, canonical default-parameter hash, ADR 0022 `ttMaxAge=0`, vector uncertainty, no false test-pass claim. Output is gitignored; **not** wired into CI/release or `test:engine`. |
| `npm run build` (2026-11-29 drift fix) | PASS | Rebuilt the committed dev HTML from already-committed sources: `49BF9DFA...C3D299` → `87A38B18...B9A41D`. Diff only adds default-off `Eval.KingZone`/`KingAttack`/`PassedKing` UCI options; no eval/search default changed. `index.html` matches the artifact. Follow-up `npm run test:app`, `npm run test:manifest` and `npm run manifest:release` all PASS. |

## Open audit gates / risks (not closed)

- **Release integrity / Gate 1:** CI workflow exists (`.github/workflows/ci.yml`) with build-drift check, SHA256, `test:engine`, app smoke, match smoke, and tag-release body including artifact SHA256. A dedicated standalone generator now exists (`release/release_manifest.mjs` + `tests/release.manifest.mjs`, `npm run manifest:release` / `test:manifest`) and emits gitignored `results/release-manifest.v<version>.json` with commit/tag, UTC date, Node/platform, artifact SHA-256, `index.html` copy comparison, all `CHECKSUMS` FEN suites, canonical default-parameter hash and explicit no-certification/no-Elo notes. It is **not** wired into CI/release and does not run build/tag/push. Remaining gaps: cross-environment reproducibility proof, remote CI status attachment, and release-asset wiring (needs explicit permission). Cross-game Step 1 generator (`results/cross_game_manifest.mjs`) found `bench/fens/openings.epd` checksum drift (`50C024A4...0338` stale after the 48-position expansion `8264f32`); with explicit user permission the `CHECKSUMS` entry was refreshed to `3A3CD1A8...AB98` on 2026-11-28 and the regenerated manifest reports `checksumsMatch: true`. Metadata correction only; no dataset, engine source, or default changed. A 2026-11-29 rebuild check found **build drift** on this dev candidate (`49BF9DFA...C3D299` vs rebuilt `87A38B18...B9A41D`: default-off `Eval.KingZone`/`KingAttack`/`PassedKing` UCI options were in sources but not the HTML). The artifact and `index.html` were rebuilt to `87A38B18...B9A41D` and verified by `test:app`, `test:manifest` and a regenerated release manifest; no eval/search default changed. Gate 1 is therefore partially advanced, not closed; cross-environment proof and CI/release wiring remain open.
- **Independent move oracle (R-02/R-15):** `tests/engine.movegen_oracle.mjs` provides independent pseudo-legal generation (8x8/from-scratch, independent king-safety), wired into `test:engine`/`test`. Default pass: `35423 position checks + 450794 perft nodes cross-checked` (curated edge FENs, deterministic seeded fuzz, make/unmake state checks, perft cross-checks). Opt-in deeper/broader runs with explicit runtime budget (`MOVEGEN_ORACLE_MAX_MS`) recorded: extra-perft `7736841` perft nodes cross-checked (PASS), broader fuzz `70772` position checks (PASS), default-fuzz+extra-perft `35423/7736841` (PASS). This reduces risk but is **not exhaustive proof**.
- **Search correctness under selective pruning (R-04/R-05):** `tests/engine.search_regressions.mjs` covers qsearch in-check/stand-pat, promotions/EP/quiet promotions, futility/LMR mate regressions, NMP pawn-only guard, claimable threefold not terminal, PV replay legality, warm-TT/PV stability, TT generation bump, TT/repetition-history interaction, and LMR/futility/LMP/historyMalus tactical exceptions. Coverage is broader but **not exhaustive**; previously suspected mate-in-2 miss was a **test-case error** (1.Ra8 not check; 1...Rxa8), no confirmed engine regression from that case.
- **SMP concurrency (R-07/R-08):** `smp`/`smp_stress` pass in `test:engine` (`303 passed, 0 failed` stress). Opt-in bounded/deterministic `tests/engine.smp_soak.mjs` adds shared-TT sanity checks and campaign profiles; **not** in `test:engine`. Recorded opt-in evidence: smoke `212 passed, 0 failed` (`20/40`), medium `10012 passed, 0 failed` (`--profile=medium`, `1000/80ms`, helpers 1/2), long `50012 passed, 0 failed` (`--profile=long`, `5000/120ms`, helpers 1/2). Long-run concurrency/race/cancellation audit remains open.
- **Field Dynamics:** mathematical/invariant tests pass; **no proven chess-strength contribution by default**. Default-off FD eval weights remain 0 unless CI-cleared evidence supports change.
- **SUBIT decision impact:** unproven. Structural ordering remains removed per ADR 0023; no reintroduction without new ADR + fresh pre-registered A/B.
- **Elo claims:** no accepted external anchor. A/B results are evidence only; CI spanning 0 = inconclusive/no claim. Do not aggregate historical Elo deltas.

## Cross-Game research (research-only, non-binding)

- Idea doc: `docs/theory/scgi/01_SUBIT_CHESS_CROSS_GAME_INTELLIGENCE_v1.0.md` (not a release artifact, not a conformance or strength claim).
- Step 1 provenance generator (`results/cross_game_manifest.mjs`) ran, found the checksum drift, and after the permitted `CHECKSUMS` metadata correction now reports `checksumsMatch: true`; Step 1 gate passed.
- Step 2 read-only logger (`results/cross_game_logger.mjs`) and standalone invariant test (`tests/engine.cross_game_invariants.mjs`) PASS; both are **outside** `test:engine` and change no engine default. Guardrails cover ADR 0016/0019/0020/0022/0023.
- Step 3 descriptive clustering done (weak signal only, no scalarization, no leakage); see executed-check row. Neither stable clusters nor weak ARI are strength evidence.
- Step 4 read-only probe done (strict no-cycle, verdict `no-out-of-sample-signal`); Step 5 factual assessment `results/cross_game_assessment.md` decided to **stop at research-only**. No ADR / A-B / default change / strength claim. The Step 1 checksum gap was corrected with explicit permission (`CHECKSUMS` metadata only); Step 6 remains permission-gated and is not authorized by this correction.

## Recent evidence-first A/B outcomes (default unchanged)

- `see.qsearchPruneMinDepth=1` 96g confirmatory: 25W/46D/25L, Elo 0.00, CI [-50.78,+50.78] — inconclusive/neutral.
- `eval.kingAttack=2` 48g smoke: 7W/30D/11L, Elo -29.02, CI [-91.26,+31.39] — inconclusive/negative lean.
- `eval.kingZone=2` 48g smoke: 12W/24D/12L, Elo 0.00, CI [-71.22,+71.22] — inconclusive/neutral.
- `eval.passedKing=6` 48g smoke: 15W/23D/10L, Elo +36.32, CI [-34.86,+110.73] — inconclusive/positive lean.
- `eval.passedKing=6` 96g confirmatory: 27W/50D/19L, Elo +29.02, CI [-19.08,+78.26] — inconclusive/positive lean. **Default remains `eval.passedKing=0`.**

## Constraints

- No Elo gain claim without accepted external anchor.
- No default behavior change without CI-cleared confirmatory evidence.
- Do not cite `docs/theory/81-99+` as strength proof.
- Preserve ADR 0022 (`TT_MAX_AGE=0`), ADR 0019 (no scalar `U(P)` blend), ADR 0023 (no structural/context ordering reintroduction without new ADR + fresh A/B).
- User-owned dirty/untracked files must not be touched/reverted/committed: `docs/theory/*` deletions, `docs/theory/old/`, `docs/theory/scfa/`, `docs/theory/scl/`, `ver/SUBIT_CHESS_v3.0.17/`.
