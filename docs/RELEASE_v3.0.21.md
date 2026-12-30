# SUBIT-CHESS v3.0.21 — release notes

**Date:** 2026-12-30
**Previous:** v3.0.20 (2026-12-26)
**Theme:** measured strength. Every default change in this release passed a
paired-match gate (screen + confirmation, 300 paired games); every rejected
candidate is recorded with its numbers in `docs/ELO_ROADMAP.md`.

## Strength changes (defaults)

| Change | Gate | Result |
|---|---|---|
| Aspiration window 15 → 30 | 300 paired @200 ms/move | 57.5%, ≈ +50 Elo self-play |
| Time-budget hardCap 3.0 → 1.5 | 300 paired @200 ms/move | 54.7% at less mean time (191 vs 199 ms/move), ≈ +33 Elo |
| Leaf-loop speed work | identical node counts | ≈ +5% NPS |

Combined confirmed self-play gain: on the order of **+60–80 Elo** against
v3.0.20 defaults (the two gates do not add linearly). The roadmap target
was +50–100 confirmed Elo; it is met.

## External anchor

Stockfish 19, `UCI_LimitStrength`, levels 2200/2400/2600, 40 games per
level (20 openings × both colors), 300 ms/move for both engines:

| Level | 2026-12-28 (v3.0.20) | 2026-12-29 (window 30) | 2026-12-30 (+ hardCap 1.5) |
|---:|---:|---:|---:|
| 2200 | 58.8% | 63.7% | 68.8% |
| 2400 | 36.2% | 46.2% | 42.5% |
| 2600 | 41.2% | 37.5% | 25.0% |

Working point ≈2360 before, ≈2380–2400 after, in Stockfish `UCI_Elo`
terms at 300 ms/move — not a human/FIDE/CCRL rating. Per-level noise at
40 games is ≈±80 Elo, so the anchor cannot resolve the individual gains;
the paired self-play gates are the sharper instrument at this throughput.
Raw games: `bench/results/anchor-2026-12-29/`, `bench/results/anchor-2026-12-30/`.

## Measurement integrity

- `bench/fens/openings-large.epd`: 600 unique opening positions (random
  6–8 ply lines, seed 20261228, |eval| ≤ 100 cp at Stockfish depth 8,
  deduplicated by board+side).
- Paired scheduling in `bench/match.mjs`: games 2k/2k+1 share one opening
  with colors swapped (`tests/bench.match_parallel.mjs`).
- Scale-probe rule: before a long match or SPSA run, verify at fixed depth
  that the parameter can move the result at the chosen budget. Three
  silent screens (captureHist/contHist at scale 1, margin SPSA at 4k
  nodes) motivated it.

## Added, no strength claim

- **C64-TRIT telemetry** (`src/engine/c64trit.mjs`): pure adapter from
  ContextProfile to the C64 endpoint, ternary route enumeration, telemetry
  records per `docs/spec/SUBIT-CHESS-SUBIT-TRIT-v0.1.md` §6. Tests:
  `tests/engine.c64trit.mjs`, 101,670 checks, including fixed-depth
  non-regression (identical move/score/nodes). Search, evaluation and TT
  untouched; latent routes are not observations; no Elo claim.

## Rejected with confirmation (defaults unchanged)

captureHist and contHist (inert at scale 1; node savings do not convert),
singular extension, ProbCut, hanging, gravity, lmrLog/iir/historyMalus,
eval-weight SPSA, margin SPSA, Texel distillation to Stockfish labels
(35–39.5% screens), outcome-labelled Texel (19.0% screen), TT 2^20,
reserve time budgets (all overspend mean time ~11%), rfp 150/180 and
aspiration window 22/40 retested under hardCap 1.5, mobility ablation
(paradox resolved: narrow-window interaction; mobility stays on).

The engine is at a local optimum with respect to its existing hooks,
weights and margins. A further step needs a new evaluation architecture
or a much larger match budget to certify small effects.

## Verification

- `npm run test:engine` and `npm run test:app` — see release commit.
- Bundle rebuilt with `npm run build` (`src/subit_chess_v3.0.21.html`).
