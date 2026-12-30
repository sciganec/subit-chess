# Elo roadmap (2026-12-28)

Goal: raise measured playing strength from the 2026-12-28 anchor
(`docs/ANCHOR_2026-12-28.md`: ≈2250–2540 in Stockfish `UCI_Elo` terms at
300 ms/move, working point ≈2360) by **+50 to +100 Elo of confirmed self-play
gain**, then re-anchor externally. Every step has a pre-registered gate and a
kill criterion, per the project principles in `docs/ROADMAP.md`: evidence over
ambition, no new mechanisms until the current one is measured, a hook that
fails its gate stays off and the result is recorded either way.

Status legend: `[ ]` todo · `[~]` running · `[x]` done · `[-]` killed/recorded.

## Phase 0 — measurement integrity (prerequisite for every claim below)

The Agent B audits (B-02/B-04) showed the old harness pseudo-replicated games
(48-position suite cycled, colour by index parity). The current suite has 53
openings, so a match longer than 106 games still repeats (position, colour)
pairs deterministically. No SPRT verdict above that size is valid until this
phase closes.

- [x] Expand the opening suite to ≥500 unique, deduplicated positions
      (random 6–8 ply lines filtered to |eval| ≤ 100 cp, families recorded),
      checksummed, as `bench/fens/openings-large.epd`.
- [x] Paired scheduling: adjacent colour pairs per opening (pair = unit of
      independence), pentanomial statistics for SPRT (variance-aware GSPRT,
      B-04 conditions, cap ≥2500 pairs for confirmatory runs).
- [ ] Checkpoint every finished game to JSONL in match/anchor runners
      (a restart must lose at most the games in flight).
- [ ] Base-vs-base calibration on the new suite: score CI must cover 50%.

Gate: calibration passes and a 300-game match contains 300 unique
(position, colour) games. Kill: none — infrastructure.

**Scale-check rule (added 2026-12-28 after three silent runs):** before any
long match or SPSA, verify the parameter can move the result at the chosen
budget — a fixed-depth node probe or a 2-iteration smoke with the actual step
size. captureHist scale, contHist scale 1, and SPSA with default R=0.2 (theta
moved ~1 margin unit in 10 iterations) all produced flat runs that looked
like engine properties but were instrument scale. Margin SPSA restarted with
R=3; theta moves ~10-20 units in the first iterations.

## Phase 1 — captureHist: tune, then confirm (best ready candidate)

Evidence: `capthist` (scale 1) scored 51.3%, ≈+9 Elo, 95% CI [−26, +45] over
300 games at 25k nodes/move — not negative, not proven. `cont1` is second
(50.3%, ≈+2 [−33, +37]).

- [-] SPSA `search.captureHist.scale` (flat, see finding below) (init 1, c 0.3, range 0.1–3) on
      `--base capthist`, 48 games/iteration, screening nodes, ≥60 iterations,
      trajectory logged and resumable (`bench/spsa.mjs`).
- [ ] Confirmation: tuned scale vs base, 25k nodes/move, ≥1000 paired games
      on the Phase-0 suite (or SPRT elo0 0 / elo1 10–15, α=β=0.05).
- [ ] Gauntlet + mate suite regression check before any default change.
- [ ] Repeat the same two steps for `cont1` scale; then test
      capthist+cont1 together once (gains are not additive).

**Phase 1 finding (2026-12-28, first SPSA run):** SPSA of `captureHist.scale`
around 1 is flat — 25 iterations, plus-side scores 46.9–53.1%, theta unmoved
(1.000 → 0.996). Root cause is scale, same family as the gravity defect: the
ordering bonus is `(capHist / HISTORY_MAX) * tactic * 0.2 * scale`, capHist
entries are O(depth^2) updates in a sparse table, so at scale 1 the bonus is
~15 ordering points against capture-ordering gaps of hundreds. A depth-6 node
probe (24 positions) confirms: scale 1 −1.0% nodes, 32 +0.3%, 128 +2.0% vs
off — no ordering-efficiency gain at any scale. `contHist` is different:
scale 1 is likewise inert (+0.1% nodes), but scale 8/32/128 give
−3.3%/−6.1%/−4.6% nodes at fixed depth. Phase 1 therefore pivots to
**contHist at effective scale (~32)**: fixed-node screen, then fixed-time
match (ordering efficiency only converts to Elo through depth at fixed time),
then the confirmation gate above. captureHist needs a redesign (malus,
denser index, realistic normalisation) before it is worth another match;
it moves to Phase 2.

**contHist scale-32 screen (2026-12-28): negative, not adopted.**
100 paired games at 10k nodes/move on the large suite: 39W/16D/45L, 47.0%
(≈−21 Elo, CI ±63). 60 paired games at 200 ms/move: 24W/9D/27L, 47.5%
(≈−17, CI ±82). Pooled 160 games ≈47.2%. The −6% node saving at fixed depth
does not convert to score at fixed nodes or fixed time at this sample size;
there is no positive signal to confirm. contHist stays off; a gentler scale
(8) or cont+cont2 combined would need a fresh hypothesis, not a bigger match
of the same one. Phase 1 closes here; next is Phase 3 margin tuning, with
Phase 2 scale fixes in between as code work.

Gate: SPRT accepts H1 (or confirmation CI lower bound > 0) and no regression
→ enable by default, record in CHANGELOG. Kill: H0 / CI upper bound < +10
after confirmation → stays off, record, move to Phase 2.

## Phase 2 — fix defective scales, then screen the remaining hooks

Do not screen these as-is; the audit found implementation-scale defects that
make a match result uninterpretable:

- `historyGravity`: ordering weight cut ~64× (cap 16384 vs `HISTORY_MAX`
  2^20) and confounded — the cap also applies to cont/cont2 updates but not
  captureHist. Fix units, isolate, then 2×2 factorial gravity × contHist.
- `corrHist`: effectively inert (±1 cp max), not cleared between games, no
  match config. Fix scale and lifecycle first.
- `hanging`: likely scale issue (weight 10 × MATERIAL in centipawns =
  3200–9000 cp penalty). Rescale candidates 0.03 / 0.1 / 0.3.
- `singular`: `doubleMargin` never read; `probCut`: depth is a minimum, not
  the verification depth. Fix semantics, add trigger audits (a hook that
  never triggers in the suite proves nothing).

- [ ] Scale/semantics fixes behind default-off flags, unit tests for enabled
      behaviour (today only a default-off invariant is tested).
- [ ] Screen each at 300 games / 25k nodes: cont12 (with cont2-only split),
      probcut, singular, hanging (per rescale), pawnthreat, gravity-fixed.
- [ ] Survivors (CI not clearly negative) → SPSA + Phase-1-style confirmation.

Gate/kill per hook as in Phase 1. Already killed, do not retest as-is:
`improving` (−81), `nmpd4` (−41), tuned `kingDanger` (−89), leaf KPK
(−23 [−57, +11]), structural/context ordering (ADR 0023).

**Phase 2 screens (2026-12-28, 100 paired games @10k nodes, large suite):**
- singular extension: 43W/14D/43L, 50.0% — exactly neutral, stays off.
- ProbCut: 44W/12D/44L, 50.0% — exactly neutral, stays off.
- hanging rescaled to 0.1 (penalty ~32cp per hanging knight instead of
  3200cp at weight 10): **44W/19D/37L, 53.5% (approx +24 Elo, CI +-62)** —
  first positive screen of the roadmap. Caveat: eval cost +9% ms/move, so
  confirmation must include fixed time, not only fixed nodes. Confirmation
  launched: 200 paired @10k nodes (fresh seed) + 100 paired @200ms.
- gravity node probe: enabling costs +2.2% nodes at depth 6, independent of
  max (16384..2M identical) — not screened, likely harmful to ordering.

**hanging 0.1 confirmation (2026-12-28): not confirmed, stays off.**
200 paired @10k nodes fresh seed: 77W/36D/87L, 47.5% (approx -17, CI +-44).
100 paired @200ms: 42W/16D/42L, 50.0%. Pooled with the screen, 300 fixed-node
games score 49.5% — the +24 screen was noise. Eval cost is real (+12%
ms/move at fixed nodes), so even a neutral hanging term is a small loss at
fixed time. Phase 2 closes with no adoption: singular, probCut, gravity,
contHist, captureHist, hanging all neutral-or-worse at correct scale.
Remaining levers are Phase 4 (NPS: evaluateFast is ~21% of profile) and
Texel-style eval-weight tuning on independent positions, not more hooks.

## Phase 3 — tune what already plays

- [ ] SPSA over existing search parameters (LMR constants, RFP/futility
      margins, NMP reduction, aspiration window, qsearch max checks),
      one family at a time, screened cheaply, **confirmed at 25k
      nodes/move** — the `kingDanger` lesson is that 5k-node tuning cannot
      even see direction when the term is wrong.
- [ ] Texel-style eval-weight tuning on independent positions (≤2 per game)
      with game-result labels and a held-out split; adopt only if held-out
      loss beats the handcrafted baseline and a confirmation match agrees.

Gate: each adopted vector passes the Phase-1 confirmation rule. Kill: no
held-out win / H0 → keep current constants, record.

**Margin SPSA candidate (2026-12-28): rejected at confirmation screen.**
SPSA (R=3, 40 iters x 32 games @4k nodes) moved rfp.margin 120->134.7,
futility.margin 120->85.0, aspiration.window 15->9.7. Confirmation screen,
200 paired games @10k nodes on the large suite, fresh seed: 69W/42D/89L,
45.0% (approx -35 Elo, CI +-43). Upper bound below the +10 gate; defaults
unchanged. Lesson: SPSA at 4k nodes overfits its own noise for margins whose
effect grows with depth; any future margin tuning screens at >=10k nodes and
confirms before adoption, exactly as the gate requires.

**Eval-weights SPSA (2026-12-29): rejected at confirmation.**
SPSA (40 iters x 32 games @10k nodes, R=2) moved mobility N 4->5.34,
B 3->3.15, R 2->1.11, Q 1->1.46, bishopPair 30->37.8, doubled 14->13.3,
isolated 16->10.8, outpost 35->32.8, direction stable from iteration ~3.
Confirmation: 200 paired @10k nodes 81W/38D/81L = 50.0%; 100 paired @200ms
35W/17D/48L = 43.5%. Defaults unchanged. Pattern across Phases 1-3: at this
throughput (~4 games/min at 25k nodes) self-play cannot certify gains below
~20 Elo, and every ready hook/weight vector is within noise of the current
defaults. Remaining levers with non-noise expected value: NPS (incremental
PST/material), search-structure screens not yet run on the paired suite
(lmrLog, iir, historyMalus), and Texel on independent positions.

## Phase 4 — speed (NPS → depth)

Depth 5 vs 4 scored 79% in self-play, so throughput is the largest single
lever. Profile (depth 8): `evaluateFast` ~21%, quiescence/movegen/scoreMoves
~11% each, `isAttacked` ~8%.

- [ ] Incremental evaluation / mobility masks; allocation removal in the hot
      path; TT/probe micro-opts. Accept only with ≥5% measured NPS gain over
      alternating runs, identical nodes/move where behaviour must not change,
      full test suite + fuzz clean.
- [ ] Bitboards only if a whole-node prototype (movegen+make+attack test)
      shows ≥1.5×; attack functions alone give ≈1.15× by Amdahl — under the
      kill threshold.
- [ ] Re-measure strength at fixed time (not fixed nodes) after any speed
      change: NPS gain that does not convert to score is not Elo.

**Phase 4 first step (2026-12-28): +~5% NPS, identical search.**
Profile at depth 7 (12 large-suite positions): evaluateFast 20.8%,
generateMoves 13.6%, scoreMoves 10.5%, isAttacked 8.0%, quiescence 7.9%.
`tables()` built a signature string at every leaf (~3.1% + GC); replaced with
numeric material compare preserving AUD-311-11 invalidation. scoreMoves
hoists see/captureHist config out of the move loop. Alternating benchmark,
identical node count (1,711,527): 130.1k -> 135.7k nps in the paired run,
138-139k in repeat runs vs 123.6-130.3k baseline. engine.eval and
engine.audit311 tests pass. Next NPS targets: generateMoves allocations,
maxAttackedVictim per quiet move (3.2%), isAttacked.

## Phase 5 — endgame and loss-driven fixes

- [ ] KPK bitbase as root-only probe (leaf version already measured
      negative); Syzygy-style exactness only where games actually reach it.
- [ ] Classify real losses vs Stockfish (ACPL, horizon/quiet-refutation
      traps, `bench/classify_losses.mjs`, `bench/acpl.py`) into regression
      positions; fix confirmed patterns, not anecdotes.

## Phase 6 — re-anchor and claim

- [ ] External anchor at 1 s/move (or clock play), ≥40 pairs per level,
      plus one independently rated open-source engine as a second anchor, so
      the number stops depending on a single miscalibrated `UCI_Elo` scale.
- [ ] Publish the anchor next to this roadmap; claim only what the interval
      supports, in the opponent's scale, with the time control named.

## Closed paths (reopen only with new evidence/budget)

- NNUE: dropped 2026-12-19; needs ≥2M independent labelled positions
  (≈475 h of 2-core generation) and a held-out win before integration.
- Belnap/Ω root budget, structural ordering, field-dynamics move influence:
  measured null/negative or descriptive-only; stay out of move choice.

**Structural screens (2026-12-29, 100 paired @10k nodes, large suite):**
lmrLog 37W/15D/48L = 44.5%; iir 36W/22D/42L = 47.0%; historyMalus
41W/20D/39L = 51.0%. None adopted. With Phases 1-3 closed, the only
remaining levers with expected value above match noise are NPS
(incremental PST/material in make/unmake) and Texel tuning on independent
positions. generateMoves pre-allocation was measured worse (125-129k vs
135-139k nps) and reverted.

**Incremental PST prototype (2026-12-29): correct but slower, reverted.**
PST/material sums maintained in makeMove (undo-restored, registration at
search root, fuzz-verified: 23,793 random-playout positions and a full
depth-6 search with per-make/unmake verification, zero mismatches, identical
node count 1,711,527). NPS nevertheless fell ~128k vs ~135.5k baseline:
the evaluateFast loop still runs for mobility/pawn masks, so the saved table
lookups are worth less than the makeMove update cost. The remaining NPS
lever is removing work from the leaf loop itself (mobility scans), which
changes evaluation and therefore needs a match gate, not just a benchmark.

## Roadmap v2 (2026-12-29, owner-directed)

Phases 1-3 closed negative; Phase 4 first step (+5% NPS) adopted,
incremental PST reverted. Remaining plan, in order, each step gated:

1. **Leaf-loop ablation.** Mobility scans are the largest removable leaf
   cost. Screen mobility-off vs base at fixed time (NPS gain counts) and
   fixed nodes (pure eval cost). Adopt only if fixed-time >= 50% with
   fixed-node loss < 3pp; then re-tune remaining weights.
2. **Texel on independent positions.** Generate quiet positions from
   suite playouts, label with Stockfish eval (distillation) and/or game
   outcomes, tune PST deltas + eval weights with held-out split; confirm
   by paired match before adopting. pstDelta plumbing already exists.
3. **Search budget screens.** TT size, eval-cache size, aspiration window
   at fixed time on the paired suite.
4. **Re-anchor.** External Stockfish anchor at 1s/move, >=40 pairs/level,
   plus a second independently rated engine if available.

**Mobility ablation (2026-12-29): not adopted, paradox recorded.**
Mobility-off vs base: fixed nodes 100 paired 49W/13D/38L = 55.5%, but
fixed time 100 paired @200ms 24W/16D/60L = 32.0%, despite only ~5%
ms/move difference at fixed nodes. A collapse of that size at fixed time
with a neutral-to-positive fixed-node result points at time management /
search instability interaction, not evaluation quality; adopting on either
number alone would be wrong. Mobility stays on. Next: Texel dataset.

**Texel distillation (2026-12-29): both candidates rejected decisively.**
Dataset: 8000 quiet positions from suite playouts, Stockfish depth-12 labels,
7000/1000 train/held-out. Candidate 1 (free material scale, compressed
P100->65 etc.): held-out MSE 0.0382->0.0356 but 200 paired @10k nodes
56W/28D/116L = 35.0%. Candidate 2 (material fixed, weights >=0): held-out
0.0382->0.0376, match 63W/32D/105L = 39.5% @10k, 35.5% @200ms. Fitting
Stockfish static eval on random-playout positions actively hurts playing
strength: distribution mismatch plus feature/scale mismatch. Texel on
game-outcome labels from real games would be a different experiment;
distillation as done here is closed. Next: budget screens (step 3).

**Budget screens + first adopted gain (2026-12-29).**
TT 2^20 vs base 100 paired @200ms: 43W/14D/43L = 50.0% (not adopted).
Aspiration window 30 vs base: screen 55W/13D/32L = 61.5%, confirmation
200 paired fresh seed 97W/28D/75L = 55.5%; combined 300 games 57.5%.
Window 50 screen: 52.5%. **Default aspiration window 15 -> 30 adopted.**
The narrow window was a real brake: frequent fail-high/low re-searches
ate the time budget. Next: re-anchor vs Stockfish at 1s/move (step 4),
then widen/narrow around 30 and re-screen margins at the new window.

**Re-anchor 2026-12-29 (same protocol as 2026-12-28, after aspiration 30
and +5% NPS):** vs SF UCI_Elo 2200: 20W/11D/9L = 63.7% (~2298);
2400: 14W/9D/17L = 46.2% (~2374); 2600: 8W/14D/18L = 37.5% (~2511).
Scores are now monotonic in level. Honest range ~2300-2510 in Stockfish
UCI_Elo terms at 300ms/move, working point ~2400 (was ~2360, range
2250-2540). Raw games: bench/results/anchor-2026-12-29/. Next levers:
window fine-tune around 30, margins re-screen at new window, time
management investigation (mobility paradox), outcome-labelled Texel.

**Window fine-tune and margins at window 30 (2026-12-29).**
asp22 vs base 51.0%, asp40 42.0% (100 paired @200ms each): window 30 stays.
Futility margin 90 and 150: 49.5% each, default 120 stays. RFP margin:
90 -> 45.5%, 150 screen 55.0%, confirmations 52.8% and 49.5% (500 games
total 51.9%), 180 screen 53.5%. Weak positive, CI includes 50%: rfp
default stays 120 until a larger sample or a combined candidate clears
the gate. Day balance: aspiration 30 adopted (+57.5%/300g, re-anchor
working point ~2360 -> ~2400), +5% NPS earlier; everything else neutral
or rejected with records above. Next: time-management investigation
(mobility paradox), outcome-labelled Texel, combined rfp+window sample.

**Time management + mobility paradox resolved (2026-12-29 evening).**
basefixed (adaptive budget off) 45.5%, soft80 48.0%: adaptive budget is
healthy. reserve 54.5% but spends 222 vs 199 ms/move - not adopted without
equal-time check. Mobility-off retested at aspiration window 30: screen
52.0%, confirmation 200 paired 49.8% (300 total 50.5%) vs 32.0% at window
15. The paradox was interaction with the narrow window, not time
management. Mobility removal is neutral at window 30; mobility stays on.
C64-TRIT telemetry adapter implemented per spec (observational only,
101,670 checks). Next: outcome-labelled Texel, reserve equal-time check,
combined rfp150+reserve candidate.

**Reserve equal-time + hardCap adopted (2026-12-30).**
Reserve variants (hardCap 4.5) scored 53-63.5% but all spent ~222 vs
199 ms/move; softFrac/maxBank/minAllow did not equalize mean time.
hardCap 1.5 screen: 53.0% at 190.6 ms/move; confirmation 200 paired
90W/42D/68L = 55.5% at 191.2 vs 199.2 ms/move; total 300 games 54.7%.
hardCap 2.0 screen 50.5%. **Default budget hardCap 3.0 -> 1.5 adopted.**
Long re-searches under the old cap hurt on average. Next: re-anchor,
outcome-labelled Texel.

**Re-anchor 2026-12-30 (window 30 + hardCap 1.5, same protocol):**
vs SF2200 24W/7D/9L = 68.8% (~2337); SF2400 10W/14D/16L = 42.5% (~2347);
SF2600 5W/10D/25L = 25.0% (~2409). Mixed vs 2026-12-29 anchor (63.7/46.2/
37.5): per-level noise at 40 games is ~+-80 Elo, so the external anchor
cannot resolve the hardCap gain alone; combined 29+30 anchors: 66.3% /
44.4% / 31.3%. Working point remains ~2380-2400 SF UCI_Elo at 300ms.
Self-play gates (300 paired each) remain the sharper instrument at this
throughput. Raw games: bench/results/anchor-2026-12-30/.

**Outcome Texel rejected (2026-12-30).** 240 self-play games @8k nodes,
9963 sampled positions labelled by game result, split by game 200/40.
Coordinate tuning improved held-out MSE 0.1194 -> 0.1131 but produced
absurd weights (bishopPair -17.7, kingOpenFile 152.6, tempo 44.5);
match screen 100 paired @10k nodes: 19.0% (15W/8D/77L). Rejected
decisively. Static-eval fitting, whether to Stockfish labels or to
self-play outcomes at this scale, does not transfer into search.

**Margins/window retested under hardCap 1.5 (2026-12-30).** rfp150 45.0%,
rfp180 47.0% (100 paired @200ms each) -- the weak positive under hardCap
3.0 does not survive; rfp default 120 final. Window22 48.0%; window40
screen 52.0%, confirmation 200 paired 51.5%, total 300 games 51.7% --
below gate, window default stays 30.
