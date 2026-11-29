# SUBIT-CHESS Cross-Game Intelligence v1.0 (Research Idea)

**Status:** research idea only. **Non-binding. Not a release artifact. Not a canonical SUBIT-∞ conformance claim. Not a strength/Elo claim.**
**Date:** 2026-11-28
**Proposed path:** `docs/theory/SUBIT_CHESS_ Cross_Game_Intelligence_v1.0.md`
**Scope:** read-only research across independent standard-chess game records. No default behavior change is proposed here.

---

## 0. Definition

In this document, **cross-game intelligence** means the use of evidence aggregated across independent game records (opening family, time control, opponent class, observed decision flips) to *interpret* a later game. It does **not** mean:

- cross-variant transfer (the engine implements standard chess only);
- online weight learning or self-improvement (ROADMAP non-goal, blocked until Gates 1-3 close);
- within-search TT reuse across roots (ADR 0022: `TT_MAX_AGE=0`);
- scalar uncertainty blending/penalty (ADR 0019);
- structural/context move ordering (ADR 0023).

A "game" is a deterministic, provenance-tagged record containing seed, opening FEN, moves, per-ply search result, and terminal outcome if known. A later game may be annotated with cross-game context, but legality, terminal state, and move choice remain owned by the position and search.

## 1. Motivation

The shipped engine is single-position and per-search: plans are hypotheses, search decides (UCA-INV-005, ADR 0023). Cross-game evidence may reveal recurring structural patterns or calibration gaps that are invisible in one game. The honest first question is not "does this make the engine stronger?" but **"is there a reproducible, non-leaking signal across games at all?"**

Any later strength question is gated behind an accepted external anchor. `UCI_Elo` is Stockfish limited-strength mode, not human Elo.

## 2. Research questions

| ID | Question | Phase |
|---|---|---|
| RQ1 | Do per-game SVF vectors, plan hypotheses, and uncertainty profiles cluster by opening family / time control / opponent class? | 1 (descriptive) |
| RQ2 | Can cross-game context predict decision flips under fixed depth/time without changing search? | 2 (read-only predictive) |
| RQ3 | Is cross-game evidence calibrating (better separation of decisive vs uncertain positions) while keeping uncertainty as a vector? | 2 |
| RQ4 | If RQ1-RQ3 show signal, could one narrow transfer idea survive strict no-cycle A/B with defaults unchanged? | 3 (permission-gated) |

## 3. Binding constraints

- **ADR 0016:** repetition history is owned by the game position; cross-game context must not rewrite it.
- **ADR 0019:** no scalar `U(P)` blend/penalty; uncertainty components stay separate.
- **ADR 0020:** automatic draws are terminal, claimable draws are playable; cross-game annotation must not alter this.
- **ADR 0021:** worker/fallback/Memory semantics remain unchanged; no shared global learning state across games in the shipped engine.
- **ADR 0022:** `TT_MAX_AGE=0`; no cross-root TT reuse.
- **ADR 0023:** no structural/context move ordering. Reintroduction requires a new ADR and a fresh pre-registered A/B.
- **No default behavior change** without CI-cleared confirmatory evidence; no Elo/strength claim without an accepted external anchor.
- Research artifacts are research-only/non-binding; do not cite `docs/theory/81-99+` as strength proof.

## 4. Proposed read-only instrumentation

All fields below are for analysis logs only, gated by a default-off flag such as `research.crossGame.enabled=false`. No field is wired into `search()` move choice in this idea.

| Field | Purpose |
|---|---|
| `gameId`, `seed`, `openingFenHash` | Provenance and reproducibility |
| `ply`, `fenHash`, `legalMoveCount` | Position identity without storing user-local paths |
| `bestMove`, `score`, `depth`, `nodes` | Search outcome snapshot |
| `svfVector` (M,K,A,D,C,T,Q,R,X) | Structural state without scalarization |
| `uncertaintyVector` components | ADR 0019-safe uncertainty record |
| `planIds` | Plan hypotheses only, never ordering |
| `ttGeneration`, `repetitionState`, `drawState` | ADR 0016/0020/0022 safety checks |
| `terminalOutcome` if known | Labels for retrospective calibration only |

Manifest fields: config hash, parameter hash, corpus checksum (minimum: `bench/fens/openings.epd`), engine commit, Node version, platform. No network, no secrets.

## 5. Phases and kill criteria

### Phase 0 — Corpus and provenance

Build a small deterministic corpus from existing game logs / `bench/fens/openings.epd` plus self-play games recorded with fixed seeds.

- **Gate:** every record reproducible; corpus checksum recorded.
- **Kill:** provenance incomplete or position hashes mismatch.

### Phase 1 — Descriptive clustering

Compute cross-game similarity over SVF vectors, plan hypotheses, and uncertainty components. No shipped behavior changes.

- **Gate:** clusters stable across at least two seeds; no scalarization of uncertainty.
- **Kill:** clusters are seed artifacts or only reflect opening FEN identity.

### Phase 2 — Read-only predictive probe

Predict decision flips / uncertainty components out-of-sample. The probe never chooses a move.

- **Gate:** out-of-sample signal beyond a seeded baseline; no leakage from future plies.
- **Kill:** signal disappears under strict no-cycle split or comes from leaked outcome labels.

### Phase 3 — Default-off A/B candidate (permission-gated)

Only if RQ1-RQ3 pass. One idea, one ADR, strict no-cycle, default off; smoke then confirmatory A/B. Keep all tested candidates default off unless CI-cleared.

- **Kill:** CI spans 0, regression, or any ADR violation. No Elo claim from this phase.

### Phase 4 — External anchor

Strength language requires an accepted external anchor. This idea does not propose one.

## 6. Metrics and guardrails

- **Primary:** decision-flip prediction AUC / vector-wise calibration; uncertainty components reported separately.
- **Secondary:** cluster stability (e.g. adjusted Rand index across seeds), TT-generation safety, repetition/draw correctness.
- **Guardrails:** zero illegal moves, no TT cross-root reuse, no scalar `U(P)`, no move ordering from cross-game data, no throughput regression assumed.
- **Throughput:** must be measured (ROADMAP Gate 6), not inferred.

## 7. Roadmap alignment

| Gate | Relation |
|---|---|
| Gate 1 | Add cross-game corpus checksum/config hash to the release manifest draft if/when implemented. |
| Gate 4 | Add executable traceability for any new cross-game invariant; keep 194-binding gap explicit. |
| Gate 5 | No external validation claim without accepted anchor. |
| Gate 6 | Measure instrumentation overhead before considering any integration. |
| Gate 7 | Uncertainty driver remains bench-only; cross-game context must not steer shipped move choice. |

## 8. Deliverables (research-only)

- This document.
- Step 1 generated: `results/cross_game_manifest.json` via `results/cross_game_manifest.mjs` (non-binding, read-only; JSON is gitignored by `results/*.json`). It found a Gate 1 provenance gap: actual `bench/fens/openings.epd` SHA-256 `3A3CD1A815F2A951EC69DE16CE0AC602A562C35C6ED9539102922820C364AB98` vs the stale `CHECKSUMS` entry `50C024A4EDDBFBAE22E06400252EDFB5AC5DEC3E804A0EEFA864945BB8220338`; the 48-position expansion (`8264f32`) postdated the entry (`01a61af`). With explicit user permission (2026-11-28), `bench/fens/CHECKSUMS` was refreshed to the actual hash and its comment updated to 48 positions; regenerated manifest now reports `checksumsMatch: true`. This is a metadata correction only — no dataset, engine source, or default changed.
- Step 2 generated: `results/cross_game_logger.mjs` → gitignored `results/cross_game_games.json` (deterministic, default-off, no engine behavior change; default run `games=2, plies=8, depth=3` → `16` records).
- Step 2 generated: `tests/engine.cross_game_invariants.mjs` (standalone, **not** in `test:engine`; read-only ADR 0016/0019/0020/0022/0023 guardrail checks, PASS with `12` bounded records).
- Step 2 evidence: `results/cross_game_step2_evidence.json` (gitignored; factual run provenance/results, kept separate from `test_hardening_optin_evidence.json`).
- Step 3 generated: `results/cross_game_clusters.mjs` → gitignored `results/cross_game_clusters.json` + standalone `tests/engine.cross_game_clusters.mjs` (not in `test:engine`; PASS).
- Step 4 generated: `results/cross_game_probe.mjs` → gitignored `results/cross_game_probe.json` + standalone `tests/engine.cross_game_probe.mjs` (not in `test:engine`; PASS; verdict `no-out-of-sample-signal`).
- Step 5 generated: `results/cross_game_assessment.md` (factual, non-binding; decision: stop at research-only, do not open Step 6).
- **No change to `src/engine/*`** until a narrow ADR and pre-registered A/B are explicitly approved.

## 9. Explicit non-claims

- Not a release certification.
- Not a canonical SUBIT-∞ conformance claim.
- Not evidence of strength, Elo gain, or accepted external anchor.
- Not permission to change defaults, wire cross-game context into search, or reintroduce structural/context ordering.
- Research-only and non-binding; all positive outcomes remain factual observations until separately gated.

## 10. Prospect assessment (2026-11-28, subjective priors — not measured evidence)

| Outcome | Prior range | Reading |
|---|---:|---|
| Read-only instrumentation / audit value | 0.65-0.75 | Moderate-high. Cross-game logs would expose provenance, calibration gaps, and ADR-safety issues that single-position tests miss. |
| Stable cross-game structural clusters | 0.35-0.50 | Uncertain. Plausible for opening-family motifs, but likely confounded by seed, opponent class, and time control. |
| Leakage-free decision-flip prediction | 0.20-0.35 | Low-moderate. Requires strict no-cycle split; outcome labels and future plies must stay out of features. |
| CI-cleared positive default-off A/B | 0.05-0.15 | Low. Even if signal exists, ADR 0019/0022/0023 leave very little legal wiring path into shipped move choice. |
| Near-term accepted external strength claim | ~0 | Blocked until an accepted external anchor exists. No Elo/strength language from this idea. |

Rationale: current engine evidence is strong for correctness/boundedness (engine suite PASS, opt-in oracle/soak PASS) but weak for transfer-to-strength; all recent A/Bs have CIs spanning 0; Gate 4 mapping is partial (48 code-ref IDs, not 194 binding IDs). Cross-game context is therefore **worth measuring as research**, but **unlikely to change default behavior soon**.

**Recommendation:** keep default-off. Proceed only with Phase 0-2 (provenance, clustering, leakage-free read-only probe). Do not start Phase 3 without a narrow ADR, fresh pre-registration, and explicit user permission.

## 11. Execution roadmap (research-only, permission-gated)

| Step | Scope | Artifact | Gate to continue | Stop / kill criterion |
|---|---|---|---|---|
| 0. Scope freeze | Confirm read-only, default-off, standard chess only; no online learning, variants, TT reuse, or move ordering | This document + explicit user note | Research-only intent confirmed | Any request to wire into search without a new ADR |
| 1. Provenance harness | Deterministic corpus from `bench/fens/openings.epd` + seeded self-play logs; config/params/corpus hashes | `results/cross_game_manifest.json` generated (**gate passed after CHECKSUMS metadata correction**) | Every record reproducible; checksums match | Provenance gaps or hash mismatch (none current) |
| 2. Read-only logger | Default-off instrumentation; no `src/engine/*` behavior change | `results/cross_game_logger.mjs` → gitignored `results/cross_game_games.json` + `tests/engine.cross_game_invariants.mjs` (PASS, 12 records) | Legality / TT / draw / repetition invariants PASS; default flags off (met) | Any ADR 0016/0019/0020/0022/0023 violation (none observed) |
| 3. Descriptive clustering | SVF-vector / plan / uncertainty-component clusters; seed stability | `results/cross_game_clusters.mjs` → gitignored `results/cross_game_clusters.json` + `tests/engine.cross_game_clusters.mjs` (PASS) | Two disjoint opening samples; no scalarization (met, **weak** signal) | Seed artifact or opening-FEN-only leakage (not observed) |
| 4. Predictive probe | Out-of-sample decision-flip and vector-wise calibration; strict no-cycle split | `results/cross_game_probe.mjs` → gitignored `results/cross_game_probe.json` + `tests/engine.cross_game_probe.mjs` (PASS) | Signal beyond seeded baseline; no future-ply/outcome leakage (guardrails met) | No signal or leakage detected — **verdict: no out-of-sample signal** |
| 5. Decision review | Factual summary; decide whether to stop or propose a narrow ADR | `results/cross_game_assessment.md` (factual, non-binding) | Explicit user approval to open Step 6 (not given) | No approval → **stop at research-only (current decision)** |
| 6. ADR + A/B (optional) | One isolated idea, new narrow ADR, default-off, pre-registered strict no-cycle A/B | ADR doc + bench report | CI-cleared confirmatory result; no ADR violation | CI spans 0 or regression → keep default off |
| 7. External anchor (optional) | Separate validation track; no strength language until accepted | Anchor assessment doc | Accepted external anchor | No anchor → no Elo/strength claim |

Steps 0-4 are safe to prepare as research artifacts. Steps 5-7 require explicit user permission and do not authorize default behavior changes by themselves.

### Current execution status (2026-11-28)

- Steps 0-2 completed as research artifacts. Step 2 guardrails PASS (`node tests/engine.cross_game_invariants.mjs`, 12 bounded records) with all research flags default-off and no `src/engine/*` change.
- Step 1 gate is now **passed**: the `bench/fens/CHECKSUMS` entry was refreshed to the actual 48-position `openings.epd` hash with explicit user permission (metadata only); the regenerated manifest reports `checksumsMatch: true`. Steps 3-5 were prepared while the gap was recorded; they are unaffected by the correction.
- Step 4 completed (`node results/cross_game_probe.mjs`, `node tests/engine.cross_game_probe.mjs` PASS): strict no-cycle A→B and B→A split, same-FEN depth-flip target, no outcome/future features. Verdict **no-out-of-sample-signal** (validation accuracy below majority baseline in both directions); training AUC exceeds validation, consistent with overfitting. No thresholds were tuned to obtain a positive result.
- Step 5 completed: `results/cross_game_assessment.md` records the factual outcome and the decision to **stop at research-only**. Step 6 (ADR + A/B) is not opened; it requires explicit permission, a narrow new ADR, and fresh pre-registration.
- No ADR, A/B, default change, external anchor, or strength claim has been made.
- Decision check 2026-11-28 (superseded): the checksum gap was initially accepted for research-only purposes without modifying `CHECKSUMS`, and the filename (with the space) was kept per user decision. Explicit permission was granted later the same day; `CHECKSUMS` has now been corrected and the current filename remains unchanged.
- Step 3 completed (`node results/cross_game_clusters.mjs`, `node tests/engine.cross_game_clusters.mjs` PASS): two disjoint 24-opening samples, 144 records each; k-means on SVF + 8 separate uncertainty components + plan profile; ARI vs a current-position pawn-structure family label. 5 of 10 views are directionally stable above the seeded-random baseline, but **all are weak** (min-sample ARI 0.014-0.076, max single-sample 0.088) and family cardinality differs (29 vs 18). This is a weak descriptive observation, **not** strength evidence and not authorization for any search/default change.
