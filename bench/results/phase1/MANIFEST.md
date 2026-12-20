# Phase 1 hook screens — artifacts and provenance

Protocol (fixed for every hook, not changed after the fact): `node bench/match.mjs --a <hook> --b base --nodes 25000 --games 150 --seed {41,42} --suite bench/fens/openings.epd --variety --quiet --out <file>`; paired colours (game i: A is White when i is even), deterministic by nodes/seed; two series per hook (seeds 41 and 42, same opening suite shuffled by seed, so every hook sees the same openings); one hook at a time on the 2-core build container, nothing else running. Both sides are the same build: the hook is switched on through the named config in `bench/match.mjs` (`base` = shipped defaults). Reports: `node bench/series_report.mjs a.json b.json` (W/D/L re-derived from the stored games; Elo from the mean score; CI = score ±1.96·SE mapped through the Elo curve, plus match.mjs's symmetric band; SPRT LLR trinomial, window [0, 15], α=β=0.05, **computed after the fact on the pooled games — a fixed-size test, not a sequential SPRT**).

## captureHist (`capthist`: `search.captureHist {enabled: true, scale: 1}`)
- Engine commit under test: **d400a74** (`main` after the r0-r1 merge, 2026-12-19 19:20 -05:00); runs 19:3x–19:59. Base = same commit, same tree, default config (A/B inside one build). The working branch `work/screen-capthist` (aecae05) differs from d400a74 by docs only (`CHANGELOG.md`, `docs/ROADMAP.md`).
- Series 1: seed 41, 69W 28D 53L (55.3 %, Elo +37 [−13, +89], LLR 0.68). Series 2: seed 42, 55W 32D 63L (47.3 %, −19 [−69, +31], LLR −0.62). Both series: identical options (150 games, 25,000 nodes, depth cap 5 unused, suite, variety, maxPlies 300), 0 game errors.
- Pooled: 124W 60D 116L, 51.3 %, **Elo +9, 95 % CI [−26, +45]** (±35 symmetric), LLR 0.08 inside [−2.94, 2.94] → **INCONCLUSIVE** (neither H0 nor H1). The two series disagree by 56 Elo (their intervals overlap), so the pooled interval is probably optimistic. No strength claim.
- Artifacts: `capthist_s41.json.gz`, `capthist_s42.json.gz` (full per-game records incl. moves), `capthist_s41.log`, `capthist_s42.log` (per-opening tables). Reproducibility re-check: see below.

## cont1 (`cont1`: `search.contHist {enabled: true, scale: 1}`)
- Series 1: seed 41, 66W 21D 63L (51.0 %, Elo +7 [−45, +59], LLR −0.01). Series 2: seed 42, 52W 45D 53L (49.7 %, −2 [−49, +44], LLR −0.26). Pooled: 118W 66D 116L, 50.3 %, **Elo +2, 95 % CI [−33, +37]**, LLR −0.25 inside [−2.94, 2.94] → **INCONCLUSIVE**; effect indistinguishable from 0. Artifacts `cont1_s41/42.json.gz|log`. Commit under test: aecae05 (engine identical to d400a74); base = same build.
- The first launch (20:02) was lost when the build container restarted at ≈20:15 (no output files; no results existed). It was relaunched unchanged at 20:22:17 on commit **aecae05** (engine files identical to d400a74). Only the complete re-run is reported.

## Earlier screens of the same protocol (kept for the record; artifacts included)
These were run before this manifest existed, on `main` after `1fc984f`–`d66d9c1` (ep-Zobrist fix merged; later commits touched UCI/docs only, no search or eval code), same protocol and seeds. Verdicts are the after-the-fact pooled trinomial LLR vs window [0, 15]; "CI excludes 0" is stated separately because it is not an SPRT decision.
| hook (config) | pooled W/D/L | score | Elo [95 % CI] | LLR | verdict |
|---|---|---|---|---|---|
| improving | 79/73/148 | 38.5 % | −81 [−117, −47] | −4.39 | **H0** (rejects ≥ +15) |
| nmpd4 (null move from depth 4) | 96/73/131 | 44.2 % | −41 [−76, −7] | −2.38 | inconclusive by LLR (lower bound −2.94 not crossed); CI excludes 0 → treated as negative, dropped |
| kdtuned (kingDanger scale 0.5065, SPSA-tuned) | 94/37/169 | 37.5 % | −89 [−128, −52] | −4.05 | **H0** |
| gravity | 121/48/131 | 48.3 % | −12 [−48, +24] | −0.85 | inconclusive |
| capthist | 124/60/116 | 51.3 % | +9 [−26, +45] | 0.08 | inconclusive |
| cont1 | 118/66/116 | 50.3 % | +2 [−33, +37] | −0.25 | inconclusive |
`bench/series_report.mjs` regenerates every row from the artifacts (`zcat x_s41.json.gz > a.json` …).

## Reproducibility check (captureHist)
Re-running the first 8 games of series 1 (`--games 8 --seed 41`, 2 workers) reproduced all 8 games bit-for-bit (score, opening, colours, ply count, node count, move list). The stored summaries equal the values recomputed from the stored games for every series above. Not re-run: the full 300 games (≈ 65 min each).
