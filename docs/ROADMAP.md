# Roadmap

Direction for **subit-chess** after v3.0.19 (the gate sections below are the history of v3.0.11 – v3.0.16 and stay as the pre-registered record).

Guiding principles (unchanged):
- **Evidence over ambition.** Every next step has a pre-registered gate.
- **Honest probabilities.** If a path is unlikely to work, say so.
- **Kill criteria are first-class.** Every item names what would make us stop.
- **No new mechanisms** until the current one is measured.

Superseded: the v1.9.x roadmap (ρ_s A/B gates, online ρ_s learning) is dead. ρ_s, the
teacher pipeline and the diffusion generator were removed in v3 — see
`CHANGELOG.md` [3.0.0] § Removed and `docs/DECISIONS.md` ADR 0013.

---

## Plan v3.1 (2026-12-19) — what the evidence says to do next

**State update (2026-12-20, main @ d8de102).** Repo synced with origin/main; stale remote branches removed. UCI hang on quit/EOF fixed (d8de102), test:engine/test:app/release manifest/build green. Engine defaults unchanged; no new Elo claim.

**Where we are.** Strength ~2250-2500 vs Stockfish UCI_Elo at 100-300 ms (indicative only, docs/ANCHOR_2026-12-18.md; not a human rating). Correctness is fuzz-verified (movegen/hashing/FIDE repetition/dead positions). Default-off hooks measured with first-guess params are not better so far: improving -81 Elo [-117,-47], nmpd4 -41 [-76,-7], historyGravity -12 [-47,+25] (null); others untested. TT-move-first is present; bitboards fail Amdahl gate; NNUE dropped (data cost too high). Bottleneck: **test throughput + parameter tuning**, not more hooks.

### Next actions (priority)

| Priority | Action | Gate / exit | Risk |
|---|---|---|---|
| P0 | Keep main green | test:engine, test:app, manifest, build, UCI robust pass on every fix | low |
| P1 | Run SPSA (R2) for one hook family at a time (gravity/capthist first) on owner machine | fixed-node paired matches, logged; only then SPRT confirmation >=1000 games + gauntlet 12/12 + mate suite >=95% | medium (tuning cost) |
| P1 | Confirm any candidate before default change | SPRT H1 accepted (elo0 0 elo1 10/15) + no regression in mates/gauntlet/fuzz; else keep default-off and record | medium |
| P2 | External anchor (Gate 5) | bench/uci_match.mjs / anchor scripts vs Stockfish limited UCI_Elo, color-paired, report as limited-strength only | low/medium |
| P2 | UCI/bench hygiene | keep quit/stop/go infinite robust; ensure no-hang behavior in CLI/worker paths | low |
| P3 | Throughput only with proof | TT/probe/movegen micro-opts accepted only with >=5% measured speedup, identical nodes/move where required, all tests/fuzz clean | high for bitboards |
| P3 | NNUE | only if independent labeled data budget exists; held-out loss must beat handcrafted before integration | very high |

### Kill / stop rules
- Hook: if tuned run shows no gain / SPRT accepts H0 -> keep default-off, record result, do not enable by default.
- Perf refactor: if < target speedup or any correctness/fuzz regression -> revert.
- No Elo/strength claim without external anchor; no CI workflow changes without explicit permission.

### R0 — keep what works from regressing (DONE 2026-12-19)
Mate-suite guard in `test:engine` (≥ 95 % of `bench/fens/mates.epd` solved by depth 10; baseline 97.5 %), plus the existing gauntlet/fuzz. Exit: guard in CI.

### R1 — test throughput: parallel matches (DONE 2026-12-19)
`bench/match.mjs --workers N`: split paired openings across child processes, merge W/D/L in a fixed order so the result is identical to a sequential run with the same seed. Without this every Elo question costs ≈ 10 h on 2 cores; on an 8–16 core desktop it becomes ≈ 1–2 h. Exit: `--workers 2` reproduces the sequential W/D/L exactly on a 12-game smoke run.

### R2 — a tuner, not more hooks (tool DONE 2026-12-19; runs are the owner's)
`bench/spsa.mjs`: SPSA over a named parameter vector (e.g. `historyGravity` scale, RFP/futility margins, `kingDanger` scale, `hangingPiece`, `pawnThreat`, LMR constants), fixed-node paired matches via R1, log every iteration, final candidate confirmed by a separate ≥ 1,000-game match against base before any default changes. Exit: smoke run on 2 parameters works and logs; real runs are the owner's (hours-to-days on many cores).

### R3 — tuning campaign (owner's machine)
Run R2 per hook family in the order gravity/capthist → eval terms (kingdanger, hanging, pawnthreat) → selectivity margins (RFP, futility, LMP, probcut). Adopt a hook only after SPSA + confirmation SPRT H1 and a gauntlet 12/12. Kill: no gain after the tuned run → remove the hook and record it.

### R4 — release
When R3 produces a result or the owner asks: cut v3.0.20 / v3.1.0 (bundle, manifest, CHANGELOG move from [Unreleased], tag — **only on the owner's explicit instruction**). Unmerged historic branches (`feat/subit-qi-v0.1.1`, `v3.0-alpha`, `work/subit-cpu-core-v0.1`) need an archive-or-delete decision from the owner.

### Plan L — what this 2-core container can do alone (2026-12-19)
Measured throughput with `--workers 2` (paired games, base vs base): **5,000 nodes/move ≈ 48 games/min, 10,000 ≈ 22, 25,000 ≈ 9**. So an SPSA iteration of 48 games at 5 k nodes costs ≈ 1 min and a 300-game confirmation at 25 k ≈ 35 min — feasible in-session, unlike the ≈ 10 h SPRTs.
- **L1 (screen-tune):** SPSA at 5 k nodes, one hook family at a time, 40–60 iterations each, resumable state in `results/spsa_*.json` (kept out of git). Order: `kingDanger.scale` → `hangingPiece` → `pawnThreat` → `historyGravity.max` → `captureHist.scale`.
- **L2 (confirm):** the tuned vector vs base at **25 k nodes, 300 games, two seeds** (same protocol as the null/negative results above). Only a lower CI bound > 0 earns an entry in the SPRT queue for the owner's machine.
- **L3 (record):** every run, positive or negative, goes to CHANGELOG with W/D/L and CI; nothing changes a default without the owner's instruction.
- **Known risk:** tuning at 5 k nodes optimises for shallow search; L2 at 25 k is the guard. A tuned value that wins at 5 k and loses at 25 k is recorded as such.

### Closed / demoted (with evidence)
Bitboards (Amdahl 1.15×), TT-first (done), NNUE (dropped), Belnap/Ω root budget (−47 Elo, n.s.; four budget variants null), KPK at root/leaf (not proven useful), `improving` as configured (−81), `nmpd4` (−41), UCI stop/Hash (done), FIDE repetition (done), UI «Чому?» panel and field overlay (done, no Elo claim).

---

## Superseded: plan of 2026-12-18 (kept for the record)

Evidence base: `main` @ v3.0.19 plus `docs/AUDIT_2026-12-17.md` (profile, differential fuzzing, UCI faults) and the `[Unreleased]` measurements in `CHANGELOG.md`
(budget stop-rule sweep, KPK, NN eval, hexagram check: all null or negative). Every phase has a gate and a kill criterion; claims need an interval, not a point.

### Phase 0 — ground truth that costs no games (do first)
* **Forced-mate suite** (`bench/fens/mates.epd`, mate in 1–4, generated and *proved* by an exhaustive solver that shares no code with the engine) and `bench/epd_check.mjs` (`bm`/`am`, depth or node budget, exit code ≠ 0 below a threshold). Self-contained ground truth, no Elo noise, catches search/pruning regressions that 200-game matches cannot.
* Keep `bench/fuzz/` runnable before every release (legal moves, hashes, UCI faults).
* Gate: suite committed, solved at depth ≤ 2·N for mate in N, and wired into the Phase-1 gate below. Kill: none (it is infrastructure).

### Phase 1 — switch on the default-off hooks, one at a time (`v3.1.0-alpha`)
* Tool: `bench/match.mjs --sprt --elo0 0 --elo1 15 --alpha 0.05 --beta 0.05 --nodes N --variety`, one hook per run against `base`. Configs exist: `gravity`, `capthist`, `cont1`, `cont12`, `improving`, `probcut`, `singular`, `kingdanger`, `hanging`, `pawnthreat` (weights are first guesses, untuned).
* Order by prior (what other engines gain most from, cheapest first): `gravity` → `capthist` → `cont1`/`cont12` → `improving` → `probcut` → `singular` → eval terms (`kingdanger`, `hanging`, `pawnthreat`).
* **Budget, stated honestly.** An SPRT [0, 15] at α = β = 0.05 needs on the order of 1,300–2,000 games per hook even for a null result. The measured throughput on 2 cores is ≈ 4 games/min at 200 ms/move (fixed `--nodes` is used to make runs deterministic and shorter), so one hook costs hours, ten hooks days. Do not run SPRT at 100 games and read the point estimate: the earlier sweeps (`softFrac`, `stab3`, `omega`) show what ±50 Elo noise looks like.
* Gate: SPRT accepts H1 **and** the Phase-0 suite and `gauntlet_strength.mjs` do not regress. Kill: H0 accepted, or no decision after 2,000 games → leave default-off and record it in the CHANGELOG (ADR 0023 precedent). Accepted hooks are then tested *together* once, since gains are not additive.

### Phase 2 — throughput (Gate 6), only with a measured target
Profile (depth 8): `evaluateFast` 21 %, `quiescence` 11 %, `generateMoves` 11 %, `scoreMoves` 11 %, `isAttacked` 8 %, GC 2 %.
* **TT move before move generation**: parity-checkable (identical move and node counts), small expected gain. Caveat: an earlier lazy-selection attempt changed nothing measurable (≈ 290k nps either way), and my own two micro-optimisations in `scoreMoves`/`quiescence` were within noise. Accept only with a measured speed-up over ≥ 5 alternating runs.
* **Bitboards in `core.mjs`**: the largest possible win and by far the largest risk. The differential fuzzer (`bench/fuzz/`), `movegen_oracle`, `conformance` and perft are now the safety net, so it can be attempted, but first write a micro-benchmark of `isAttacked` / movegen on a bitboard prototype and proceed only if it is ≥ 1.5× on its own. Kill: < 1.3× end to end.
* Incremental eval / mobility masks: after the profile shows `evaluateFast` still ≥ 15 % post-bitboards.
* Gate: nps measured on the same machine in alternating runs, node counts identical, all engine tests and the fuzzer clean.

### Phase 3 — external validation (Gate 5)
* Elo anchor with `bench/anchor.py` / `bench/uci_vs_uci.py` against Stockfish `UCI_Elo` (100+ games, colour-paired, several books); report as "vs a limited-strength Stockfish", never as a human rating.
* Engine side of the anchor needs: UCI `stop` that really stops (search in a worker with a shared stop flag), `Hash` option that does something, `bestmove` in dead positions (see the audit).
* Rebase or retire the unmerged branches (`feat/subit-qi-v0.1.1`, `v3.0-alpha`, `work/subit-cpu-core-v0.1`) and the already-merged `work/3.0.18*` ones.

### Phase 4 — SUBIT-specific layers: only where a measurable hypothesis exists
* Kept: UI panels for `field.mjs` / `explain.mjs` (no effect on search, so no Elo claim).
* Demoted: **Belnap/Ω at the root for time control** — the stop rule already uses instability, move change and score drift; the Ω gate measured −47 Elo (not significant) and four budget variants were null. **KPK at the root** — only 2 of 106 ordinary games reached K+P vs K, so the expected gain is ≈ 0; the leaf version pooled −23 Elo [−57, +11], not significant, *not proven harmful*.
* Open correctness item: ep square in the Zobrist key after non-capturable double pushes (FIDE repetition, ≈ 1 in 55,000 positions); needs a re-baseline of node counts.

### Phase 5 — NNUE (v4.0) — **DROPPED 2026-12-19** (decision: keep the handcrafted eval; reopen only with a many-core data budget, see the cost correction below)
* The negative results (303 k positions, MSE 0.0375 vs 0.0293 handcrafted; mirror augmentation 0.0356) say: positions from the same game are not independent, and labels from the handcrafted eval cap the student at the teacher.
* Needs ≥ 2–5 M positions, 1–2 per game, labelled by something stronger than the handcrafted eval (deeper search or game result with a strong teacher). At the measured generation rate (≈ 2.7 k positions/min on 2 cores) 5 M positions is ≈ 30 hours of CPU, so budget the data first.
* Architecture (768 → 128)×2 → 1 with an incremental accumulator, int16 weights (~120–180 KB in the HTML). Gate: held-out loss below the handcrafted baseline *before* any integration; then SPRT like any hook. Kill: no held-out win at 2 M positions.

---

## History: state at v3.0.16.0 (released 2026-11-26)

v3.0.16.0 is a formalized release snapshot after v3.0.15. **No Elo gain has been established; no external strength claim.** No accepted external anchor.

- **Behavior-preserving perf & infra.** Lazy incremental move selection/piece-list/phaseMaterial micro-opts; UCI/infra exposures (NMP/LMR/RFP/LMP/SEE qsearch/aspiration/futility/qsearch/history-malus/lmr-history, default-off or default-preserving). Bench baseline `d6=20922/8/b1c3, d7=47396/28/b1c3, d8=139252/19/b1c3, total 207570`; perft CORE OK; `npm run test:engine` PASS; gauntlet 12/12.
- **Strict no-cycle A/Bs (all CI span 0, no claim).** FD hooks, staged movegen (negative, kept off), SEE/qsearch/NMP/LMR/futility/aspiration/TT/RFP/LMP/history-malus/lmr-history sweeps reported in CHANGELOG. Strongest signal: `see.qsearchPruneMinDepth=1` (48g +65.92 CI [-1.04,+138.19], 96g +32.67 CI [-15.88,+82.54]) and combined minDepth1+margin100 (96g +21.74 CI [-25.43,+69.73]) - **inconclusive, default unchanged**.

v3.0.15 (released 2026-11-24) is a formalized release snapshot. No Elo gain has been established; no external strength claim. The release focuses on measurement/verification hardening and behavior-preserving perf work.

- **Behavior-preserving perf micro-opts.** Hot-path cleanups in `core.mjs`/`search.mjs` (isAttacked/generateMoves/makeMove/unmakeMove/SEE/ordering loops, optional generateMoves out buffer, per-ply/probe/check move buffers, optional makeMove outUndo with per-ply/probe undo reuse, TT probe move-hint reuse). Verification: identical `bench:engine` baseline (`d6=20969/8/b1c3, d7=46933/28/b1c3, d8=139085/19/b1c3, total 206987`), `test:perft` CORE OK, `npm test` PASS, gauntlet 12/12 PASS. No strength/Elo claim.
- **TT exact-preference A/B (neutral/inconclusive).** `TranspositionTable.store` keeps exact over non-exact at equal depth/same key/non-stale. A/B vs `72eb3b8` (48g, d4, seed 20261124, no-cycle): 15W/18D/15L, 0.500, CI [-79.9,+79.9]. No Elo gain claim.
- **67dfd2c vs 09706a9 measurement (neutral/inconclusive).** Four paired UCI batches, 234g combined ~0.524, CI spans 0. Clean no-cycle batch4: 15W/19D/14L 0.510 CI [-70.9,+86.1]. No Elo gain claim.
- **Measurement/verification hardening.** `bench/version_match.mjs` strict no-cycle/opening IDs/git HEAD/abort capture; openings expanded to 48; audit/FD no-search-effect guards; Gate 4 traceability snapshot (`docs/INVARIANT-COVERAGE.md`); executable `SM-INV-003`/`SPG-INV-005` checks.

v3.0.14 (2026-11-22) formalized correctness/measurement/search-safety increment (quiet-threat/LMR candidates parked default off, adjudication/repetition fixes, root check extension + qsearch mate-delta guard). v3.0.13 added analytical Field Dynamics (`src/engine/field.mjs`, FD-01..FD-14, FD-INV-001..010) exposed via `engine.fieldDynamics()`/`analyze().fields` without changing move generation, eval, ordering, or search; `search.ttMaxAge` diagnostic (default 0, ADR 0022; ttMaxAge=1 rejected by A/B).

The measurements and release history below describe v3.0.11 unless a section says otherwise.

**v3.0.11 historical status:** measured engineering increment with a research-only theory addendum. It ships the
post-v3.0.10 work: Gate 1 reporting and repetition fixes, bounded quiet checks at the
horizon (A1), search hygiene/verification fixes, Gate 7 bench-only steering, and ADR 0023's
deletion of structural/context move ordering after the Gate 3 kill. Release artifacts are in
`ver/subit_chess_v3.0.11/`. This is **not** an external strength release: all wins are
self-play on the same curated suite. Full canonical SUBIT conformance is not claimed — the
canonical theory repo still documents v2.2.0 as the latest chess version, and SUBIT-∞
v6.14.x is DRAFT / NOT STABLE.

The new theory files in `docs/theory/81-99/`, `article_04.md` and `article_05.md` are
included as **research-only, non-binding** material. They are roadmap inputs, not ADRs,
not conformance targets, and not a reason to change rules or search semantics in v3.0.11.

For the shipped v3.0.11 artifact, the measured self-play results are A1
(`base` 60.0% ± 9.4 vs `noqchecks`, CI 50.6–69.4%, 0/100 caps) and depth (`base@5`
79.0% ± 7.5 vs `base@4`, CI 71.5–86.5%). Structural ordering lost its 200-game gate
(47.5% ± 6.2, CI 41.3–53.7%) and was deleted under ADR 0023; all four structural ablations
are now no-op controls. Gate 7 passes as verification steering only. None of these numbers
is an external Elo estimate.

**What is measurably true:**

| Claim | Evidence |
|---|---|
| The perspective fix is worth a lot | 12-0 vs pre-fix modules at depth 3/4 |
| The fast eval tier is not yet a win | 52.5% ± 13.3 over 20 games, depth 3 |
| Depth pays (v3.0.11 self-play) | post-kill base@5 vs base@4: 79.0% ± 7.5 over 100 games, CI 71.5-86.5% |
| A1 quiet checks at the horizon pay (v3.0.11 self-play) | post-kill base 60.0% ± 9.4 vs noqchecks over 100 games, CI 50.6-69.4%, 0/100 caps |
| Structural ordering does not pay | base vs nostruct 47.5% ± 6.2 over 200 games, CI 41.3-53.7%; deleted under ADR 0023 |
| The root move is a true argmax | brute-force comparison on 3 positions: 8/109/82 |
| A forced mate is no longer hidden by futility pruning | regression in `tests/engine.eval.mjs`, v3.0.1 |
| Repetition survives `Engine.play`, and both hash halves are compared | `tests/engine.eval.mjs`, ADR 0016, v3.0.3 |
| A node budget and the fast/structural switch are honoured | `tests/engine.eval.mjs`, v3.0.3 |
| The same position and depth give the same move | `tests/engine.eval.mjs` §12, ADR 0017, v3.0.4 |
| The leaf tier is faster without changing its value | ADR 0018, v3.0.5: 472k → 589k eval/s, +7.4% nodes/s, identical values on 10 positions, identical tree (503402 nodes) |
| Uncertainty is a vector with evidence, not a penalty | ADR 0019, v3.0.6: 36 checks, no scalar blend, certificate on every search result, deterministic profile |
| The engine validates its input before touching the board | ADR 0020, v3.0.7: 66 checks in `tests/engine.audit.mjs`, atomic FEN validation, claimable draws stay playable |
| A rule-50 draw cannot be scored by a cached pre-boundary entry | ADR 0021, v3.0.8: `Position.ttKey` buckets the halfmove clock, TT and the structural cache key on it |
| A plan needs all five feasibility axes to be accepted | v3.0.8: `admitted` (rule + structure) vs `accepted` (all five), rejected plans carry the full vector |
| The engine searches off the main thread and reads its own Memory | ADR 0021, v3.0.8: `tests/engine.worker.mjs`, one `Engine` per worker, `prevBest`/`prevScore` seeding |
| The shipped UI survives a custom start position | v3.0.8: PGN `SetUp`/`FEN`/result, undo to the base FEN, captures counted against it, keyboard play |
| Horizon scores come from searched, legal positions | ADR 0022, v3.0.9: no stand-pat in check, qdepth cap resolves an evasion, stalemate at any qdepth, claimable draws searched, root honours automatic draws; 12 checks in `tests/engine.audit2.mjs` |
| The v3.0.9 audit register is closed | v3.0.10: 9/9 §17 findings closed or verified non-reproducible; 51 checks in `tests/engine.audit309.mjs`, 34 in `tests/engine.tactics.mjs`, deterministic build |
| Self-play observations are independent | v3.0.10: seed selects a legal start FEN, colours are balanced, W/D/L are complete, validation seeds are disjoint and reported but never used for acceptance |
| The uncertainty driver steers verification | Gate 7 harness: 9 target-only decision changes vs 0 uniform-only and 0 wrong-driver-only; 0/4 proven mates changed; bench-only, no strength claim |
| Full state identity includes rule history | `verifyMakeUnmake()` checks the repetition stack and `repLimit` alongside FEN, hash and clocks; ADR 0020 rule history is verifier-visible |

**What is not yet known:**
- Where is the real playing strength of v3? No external sparring partner, no EPD set with
  `bm` — every number above is self-play. Gate 4 literal invariant coverage is also
  explicitly unmet (194 binding IDs, only 30 referenced in code/tests).
- Whether the v3.0.11 A1/depth self-play wins survive an independent suite and an external
  opponent; the current numbers are calibrated on the same 24-position self-play corpus.

**Open hazards:**
- **Opening breadth.** The suite is still small and colour-alternated; per-opening variance
  dominates the interval. `bench/match.mjs` reports mean/median plies, capped games,
  termination reasons and a per-opening table, supports `--variety`, and now has a curated
  24-position `bench/fens/openings.epd` (SHA-256 in `CHECKSUMS`). The 100-game Gate 1
  calibration is done: 9/100 caps pre-kill and 5/100 post-kill at depth 4, gate passed
  (see Gate 1 below).
- **Sample size.** 8-20 games gives a ±13-34 pp interval. Anything below ~100 Elo is
  unmeasurable at that size.
- **Residual debt:** the dead `contextBonus` has been removed; `Score.diff` is still never
  written. TT aging stays at one search by ADR 0022, and null-move state restoration was
  fixed in v3.0.10, so neither is an open defect.
- **Audit closure.** v3.0.8 closed its P0 set; v3.0.9 closed AUD-01…AUD-06; v3.0.10
  closed the final §17 register 9/9, including AUD-07…AUD-09. AUD-309-03 was locked by
  tests as non-reproducible rather than patched. The remaining P3 items (parameter
  control, independent validation at scale, version comparison, strength measurement)
  are served by `bench/match.mjs`, `engine.learn` and `selfplay` but have never been run
  at the sample size Gate 1 requires.
- **W08.** Browser/Worker stress testing (memory, clock, concurrency, lifecycle) has
  regression tests but no full stress run.
- **SUBIT conformance.** v3 implements a redesigned SUBIT-derived architecture; the
  full canonical layers (FOUR/Belnap, ρ_s, teacher, Ω mapping, provenance/event
  contracts) are not shipped in v3. Do not read v3.0.11 as a conformance release.
  The new `81-99/` and `article_04.md`/`article_05.md` drafts are research-only.

---

## Gate 1 — opening breadth and reported game length

**Why first:** with 12 fixed openings the per-opening variance is the whole interval, and a
run whose mean length is unknown cannot be compared with the next one.

**Actions:**
1. Done in v3.0.8+: `bench/match.mjs` reports mean/median plies, capped games and the
   reason (`status()` reason vs cap) in the summary.
2. Widen the opening set — done in v3.0.11: `bench/fens/openings.epd` has
   24 quiet, legal FENs and is checksummed. `--variety` randomises the pick so two runs do
   not share the same opening order.
3. Anti-repetition only if the report shows shuffling. The v3.0.10 report did (3/10 capped),
   but the cause was in the harness: after `Engine.play()` preserved the game repetition
   stack under ADR 0016, `bench/match.mjs` called bare `setFEN()` on both engines and wiped
   it. The harness now adopts the FEN *and* the stack, so `status()` can end a game by
   fivefold repetition again. On the same 10-game seed this dropped caps from 3/10 to
   1/10 and nodes/game from 2.31M to 1.70M. No search-level repetition penalty has been
   added; the draw rules remain authoritative. If the 100-game run still exceeds 10%
   caps, the next step is the documented penalty for positions seen twice in the search.

**Gate:** the summary reports length distribution, and no more than 10% of games reach the
cap in a 100-game run at depth 4.

**Result (post-v3.0.10, 2026-11-21) — PASS.** `node bench/match.mjs --suite
bench/fens/openings.epd --a base --b base --games 100 --depth 4 --seed 7 --variety --quiet
--out results/gate1-base-base-final.json`: `base` vs `base` 57.5% ± 8.9 (±63 Elo),
49W/17D/34L, mean 128 plies, median 110.5, **9/100 games at the 300-ply cap (≤10% gate)**.
Terminations: checkmate 83, max plies 9, fivefold repetition 4, insufficient material 4.
All 9 caps sit in openings #2 and #18; the 57.5% is harness calibration, not a strength
result. No search-level repetition penalty was needed.

**Kill criterion:** if variety makes the engine measurably weaker (loss of ≥ 50 Elo vs
`base` over 100 games), the book is wrong — shrink it, don't disable it.

---

## Gate 2 — does depth convert into strength?

**Pre-registered metric:** score of `base@5` vs `base@4` over 100 games at depth 5.

**Harness bug found before accepting the first run.** `playGame()` picked the per-move depth
from the moving *colour* (`side === 'white' ? depthA : depthB`) instead of from the config
playing that colour. In odd games A is Black, so A searched at 4 and B at 5 — half the
sample had the depth labels reversed. The first 100-game run (`results/gate2-depth5-vs-4.json`,
44.0% ±8.7, 34W/20D/46L) is therefore **void**, not a strength result. `wantDepth` is now
keyed on `aWhite ? side === 'white' : side === 'black'`, with a two-colour regression test in
`tests/engine.driver.mjs`. Gate 1 and Gate 3 are unaffected (both sides use the same depth).

**Result (corrected, 2026-11-21) — PASS.** `results/gate2-depth5-vs-4-final.json`: `base@5`
**68.0% ± 8.1**, CI **[59.9%, 76.1%]**, ±64 Elo, 58W/20D/22L, 0 errors. Length mean 148,
median 112, 8/100 caps (checkmate 80, insufficient material 8, max plies 8, fivefold 4).
CI.lo > 0.5 falls in the "depth works" row: keep pruning/LMR as is and spend effort on the
evaluation. The prior (PASS 70%) is confirmed; the earlier 12-game 45.8% ±22.4 reading and the
void harness run are both superseded.

**Post-kill re-baseline (2026-11-21) — PASS, supersedes 68.0%.** After ADR 0023 changed
the v3.0.11 move choices, the same command with output
`results/gate2-depth-postkill-final.json` gave `base@5` **79.0% ± 7.5**,
CI **[71.5%, 86.5%]**, 75W/8D/17L, 8/100 caps. Depth still pays decisively on the code
that ships in v3.0.11; the 68.0% figure is retained only as the pre-kill
measurement.

**Decision table:**

| Result | Verdict | Action |
|---|---|---|
| score ≥ 60% (CI.lo > 0.5) | depth works | keep pruning/LMR as is; spend effort on eval |
| 50-60% (CI spans 0.5) | weak signal | 200 games; then investigate pruning aggressiveness |
| < 50% (CI.hi < 0.5) | depth is broken | ablation of `nopruning` / `nolmr` / `nonull` / `noasp`, 100 games each |

**Prior:** depth is the one thing a search must deliver; a negative result here would mean
a search bug, not a tuning problem. Estimate: PASS 70%, MARGINAL 20%, FAIL 10%.

**Kill criterion:** if `nopruning` beats `base` at depth 5 by > 0.5, the pruning is
over-aggressive — remove it rather than tune it.

---

## Gate 3 — do the structural layers earn their cost?

**Pre-registered metric:** `base` vs `plain` (no structure, no plans, no context) over
100 games at depth 4, plus `nostruct`, `noplans`, `noctx` individually. The A1 horizon
change is measured separately as `base` vs `noqchecks` over 100 games at depth 4; it is
accepted only if the CI excludes 0.5 and Gate 6 still meets the throughput budget.

**Decision table:**

| Result | Verdict | Action |
|---|---|---|
| base wins with CI.lo > 0.5 | layers pay | keep; tune weights per doc 05 |
| CI spans 0.5 | inert | profile the cost; either raise the weights or delete the layer |
| base loses with CI.hi < 0.5 | layers hurt | delete the layer and record an ADR |

**A1 result — pre-kill, historical (2026-11-21).** The original run
(`results/gate3-a1-base-vs-noqchecks-final.json`) gave `base` **63.0% ± 9.3**, CI
[53.7%, 72.3%], 61W/4D/35L, 0/100 caps. It was measured before ADR 0023 and is kept only
for provenance.

**A1 post-kill re-baseline — PASS, supersedes 63.0%.** `node bench/match.mjs --suite
bench/fens/openings.epd --a base --b noqchecks --games 100 --depth 4 --seed 7 --variety
--quiet --out results/gate3-a1-postkill-final.json`: `base` **60.0% ± 9.4**,
CI **[50.6%, 69.4%]**, 58W/4D/38L, 0 errors, 0/100 caps, mean 116 plies. CI.lo > 0.5
still passes the strength half on the v3.0.11 code.

**A1 throughput — post-kill, measured and accepted.** Clean, uncontended d7 run on the
Gate 6 position (`2kr1b1r/.../5RK1 b - - 1 16`), three repetitions each, fresh engine per
run: `noqchecks` 314,959 nodes at 166,703 / 175,396 / 176,918 nps (mean ~173.0k); `base`
567,647 nodes at 173,256 / 174,926 / 175,650 nps (mean ~174.6k). After the ordering
deletion the bounded-check extension has **no per-node penalty** (base is ~0.9% faster,
within noise); the extra wall time comes only from the 80% larger tree. The pre-kill
numbers (383,605 / 703,206 nodes, ~6-7% penalty) are historical. **Verdict: A1 accepted
again** on the post-kill code. Gate 6's own d9-in-6s goal remains open independently of A1.
Structural A/Bs are complete: all four ablations are no-ops after ADR 0023.

**Structural ordering — deleted (Gate 3 kill, 2026-11-21).** The pre-registered
200-game run `node bench/match.mjs --suite bench/fens/openings.epd --a base --b
nostruct --games 200 --depth 4 --seed 7 --variety --quiet --out
results/gate3-nostruct-200-final.json` gave `base` **47.5% ± 6.2**,
CI ≈ [41.3%, 53.7%], 74W/42D/84L, 25/200 capped games. The 100-game `noplans`
run was identical in score, W/D/L, nodes and per-opening table. A direct root check
on all 24 suite FENs showed `base`, `nostruct` and `noplans` choose the same move on
24/24, with `nostruct` and `noplans` node-identical: they ablate one ordering
mechanism, not two layers. No positive CI over 200 games triggers the kill
criterion. Per ADR 0023, `makePlanOrderer`, the `structuralBonus` plumbing and the
search's structural ordering term are removed; `ordering.struct` is 0. The
already-dead `contextBonus` path is removed too (`ordering.context` 0). Plans
remain descriptive for the UI and uncertainty. `nostruct` and `noplans` stay as
historical no-op controls.

**`noctx` is a no-op (Gate 3).** The n=100 run gave `base` **57.5% ± 8.9**,
CI ≈ [48.6%, 66.4%], 49W/17D/34L, 9/100 caps (`results/gate3-noctx-final.json`).
A `base` vs `base` control on unmodified HEAD
(`results/gate3-base-vs-base-control-final.json`) matches every reported statistic:
the same W/D/L, 1,520,362 nodes/game, length distribution and per-opening table.
So `noctx` has no search effect, and 57.5% is the harness's self-play baseline —
the same value already recorded as Gate 1 calibration — not a context win. The
`contextBonus` path was already removed as a no-op and ADR 0023 zeroes
`ordering.context`, so no extra deletion is needed.

**`plain` is also a no-op after the kill.** On the post-kill code, `base` vs `plain`
scored `base` **53.5% ± 8.9**, 45W/17D/38L, 1,329,957 nodes/game, 5/100 caps
(`results/gate3-plain-final.json`). A fresh `base` vs `base` control on the same code
(`results/gate3-base-vs-base-postkill-final.json`) reproduces every statistic exactly.
The explicit `depth: 4` used by the harness means `useMeta` never activates, and with
structural/context ordering gone the remaining config flags do not touch search.
All four structural ablations (`plain`/`nostruct`/`noplans`/`noctx`) are therefore
empty controls now. Gate 1's cap gate still passes on the new base: 5/100 (≤10%).

**Re-baseline complete.** A1 and depth were re-measured on the post-kill code above:
**60.0% ± 9.4** and **79.0% ± 7.5** respectively, both with CI.lo > 0.5. The pre-kill
63.0% / 68.0% are retained only as historical measurements.

**Prior:** the layers are hand-weighted and have never been validated end to end.
Estimate: PASS 35%, MARGINAL 40%, FAIL 25%.

**Kill criterion:** any layer that cannot show a positive CI over 200 games is deleted
outright — no "we'll tune it later".

---

## Gate 4 — spec compliance (docs 05/11/31/32/33/36)

Not strength work, but the implementation should not contradict its own specification:

- `plans.mjs`: feasibility checks, `pareto()` wiring, revision handling (doc 11, `SPG-INV-*`).
- `context.mjs`: make `contextAdjust` real instead of a no-op (doc 05 §context).
- `verify.mjs`: extend coverage so every `SVF-INV-*` / `SEARCH-INV-*` has a test.
  `SVF-INV-007` now has an executable single-owner check; the rest remain open.
- `meta.mjs`: threshold calibration against measured risk (docs 29/35).

**Scope audit (2026-11-21, updated 2026-11-22).** The theory corpus defines 667 distinct `*-INV-*` IDs;
the 12 binding docs for this gate define 194, of which 30 were referenced initially. In v3.0.13,
Field Dynamics (`FD-01` through `FD-14`, docs 85-100) has been operationalized in `src/engine/field.mjs`,
contributing 10 executable invariants (`FD-INV-001` .. `FD-INV-010`) covering discrete coordinate
isomorphism, G4 complex topology, discrete Stokes and Gauss divergence theorems, potential field zero curl,
pinned-piece geometric reach, channel independence, and state non-mutation. These are tested directly
in `tests/engine.field.mjs` and integrated into `verifyPositionAll()` in `verify.mjs`.

**Gate:** `npm run test:engine` covers the binding invariants mapped to shipped modules.
The suite does not cover every invariant in the theory corpus; the remaining scope gap must
stay explicit rather than being treated as a pass.

---

## Gate 5 — external validation

Everything above is self-play. Before claiming strength:

1. **EPD suite with `bm`/`am`.** The repository has `bench/fens/*.epd` without `bm`; the
   first task is to build a set with best-move annotations (public sources only, licensed
   for redistribution).
2. **Sparring partner.** A second engine (any UCI engine) to score against, so results do
   not depend on the engine's own evaluation.

**Gate:** ≥ 70% best-move agreement on a 200-position EPD set at depth 6, and a non-negative
result against the sparring partner over 100 games.

**Kill criterion:** if best-move agreement is below 50%, stop tuning parameters and fix the
search/eval contract first — a low agreement rate means the engine is not choosing moves the
way its own specification says it should.

---

## Gate 6 — search throughput (d9 inside the 6 s clock)

**Why:** the top UI level searches `depth: 10` with a 6 s clock (ADR 0017), and at the
v3.0.4-3.0.5 throughput a middlegame `d9` does not fit. Strength per second is the only
lever that does not change the evaluation, so it is worth its own gate.

**Pre-registered metric:** nodes/s on a fixed position at a fixed depth
(`2kr1b1r/p1p2pp1/1pn2q1p/1QPp4/3PbB2/2P2N2/PR2BPPP/5RK1 b - - 1 16`, `d7`, 503402 nodes),
plus the profile of where the time goes. Baseline: ~190k nodes/s in Node, 2654 ms for that
search after v3.0.5 (2860 ms in v3.0.4).

The post-release A1 quiet-check extension adds bounded horizon nodes, so the nps number
must be remeasured before accepting it; `noqchecks` is the A/B control. **Remeasured
(2026-11-21):** `base` 703,206 nodes at ~152k nps, `noqchecks` 383,605 nodes at ~162k nps —
a ~6-7% per-node cost after the geometric prefilter, with the extra time coming from the
intended larger tree. The old ~190k/503,402-node baseline predates the stalemate/eval fixes
and is not comparable. A1 is accepted; the d9-in-6s target itself is still unmet.

**Plan, in the order the profile justifies:**

| Step | Attacks | Expected | Gate | Status |
|---|---|---|---|---|
| Staged move generation (captures first, quiets after the cutoff) | `generateMoves` 14.8%, `scoreMoves` 16.8% | 20-40% | `generateMoves` self time < 8% | Prototype default-off; strict no-cycle 48g A/B (d4, 220 plies, openingSeed null) 0W/3D/45L, 0.03125, Elo -596.54 CI [-1199.83,-460.74] �?" clear regression, keep default off. |
| Bitboards (occupancy + attack bitsets) | `generateMoves` 14.8%, `isAttacked` 7.0%, make/unmake 6.5% | 25-40% | `isAttacked` < 3%, make/unmake < 3% |
| Leaf-tier mobility from precomputed ray tables | mobility = 37% of `evaluateFast` | 5-8% | `evaluateFast` < 25% |

**Kill criterion:** if staged generation does not push `generateMoves` below 8%, the
representation is the problem, not the staging — go straight to bitboards. If bitboards do
not reach 300k nodes/s, stop optimizing the search and spend the remaining effort on
selectivity (better pruning, verified by `base` vs `nopruning` over 100 games).

---

## Gate 7 — the uncertainty driver steers verification (doc 45 §16)

**Why:** v3.0.6 computes the eight components and names a driver. v3.0.11 spends a
scalar effort budget on the uncertainty *magnitude* (and no longer inverts it),
but the leading component still does not steer verification. Doc 45 §16 says the vector
decides *where* verification is spent, so the honest next step is to spend a fixed extra
budget on the component that leads and measure whether the decision changes — not to add
another knob to the evaluation.

**Pre-registered metric:** on a fixed set of positions, the share of searches whose best move
changes when the extra budget goes to the driver's component (depth for Us, width for Ut,
tablebase/structural check for Um), against a control that spends the same budget uniformly.

**Gate:** the driver-targeted budget changes at least one decision in a set where the
uniform budget does not, and does not change any decision where the profile is already
decisive (Us = 0 on a proven mate).

**Kill criterion:** if targeted spending never changes a decision while uniform spending
does, the driver is not informative and the profile stays descriptive — report it, do not
act on it.

### Measured result (v3.0.11 code, `01a61af` + Gate 7 harness)

`node bench/gate7.mjs --depth 4 --mates --out results/gate7-targeted-vs-uniform-final.json`
over 24 fixed opening FENs plus 4 proven-mate FENs:

| metric | result |
|---|---:|
| non-decisive positions with a unique driver | 24 (4 mate positions skipped as tied) |
| targeted-only decision changes | **9** |
| uniform-only decision changes | 0 |
| wrong-driver-only changes | 0 |
| both targeted and uniform changed | 5 |
| neither changed | 10 |
| wrong-driver changed at all | 1 |
| proven-mate positions changed by either pass | **0 / 4** |
| mean nodes base / uniform / targeted / wrong | 8,443 / 20,805 / 12,525 / 11,373 |

Driver histogram: `strategic 19, tactical 3, structural 1, model 1`; four mate
positions had no unique driver. Budget mapping: `Us/Uh → depth+1`, `Ut → qsearch
checks 4→8`, `Ue/Ur/Up/Um/Uc → hybrid SVF with structural depth 2→3`. Uniform
control is `depth+1`; the wrong-driver control spends the same kind of budget on
a deterministically different component.

**Verdict: PASS, with limits.** The leading component is informative in this
suite: targeted spending changed 14 decisions, the wrong control only 1, and the
uniform control 5; nine target-only changes were not reproduced by either
control. No proven mate changed. This is *not* a strength result: the driver is
computed after the base search, the extra passes are bench-only, the suite is
small, and 19/24 positions have the same (`strategic`) driver. Nothing here is
wired into the shipped move choice or the released HTML.

---

## Non-goals for the next release

- Online learning / self-improvement loops (docs 06, 14, 28) — blocked until Gates 1-3 close.
- Multi-PV analysis UI, opening explorer, engine-vs-engine match UI.
- Moving search back to the main thread: Web Worker search has shipped since v3.0.8
  (ADR 0021); W08 stress coverage is the remaining item, not the migration itself.

### Phase 0 result (2026-12-18)
`bench/fens/mates.epd` (120 python-chess-proved positions, mate in 1/2/3, 40 each) — `node bench/epd_check.mjs bench/fens/mates.epd --max-depth 12`: **117/120** solved (solve depth median 1, mean 1.88, max 8). Misses: two are a *longer* forced mate (engine stops at the first mate score, not the shortest); one (`mate3-4`, unique mating move Rd6, verified) is **not found by depth 12** with default pruning, while with all pruning off it is found at depth 4 — null-move/futility hides a proved quiet mate. Candidate item for Phase 1 (mate-score guards on pruning), measured with `--solve`.

Phase 0 follow-up — which pruning hides the miss (mates.epd, depth ≤10, solved/120): base 117, null move R=2 117, null `minDepth` 4 **119**, null move off **120** (but +100 % solving nodes: 616k vs 308k). One suite of 120 positions is a screen, not strength evidence: a default change needs an SPRT (`--a nmpd4 --b base`, configs `nmp2`/`nmpd4`/`nmpoff` exist in `bench/match.mjs`). Defaults unchanged.

Phase 1 screen on `mates.epd` (solved/120, total nodes of solving searches; base 117, 307,852): gravity 117/309,355 · capthist 117/307,872 · cont1 117/307,732 · cont12 116/271,583 · improving 117/**211,688** · probcut 117/307,852 (identical to base) · singular 117/307,852 (identical) · kingdanger 116/250,633 · hanging 116/401,490 · pawnthreat 117/281,982. Reading: this suite is mostly depth 1–3 and is **not** a strength test (identical results for probcut/singular mean those hooks never trigger here; node differences are not Elo). `improving` is the only one with a large node reduction at equal solve rate — first SPRT candidate together with `gravity`.

Phase 2 status (2026-12-18)
- **TT-move before movegen is already in the code** (`negamax`: the hash move is validated with `isPseudoLegalTTMove`, searched first, and on a beta cutoff `generateMoves`/`scoreMoves` are skipped; fallback if the guard fails). It is part of the node-parity baseline, so there is nothing left to gain there.
- **Bitboards — gate by Amdahl, before any rewrite.** Depth-8 profile: isAttacked 8.1 % + smallestAttacker 5.7 % + maxAttackedVictim 5.0 % ≈ 19 % of time. Even a 3× speed-up of exactly these three gives 1/(1−0.19·(2/3)) ≈ **1.15×** overall — under the 1.3× kill threshold. A ≥1.5× result would need movegen (11 %), scoreMoves (10.7 %), quiescence glue and evaluateFast (20.7 %) converted too, i.e. a rewrite of core + eval + search with a full fuzz re-validation. Decision: **not started**; revisit only if a micro-benchmark of a *whole* node (movegen+make+attack test) on bitboards shows ≥1.5×.

Phase 3 status (2026-12-18): real UCI `stop` and working `Hash` done (branch `work/uci-stop`); first external anchor measured — see `docs/ANCHOR_2026-12-18.md` (indicative ≈2250–2500 at 100–300 ms/move; level-to-level disagreement documented).

Status 2026-12-18 (evening): Phase 0 done; Phase 1 screened, SPRTs pending on a stronger machine; Phase 2 closed (TT-first already present, bitboards fail the Amdahl gate); Phase 3: UCI `stop`, `Hash`, anchor done (`docs/ANCHOR_2026-12-18.md`), FIDE repetition identity fixed. Everything is on `main` (1fc984f). Branch retirement: fully merged branches `fix/uci-harness-repetition`, `work/3.0.18`, `work/3.0.18-book`, `work/3.0.18-kpk`, `work/3.0.18-nn` were deleted from origin; `audit/3.0.19`, `fix/ep-zobrist`, `fix/small-items`, `work/phase1`, `work/uci-stop` are also fully merged and can be deleted (an automatic safety check blocked further deletions — delete them in GitHub, or ask explicitly). Kept unmerged (not mine to discard): `feat/subit-qi-v0.1.1` (53 commits), `v3.0-alpha` (36), `work/subit-cpu-core-v0.1` (167).

How to run the Phase-1 SPRT queue on a stronger machine: `sh bench/sprt_queue.sh` (all hooks, priority order) or `sh bench/sprt_queue.sh improving gravity nmpd4`. Verdict per hook: LLR ≥ 2.94 → H1 (≥ +15 Elo, adopt after a gauntlet check); LLR ≤ −2.94 → H0 (drop, record in CHANGELOG); one process per hook, never merge separate runs.

Phase 1 result — `improving`: 300 games at 25k nodes, 38.5 % (≈ −81 Elo, CI [−117, −47]) → dropped from the SPRT queue (`sprt_queue.sh` order: remove `improving`; first now `gravity`, `nmpd4`). See CHANGELOG.

Phase 5 cost correction (2026-12-19, measured with `bench/nn/gen_indep.mjs`): the "≈ 30 h CPU for 5 M positions" above was extrapolated from the correlated generator (all quiet positions of each game, 2.7 k pos/min). Truly independent data (2 random quiet positions per game, games at depth 4, labels from a depth-8 search) runs at **≈ 36 positions/min per process**, ≈ 70/min on 2 cores. 2 M positions ≈ **475 h**, 5 M ≈ **1,200 h** of 2-core time; a 50 k pilot is ≈ 12 h. That is cluster scale, not a session. Honest options: (a) run the generator on many cores/machines (it is embarrassingly parallel: one `--seed` per process), (b) relax the recipe (depth 3 play, depth 6 labels, 4 per game — cheaper but more correlated and a weaker teacher, so the earlier negative result is likelier to repeat), or (c) drop NNUE from v4.0 and keep the handcrafted eval. Recommendation: (c) unless a many-core budget exists; do not start a pilot that cannot reach the 2 M gate.

Decision 2026-12-19: Phase 5 (NNUE) is dropped from v4.0. The handcrafted eval stays; `bench/nn/` tooling and the negative results stay in the repo as the record. What is left on the plan, all needing either a stronger machine or a decision: (1) Phase-1 SPRT queue (`sh bench/sprt_queue.sh`, order `gravity nmpd4 capthist cont1 cont12 probcut singular kingdanger hanging pawnthreat`); (2) the null-move/mate-hiding question (`nmpd4`); (3) retire the 5 merged branches still on origin (blocked from here) and decide the 3 unmerged old ones; (4) optional UI: numeric field-summary panel.

Decision 2026-12-19 (owner): Phase 5 option (c) — NNUE is dropped from v4.0; the handcrafted evaluation stays. Reopen only with a many-core budget for ≥ 2 M independent positions (`bench/nn/gen_indep.mjs`, one `--seed` per process). The negative NN results and the generator stay in `bench/nn/` and the CHANGELOG as the record.

Phase 1 result — `nmpd4`: 300 games, 44.2 % (≈ −41 Elo, CI [−76, −7]) → dropped from the SPRT queue. Mate-suite solve rate is not a proxy for strength. Queue now: `gravity` (null at 300 games), then `capthist`, `cont1`, `cont12`, `probcut`, `singular`, `kingdanger`, `hanging`, `pawnthreat`.

Plan L result 1: `kingDanger` — SPSA flat at 5 k nodes; tuned vs base at 25 k: −89 Elo [−128, −52] → dropped. Protocol refinement for L1: screen each remaining hook at 25 k × 300 games first; tune only hooks that are not clearly negative (capthist, cont1/cont12, hanging, pawnthreat, probcut, singular still unscreened).

Plan L screen 2: `capthist` 300 games @25k: 51.3 % (≈ +9, CI [−26, +45]) — not negative; candidate for tuning + SPRT. Remaining unscreened: cont1, cont12, hanging, pawnthreat, probcut, singular.

Plan L screen 3: `cont1` 300 games @25k: 50.3 % (+2, CI [−33, +37], LLR −0.25) → inconclusive. All Phase-1 screens with artifacts and the method are in `bench/results/phase1/MANIFEST.md`. Queue (one hook at a time): cont12 (running) → probcut → singular → hanging → pawnthreat (`improving` and tuned `kingDanger` already H0).
