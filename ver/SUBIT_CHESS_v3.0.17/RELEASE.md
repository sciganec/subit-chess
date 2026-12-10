# SUBIT-CHESS v3.0.17 — release snapshot

Date: 2026-12-09

| File | Size | SHA-256 |
|---|---:|---|
| `subit_chess_v3.0.17.html` | 672,852 B | `87A38B18EAFD91046F0ECBFD115505184A276C3E018F40A75ACBCBD006B9A41D` |

Artifact corresponds to `src/subit_chess_v3.0.17.html` / `index.html` from `npm run build` (15 bundled ES modules).

## Status

Consolidation release (`main` + `v3.0.16` strength line). **No external strength anchor is claimed.** Self-play A/B measurements and verification evidence are recorded in `CHANGELOG.md` and `docs/VERIFICATION_SNAPSHOT_v3.0.17.md`.

## Included

- **Consolidated strength & architecture:** `search.mjs`, `core.mjs`, `evaluate.mjs`, `index.mjs` from the v3.0.16 strength line (futility depth 2, null move 2/3/4, aspiration 15, knight outposts, conformance suite, Lazy SMP with ADR 0024 failure isolation, adaptive budget, Belnap FOUR, `Engine.explain`, `evolve.mjs`).
- **Field Dynamics (`src/engine/field.mjs`):** G4 2-complex discrete operators (`Grad`, `Div`, `Curl`), separate color channels, and `FD-INV-001..010` verified by `tests/engine.field.mjs` (eval FD hooks remain default-off).
- **Verification & audit hardening:**
  - `tests/engine.movegen_oracle.mjs`: 35,423 position checks + 450,794 perft nodes cross-checked.
  - `tests/engine.conformance.mjs`: 832,100 passed, 0 failed across 5,934 positions.
  - `tests/engine.smp_stress.mjs` (303/303) and `tests/engine.smp_race.mjs` (53/53, ADR 0024).
  - `tests/scmf.invariants.mjs`: `SCMF-INV-011` (`alpha-beta == minimax`) bounded to depth 2 on Kiwipete / depth 3 on remaining positions.

## Verification

```text
npm run build            -> SHA-256 87A38B18EAFD91046F0ECBFD115505184A276C3E018F40A75ACBCBD006B9A41D
npm test                 -> PASS (all 34 scripts, 106s)
npm run test:manifest    -> PASS (RELEASE MANIFEST OK)
npm run bench:engine     -> d6=9565/8/b1c3, d7=19319/28/d2d4, d8=81246/17/d2d4, total 110130
node bench/gauntlet_strength.mjs -> 11/12 PASS, 1 pre-existing fail (horizon b4c5 refutation at d=6; d=8 score=-43.29)
```

## Notes

- `audit_report.md` and `audit.md` in this directory are historical 2026-11-27 audit notes superseded by `docs/VERIFICATION_SNAPSHOT_v3.0.17.md`.
- Theory/spec materials under `docs/theory/`, `docs/spec/`, `docs/experiment/` are research-only/non-binding; no canonical SUBIT-∞ conformance claim.
