# SUBIT-CHESS v3.0.18 — release snapshot

Date: 2026-12-09

| File | Size | SHA-256 |
|---|---:|---|
| `subit_chess_v3.0.18.html` | 672,852 B | `BFF9298F6A5D641C2A1D34BB9CB06C7FBC979738E939E476E825B1FC17C1DF72` |

Artifact corresponds to `src/subit_chess_v3.0.18.html` / `index.html` from `npm run build` (15 bundled ES modules).

## Status

Formal release (`3.0.18`, carrying forward the consolidated `v3.0.17` code + ADR 0024 SMP helper failure isolation + verification/audit hardening; bumped to `3.0.18` because tag `v3.0.17` already existed on commit `dbb0737`). **No external strength anchor is claimed.** Self-play A/B measurements and verification evidence are recorded in `CHANGELOG.md` and `docs/VERIFICATION_SNAPSHOT_v3.0.17.md`.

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
npm run build            -> SHA-256 BFF9298F6A5D641C2A1D34BB9CB06C7FBC979738E939E476E825B1FC17C1DF72
npm test                 -> PASS (all 34 scripts)
npm run test:manifest    -> PASS (RELEASE MANIFEST OK)
npm run bench:engine     -> d6=9565/8/b1c3, d7=19319/28/d2d4, d8=81246/17/d2d4, total 110130
node bench/gauntlet_strength.mjs -> 11/12 PASS, 1 pre-existing fail (horizon b4c5 refutation at d=6; d=8 score=-43.29)
```

## Notes

- Theory/spec materials under `docs/theory/`, `docs/spec/`, `docs/experiment/` are research-only/non-binding; no canonical SUBIT-∞ conformance claim.
