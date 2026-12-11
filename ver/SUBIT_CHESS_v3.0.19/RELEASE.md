# SUBIT-CHESS v3.0.19 — release snapshot

Date: 2026-12-10

| File | Size | SHA-256 |
|---|---:|---|
| `subit_chess_v3.0.19.html` | 724,873 B | `D687F18D451A3D2DB6C61317F3C1EC9234880E77E1AAF74198F91F952FA5BFF1` |

Artifact corresponds to `src/subit_chess_v3.0.19.html` / `index.html` from `npm run build` (15 bundled ES modules). Release commit: `2de61c1` (tag `v3.0.19`).

## Status

Formal release (`3.0.19`, audit v3.0.19 implementation pass, evidence-first). **No external strength anchor is claimed. No Elo/strength claim.** New search/eval hooks are default-off; default behavior unchanged.

## Included

- **Phase 0/1 (measurement + safe speed):** `bench/match.mjs` SPRT + `--nodes`; pawn-structure hash cache in `evaluate.mjs`; TT-move probe before move generation in `search.mjs` with `Position.isPseudoLegalTTMove()` guard and legality fallback.
- **Phase 2/3 hooks (default-off):** `search.improving`, `search.historyGravity`, 1-ply `contHist`, 2-ply `cont2Hist`, `captureHist`, pawn `corrHist`, `probCut`, `singular` (excluded-move verification path), TT `probeInfo()` helper. `improving` affects RFP/futility/LMP only when explicitly enabled.
- **Eval hooks (default-off):** `eval.hanging`, `eval.pawnThreat`, nonlinear `eval.kingDanger` table (existing `kingZone` preserved).
- **Tests:** `engine.search_regressions` updated (TT pseudo-legal guard + default-off knobs lock), `engine.eval` (pawn hash exactness/symmetry), `engine.driver` (version/nodes/SPRT harness).

## Verification (this pass)

- `node --check` on changed engine/bench/test files: PASS.
- `node tests/engine.driver.mjs`: PASS.
- `npm run -s test:engine`: PASS.
- Full `npm test` / external UCI-anchor SPRT gauntlet / texel-SPSA calibration: not run in this pass.

## Not included / next

- No CI/release workflow changes.
- No default-on behavior changes; no Elo/strength claim.
- External anchor SPRT/gauntlet, texel/SPSA calibration, incremental move picker/bitboard refactor, and NNUE remain separate evidence/implementation tracks.
