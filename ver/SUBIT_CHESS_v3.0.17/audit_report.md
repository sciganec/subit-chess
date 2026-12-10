# SUBIT-CHESS v3.0.17 — Audit Report (superseded by `docs/VERIFICATION_SNAPSHOT_v3.0.17.md`)

**Status:** historical audit snapshot / **not certified** (superseded on `main` at `b8a45a6` by `docs/VERIFICATION_SNAPSHOT_v3.0.17.md`).  
**HEAD at snapshot:** `e410904` (later updated on `main` through `8e10acb` build-drift fix, `368f6d0` ADR 0024 SMP helper isolation, and `b8a45a6` CI evidence)  
**Base audited commit during run:** `882a0cb65af7f2e53b2d7b4d9d4276eeadda9b33` (27 Nov 2026)  
**Scope:** code/docs/tests verification feasible in this session + audit-aligned additions. No external strength anchor, no Elo gain claim, no release certification.

> **Update note (2026-12-09):** Subsequent commits on `main` resolved the v3.0.17 artifact drift (`87A38B18EAFD91046F0ECBFD115505184A276C3E018F40A75ACBCBD006B9A41D`), invalidated the suspected R-04 mate-in-2 test-case error (`40302f4`), and isolated SMP helper failures under ADR 0024 (`368f6d0`, `engine.smp_race` 53/53). See `docs/VERIFICATION_SNAPSHOT_v3.0.17.md` for current HEAD status.

## Executive verdict

- **Architecture/tests present:** core/search/eval/FD/SMP/budget/conformance/audit suites are present and passed on current HEAD in executed runs.
- **Not certified:** independent completeness oracle is still not exhaustive, SMP long-run concurrency not proven, search has an open tactical finding (R-04), build/CI/release manifest not fully certified, and SUBIT/FD decision impact remains unproven.
- **No strength claim:** all A/Bs reported in dev history remain evidence-only; CI-spanning results are inconclusive. No accepted external anchor.

## Gate status

| Gate | Status | Evidence / notes |
|---|---|---|
| 1. Release integrity | **Partial** | Identity checked: `package.json=3.0.17`, README candidate v3.0.17, `src/subit_chess_v3.0.17.html` SHA-256 `49BF9DFA8A77E0ACFA358B1152A8D60B870A0B2810660FDAA24CBC7F8EC3D299`, v3.0.16.0 snapshot SHA-256 `BAD962E44EA413FCBE0473644318451C50DE0EB3F01DBCFFF1079F83BDE53FCC`. Added `docs/VERIFICATION_SNAPSHOT_v3.0.17.md`. **Open:** reproducible build proof, CI status checks, signed release manifest. |
| 2. Rule engine | **Partial/Strong** | `node tests/core.perft.mjs` PASS (`CORE OK`). `node tests/engine.conformance.mjs` PASS (`832100 passed, 0 failed, 5934 positions`). Added independent oracle `tests/engine.movegen_oracle.mjs` PASS (`21200 position checks + 185934 perft nodes cross-checked`). **Open:** fully independent make/unmake+movegen oracle, FEN fuzz, exhaustive completeness proof (R-02/R-15). |
| 3. Search correctness | **Partial, open finding** | `npm run test:engine` PASS on current audit HEAD. Added `tests/engine.search_regressions.mjs` PASS (qsearch in-check no stand-pat, promotion/EP in qsearch, futility mate regression, NMP pawn-only guard). `engine.audit311.mjs` PASS (20 checks). **Open R-04 finding:** `5rk1/5ppp/8/8/8/8/8/R5K1 w - - 0 1` (expected `1.Ra8+ Rf8 2.Rxf8#`) **not found at d4/d5** with default/no-null/no-pruning configs on current HEAD; dedicated investigation required. No fix claimed. |
| 4. SMP | **Partial** | `tests/engine.smp.mjs` PASS (`18 passed, 0 failed`). Added `tests/engine.smp_stress.mjs` PASS (`68 passed, 0 failed`, bounded repeated search/stop/start, 1/2 helpers). **Open R-07/R-08:** long-run shared TT contention, helper crash/stale stop races, memory/termination stress, helper TT hints with incomplete repetition history. |
| 5. Evaluation | **Partial** | `engine.eval.mjs`, `engine.field.mjs`, `engine.audit*` suites pass in `test:engine`. Default-off FD eval weights remain 0 (`fdAttackWeight/fdPinDiscount/fdPressure/kingZone/kingAttack/passedKing` behavior-preserving defaults as exposed). **Open:** double-counting/correlation ablation, calibration, cache validity stress, endgame calibration. |
| 6. Field Dynamics | **Partial** | `tests/engine.field.mjs` PASS (`All Field Dynamics checks passed`). **Open:** chess-semantic benefit unproven; FD mathematical correctness ≠ decision-strength gain. Default-off; no enable without CI-cleared evidence. |
| 7. SUBIT decision impact | **Open / Unproven** | Per ADR 0023, structural/context ordering removed after Gate 3; no positive CI-cleared decision impact established. No reintroduction without new ADR + fresh pre-registered A/B. |
| 8. Learning generalization | **Not closed** | `engine.learn.mjs`/`engine.evolve.mjs` tests exist in `test:engine` pass; no generalization claim made. **Open:** train/validation/test separation audit, leakage/overfit controls, independent acceptance. |
| 9. Performance | **Partial** | Bench recorded: `d6=9565/8/b1c3, d7=19319/28/d2d4, d8=81246/17/d2d4, total 110130`. Gauntlet `11/12`, known pre-existing fail `horizon c3c2 blunder (SF19 g8, d4 guard): got=a8c8 expect=!c3c2 score=192.75 d=4`. **Open:** SMP scaling, long-run stability, memory/TT hit-rate profiling. |
| 10. Acceptance | **Not certified** | No independent third-party reproduction package/CI proof attached. This report is factual snapshot only. |

## Executed checks (current audit cycle)

| Check | Result |
|---|---:|
| `node tests/core.perft.mjs` | PASS |
| `node tests/engine.conformance.mjs` | PASS (832100 passed, 0 failed) |
| `node tests/engine.movegen_oracle.mjs` | PASS (21200 position checks + 185934 perft nodes cross-checked) |
| `node tests/engine.field.mjs` | PASS |
| `node tests/engine.smp.mjs` | PASS (18/0) |
| `node tests/engine.smp_stress.mjs` | PASS (68/0, bounded smoke) |
| `node tests/engine.audit311.mjs` | PASS (20 checks) |
| `node tests/engine.search_regressions.mjs` | PASS (targeted R-04/R-05; open mate-in-2 finding recorded separately) |
| `npm run test:engine` | PASS (completed on current audit HEAD) |

## Key findings

1. **R-04 (Open, search correctness):** mate-in-2 position `5rk1/5ppp/8/8/8/8/8/R5K1 w - - 0 1` missed at d4/d5 with default/no-null/no-pruning configs on current HEAD. Needs isolated root-cause investigation; **no engine fix applied**.
2. **R-02/R-15 (Reduced, not closed):** independent move oracle added and wired into tests; it catches move-set completeness/perft mismatches on covered corpus. Still not exhaustive proof.
3. **R-07/R-08 (Reduced, not closed):** bounded SMP stress smoke added; long-run concurrency/race/cancellation proof still open.
4. **R-11 (Open):** SUBIT/structural decision impact unproven; default behavior unchanged.
5. **R-01/R-16 (Partial):** verification snapshot created; release certification/CI/reproducible build manifest still open.

## Commits pushed during audit cycle

- `882a0cb` — `v3.0.16 dev: Eval.PassedKing 96g confirmatory A/B note` (already on main at audit start)
- `5ccbf53` — `docs: add v3.0.17 verification snapshot (not certified)`
- `1789b47` — `test/docs: add independent movegen oracle (audit R-02/R-15)`
- `6c97473` — `test: expand independent movegen oracle and wire into test:engine`
- `dfc4e9c` — `test: add perft cross-checks to independent movegen oracle`
- `fd5f1de` — `test/docs: add audit search/SMP regressions and record R-04 finding`
- `e410904` — `docs: record test:engine PASS in verification snapshot`

## Constraints respected

- No Elo gain claim; no accepted external anchor.
- No default behavior change without CI-cleared confirmatory evidence.
- No theory `docs/theory/81-99+` cited as strength proof.
- ADRs preserved: 0016, 0019, 0020, 0021, 0022, 0023.
- User-owned dirty/untracked files **not touched/reverted/committed**: `docs/theory/*` deletions, `docs/theory/old/`, `docs/theory/scl/`, `ver/SUBIT_CHESS_v3.0.17/` (including `audit.md`).

## Recommended next actions (post-audit)

1. **Investigate R-04 first**: root-cause the missed mate-in-2 at `5rk1/5ppp/8/8/8/8/8/R5K1 w - - 0 1` with trace (PV, qsearch, extensions, pruning). Add failing regression only after diagnosis; fix only with targeted evidence.
2. **Close R-02/R-15 further**: exhaustive small-depth perft on broader corpus, independent make/unmake oracle or cross-check, FEN fuzz.
3. **Close R-07/R-08**: long-run SMP stress (minutes/hours), worker crash/cancel races, shared TT contention instrumentation.
4. **Gate 1 certification package**: reproducible build, CI artifacts, commit-pinned manifest with test matrix and explicit “not certified / no Elo claim” boundaries.