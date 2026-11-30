# Invariant Coverage Snapshot (v3.0.17 dev)

**Status:** evidence-first traceability snapshot. **Not a claim of full theory-corpus coverage.**  
**Date:** 2026-11-28 (updated with SVF/SEARCH-INV traceability + cross-game Step 2 research note)

## Scope

This file maps *shipped, executable* invariants to tests/code. It does **not** cover every invariant in `docs/theory/**`. Roadmap Gate 4 remains: coverage gap must stay explicit.

**Code-ref inventory (2026-11-27, `src/engine/*.mjs` grep for `[A-Z]+-INV-\d+`):** 48 unique IDs found (`FD-INV-001..010, SCMF-INV-004/005/008/009/010/011/012/013/019, SEARCH-INV-002, SM-INV-003, SPG-INV-001..006, SVF-INV-001..004/007/009/010, TG-INV-001..007, UCA-INV-001/002/003/005/013/019, UCT-INV-001/006/009/011/016/018/019`). This is an inventory aid, not proof of full coverage or full theory corpus.

## A.6-A.11 eval invariants

Deep-audit phase docs `A.6`-`A.11` exist under `ver/subit_chess_v3.0.11/` (e.g. `SUBIT_CHESS_V3.0.11_DEEP_AUDIT_PHASE_A.6.md`). No executable `A.6-A.11` eval-invariant ID mapping was found in `docs/`, `src/`, or `tests/` by this snapshot. Treat as audit-gap/source reference, **not coverage proof**.

## Verify engine invariants (`src/engine/verify.mjs`, `INVARIANT`)

| ID | Test/code coverage | Notes |
|---|---|---|
| `UCA-INV-003` | `src/engine/verify.mjs` (`verifyLegalMoves`), `tests/engine.verify.mjs`, `tests/engine.core.mjs` | Legal move set not reduced by heuristics. |
| `UCA-INV-005` | `src/engine/verify.mjs` / search ownership by design; `tests/engine.search.mjs` smoke | Heuristics order only; search decides. |
| `UCA-INV-013` | `tests/engine.verify.mjs` (`verifyDeterminism`), `tests/engine.determinism.mjs` | Deterministic mode reproducibility. |
| `UCA-INV-019` | `tests/engine.verify.mjs` (`verifyMakeUnmake`), `tests/engine.audit311.mjs` hash/make-unmake checks | Full canonical-state identity after make/unmake. |
| `SVF-INV-007` | `tests/engine.verify.mjs` (`verifySVFOwnership`) | Structural feature owned by one SVF component. |
| `SM-INV-003` | `src/engine/verify.mjs` (`verifyRelationsTyped`, included in `verifyPositionAll`), `tests/engine.verify.mjs` | Relations stay typed; keys decode to known REL types, 0x88-valid squares, and counts match keys. |
| `SPG-INV-005` | `src/engine/verify.mjs` (`verifyPlansLegal`, included in `verifyPositionAll`), `tests/engine.plans.mjs` | Plans contain only legal moves. |
| `FD-INV-001..008` | `src/engine/verify.mjs` includes `verifyFieldInvariants`; `tests/engine.field.mjs`, `tests/engine.verify.mjs` via `verifyPositionAll` | See Field Dynamics section. |

## SVF invariants (`src/engine/evaluate.mjs`, doc 04)

| ID | Coverage | Notes |
|---|---|---|
| `SVF-INV-001` | `tests/engine.eval.mjs` (perspective/symmetry checks) | Perspective consistency; covered indirectly by symmetry/mirror tests. Not a separate exhaustive proof. |
| `SVF-INV-002` | `tests/engine.eval.mjs`, `tests/engine.topology.mjs` (symmetry analogue) | Colour symmetry / sign flip under mirror; deterministic checks. |
| `SVF-INV-003` | `src/engine/evaluate.mjs` (terminal handling before heuristic eval) | Rule priority; traceability present, add explicit deterministic test if needed. |
| `SVF-INV-004` | `src/engine/evaluate.mjs` (structure/value separation by design) | Structural separation; design/traceability only, no exhaustive test. |
| `SVF-INV-007` | `src/engine/verify.mjs` (`verifySVFOwnership`), `tests/engine.verify.mjs` | No double counting; executable probe with negative "teeth" test. |
| `SVF-INV-009` | `src/engine/index.mjs`/search results carry uncertainty/profile; `tests/engine.uncertainty.mjs`, `tests/engine.eval.mjs` | Uncertainty separation reported in analysis/search surfaces; not a full API contract proof. |
| `SVF-INV-010` | `src/engine/evaluate.mjs` (`E_MAX`/bounded output by construction), `tests/engine.eval.mjs` (deterministic bounded fast-eval checks) | Bounded output; explicit deterministic bound checks added; not exhaustive. |

## Search invariants (code refs)

| ID | Coverage | Notes |
|---|---|---|
| `SEARCH-INV-002` | `src/engine/search.mjs`, `src/engine/budget.mjs`, `src/engine/index.mjs`, `tests/engine.eval.mjs` | Bound is not a score; bound entries must not be published as exact scores. Deterministic TT-bound checks exist; not exhaustive. |

## Field Dynamics invariants (`src/engine/field.mjs`, `FD_INVARIANTS`)

`verifyFieldInvariants()` is integrated into `verifyPositionAll()` (`src/engine/verify.mjs`).

| ID | Coverage | Notes |
|---|---|---|
| `FD-INV-001` | `tests/engine.field.mjs` | Coordinate isomorphism 0x88/coords/index. |
| `FD-INV-002` | `tests/engine.field.mjs` | G4 topology/Euler/beta1. |
| `FD-INV-003` | `tests/engine.field.mjs` | Channel independence. |
| `FD-INV-004` | `tests/engine.field.mjs` | Curl(Grad phi)=0 / anti-symmetry. |
| `FD-INV-005` | `tests/engine.field.mjs` | Discrete Stokes theorem. |
| `FD-INV-006` | `tests/engine.field.mjs` | Discrete Gauss/divergence theorem. |
| `FD-INV-007` | `tests/engine.field.mjs`, `src/engine/field.mjs` (`verifyFieldInvariants`) | Boundary of boundary = 0 on every oriented face. |
| `FD-INV-008` | `tests/engine.field.mjs` | Pinned pieces retain geometric attack influence. |
| `FD-INV-009` | `tests/engine.field.mjs` | Determinism of field computations. |
| `FD-INV-010` | `tests/engine.field.mjs` | Non-mutation of position state. |

**Analytical-only guard:** `tests/engine.field.mjs` also checks search `move/score` unchanged after `fieldDynamics()` / `analyze().fields` (no FD-09/FD-10 integration).

## Search / TT / qsearch audit gaps (ADR 0022, 0020)

| Area | Coverage | Notes |
|---|---|---|
| TT age/generation, no cross-root reuse | `tests/engine.audit2.mjs`, `tests/engine.audit311.mjs` | `TT_MAX_AGE=0` default, `ttMoveFor` age-checked, `search()` bumps generation. |
| Qsearch automatic draws terminal | `tests/engine.audit2.mjs` | 75-move/dead material/fivefold at ply>0. |
| Quiet checks boundary | `tests/engine.audit2.mjs`, `tests/engine.audit311.mjs` | qdepth==0, not in check, maxChecks/castling/prefilter cases. |
| Qsearch edge cases | `tests/engine.audit2.mjs` | in-check mate `-MATE+ply`, qdepth==0 stalemate -> 0, near-mate delta prune safety. |

## Additional code-referenced invariants (partial traceability)

| ID | Coverage | Notes |
|---|---|---|
| `SPG-INV-004` | `tests/engine.plans.mjs` | Named deterministic-ranking/reproducibility check. |
| `SPG-INV-005` | `tests/engine.plans.mjs`, `tests/engine.verify.mjs`, `src/engine/verify.mjs` (`verifyPlansLegal`) | Named legal-move containment checks; verify has teeth. |
| `SPG-INV-001/002/003/006` | `src/engine/plans.mjs` (design/implementation refs) | Referenced in plan generation: structural goals, legal candidate list, four-axis feasibility, plans-as-hypotheses/search-decides. Implementation traceability present; dedicated named invariant tests not enumerated in this snapshot. |
| `SCMF-INV-004/005/009/011/013` | `tests/scmf.invariants.mjs`, `tests/engine.explain.mjs` (SCMF-INV-005) | Named checks: make/unmake full-state restore, determinism, colour symmetry (search score), alpha-beta == minimax, terminal priority; explain determinism also named. |
| `SCMF-INV-008` | `tests/scmf.redundancy.mjs` | Redundancy/double-counting heuristic screen; not exhaustive proof. |
| `SCMF-INV-010` | `tests/scmf.metric.mjs` | Metric properties screen for structural distance components. |
| `SCMF-INV-012/019` | `src/engine/` code refs | Code-referenced; dedicated named test mapping not enumerated in this snapshot. |
| `UCT-INV-001/004/006/009/015/016/017/018/019` | `tests/engine.uncertainty.mjs`, `src/engine/uncertainty.mjs` | Named checks cover context, reproducibility, tactical uncertainty survival, no automatic penalty, model limits, status mapping, position version, no probability-from-uncertainty. Not exhaustive. |
| `UCT-INV-011` | `src/engine/uncertainty.mjs` (evidence provenance ref) | Code-referenced; named test mapping not fully enumerated in this snapshot. |
| `TG-INV-001..007` | `src/engine/topology.mjs` (`verifyTransitionGraph`, `TOPO_INVARIANT`), `tests/engine.topology.mjs` | Executable graph-invariant checks (endpoint validity, incidence consistency, beta1/Euler rank, closed fundamental cycles, cycle count, unique keys, ply bounds); exercised on synthetic/chess graphs. |
| `UCA-INV-001/002` | `src/engine/core.mjs` (design refs) | Single-position semantics/rule authority are foundational design invariants; no dedicated named test mapping enumerated in this snapshot. |

## Cross-Game research instrumentation (research-only, not coverage proof)

- Idea doc: `docs/theory/SUBIT_CHESS_ Cross_Game_Intelligence_v1.0.md` (non-binding, no strength claim).
- Step 2 read-only logger `results/cross_game_logger.mjs` and standalone test `tests/engine.cross_game_invariants.mjs` exercise ADR 0016/0019/0020/0022/0023 guardrails on a deterministic in-memory log (12 bounded records, PASS; **not** in `test:engine`).
- Step 3 adds `results/cross_game_clusters.mjs` and standalone `tests/engine.cross_game_clusters.mjs`: deterministic clustering guardrails (no scalar `U(P)`, no outcome/future-ply features, disjoint samples, deterministic rebuild). Step 4 adds `results/cross_game_probe.mjs` and `tests/engine.cross_game_probe.mjs`: strict no-cycle leakage controls for a read-only flip probe. Step 5 assessment is `results/cross_game_assessment.md`. All remain research-only, **not** executable mappings of theory invariant IDs; none reduces the 194-binding gap or changes defaults.
- These are **research logs**, not executable mappings of theory invariant IDs. They do not reduce the 194-binding traceability gap and do not change engine defaults.

## Explicit gaps

- Full theory-corpus invariant mapping (194 binding IDs referenced by ROADMAP) is **not complete**.
- SVF/SEARCH/SPG/SCMF/UCT/TG/UCA mapping above is **traceability-focused and partial**; not exhaustive proof.
- A.6-A.11 eval invariants: audit phase docs exist in `ver/subit_chess_v3.0.11/`; no executable invariant-ID mapping/coverage in `docs/`, `src/`, or `tests/`.
- Gate 1 partially covered by CI (`.github/workflows/ci.yml`: build-drift, SHA256, tests, release SHA256). Dedicated standalone generator now exists: `release/release_manifest.mjs` + `tests/release.manifest.mjs` (commit/tag, artifact+FEN suite hashes, canonical default-parameter hash, explicit no-certification/no-Elo notes; gitignored output). Cross-environment reproducibility proof and remote CI status are now attached: GitHub Actions run `46324684903` for commit `8e10acb` and run `46329027687` for the ADR 0024 commit `368f6d0` both completed `success`; Ubuntu Node 20/22 build checks logged the same `build OK: 87a38b18eafd91046f0ecbfd115505184a276c3e018f40a75acbcbd006b9a41d`, and engine/app/match-smoke jobs succeeded. The newer engine job also logged `smp_race: 53 passed, 0 failed`. Still missing: CI/release-asset wiring (needs explicit permission). Draft/usage: `docs/RELEASE_MANIFEST_DRAFT.md`. Cross-game Step 1 generator found `bench/fens/openings.epd` checksum drift (`CHECKSUMS` entry predated the 48-position expansion); with explicit user permission the entry was refreshed on 2026-11-28 and the regenerated manifest reports `checksumsMatch: true` (metadata correction only). A 2026-11-29 rebuild check found dev build drift (`49BF9DFA...C3D299` vs rebuilt `87A38B18...B9A41D`; default-off UCI options missing from committed HTML); artifact and `index.html` were rebuilt and committed, with `test:app`, `test:manifest` and regenerated manifest PASS. No eval/search default changed.
- External EPD/strength validation (Gate 5) and throughput gate (Gate 6) remain open.
- FD-09/FD-10 remain research/default-off; no eval/search integration claim.
- R-07/R-08 long-run concurrency/race/cancellation audit remains open. Bounded evidence now includes `tests/engine.smp.mjs`, `tests/engine.smp_stress.mjs`, the newly wired `tests/engine.smp_race.mjs` (foreign-context TT hint rejected, pre-armed cancellation rollback, start/stop cycles, injected helper `error`, malformed FEN; `53 passed, 0 failed` on three runs), and opt-in `tests/engine.smp_soak.mjs`. ADR 0024 records that helper failures are isolated: `createPool()` records `workerErrors` instead of rethrowing, and the whole `smp_worker.mjs` message handler including `setFEN()` is guarded. Still not proven: minutes-to-hours shared-TT contention, real (not injected) helper crash/OOM and stale-stop races, browser worker abandonment/watchdog, and full repetition-history correctness for helper-generated hints. Normal-path search/defaults unchanged.