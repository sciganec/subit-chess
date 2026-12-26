# SUBIT-CHESS v3.0.20 — release snapshot

Date: 2026-12-26

| File | Size | SHA-256 |
|---|---:|---|
| `subit_chess_v3.0.20.html` | 763,660 B | `952297EB0C36999F05635BB89F7F9F947CB0B845BE155B42E46296F702374321` |

Artifact corresponds to `src/subit_chess_v3.0.20.html` / `index.html` from `npm run build` (17 bundled ES modules).

## Status

Maintenance & consolidation release packaging all post-v3.0.19 work plus repository cleanup. **No engine default behavior changes and no new Elo/strength claim.**

## Included

- **Repository cleanup:**
  - Removed temporary local artifacts (`reports/`, `bench/nn/indep_*.jsonl`, `results/sprt_gravity_2026-12-20.log`, `.freebuff/`).
  - Updated `.gitignore` (split `.vscode/` and `__pycache__/`, ignored `bench/nn/*.jsonl`).
  - Removed byte-identical duplicates in `docs/` (`80_SUBIT_CHESS_SELF_REFLECTIVE_INTELLIGENCE_PROTOCOL.md`, `methods_test_results.json`) and archived one-off scripts (`bench/archive/`).
  - Removed historical HTML build copies from `ver/` (retained in git tags and GitHub Releases) and replaced `src/subit_chess_v3.0.19.html` with `src/subit_chess_v3.0.20.html`.
- **Post-v3.0.19 work included:** UCI quit/EOF hang fix, parallel `--workers` match/SPRT harness, SPSA tuner (`bench/spsa.mjs`), Phase 1 screen artifacts, Agent B audits, KPK bitbase (default off), and opening book (`OwnBook`, default off).

## Notes

- Theory/spec materials under `docs/theory/`, `docs/spec/`, `docs/experiment/` are research-only/non-binding; no canonical SUBIT-∞ conformance claim.
