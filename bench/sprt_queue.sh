#!/bin/sh
# Phase-1 SPRT queue (docs/ROADMAP.md): one hook per run against the default config, in priority order.
# Each run: SPRT [0,15] Elo, alpha=beta=0.05, fixed 25k nodes/move (deterministic), paired openings with colour swap.
# Roughly 1,300-2,000 games per hook; ~2 games/min/process on a 2-core cloud box, far faster on a desktop (run several
# processes in parallel, one per hook; never merge or add LLRs of separate runs).
# Usage:  sh bench/sprt_queue.sh [hook ...]      default: the full list below
# Results: results/sprt_<hook>.json (+ progress lines on stderr: [sprt A vs B] N games W D L LLR x [la, lb]).
set -e
WORKERS=${WORKERS:-1}   # e.g. WORKERS=8 sh bench/sprt_queue.sh gravity  (same result as 1, just faster)
mkdir -p results
HOOKS=${*:-"gravity capthist cont1 cont12 probcut singular kingdanger hanging pawnthreat"}
for h in $HOOKS; do
  echo "== $h vs base =="
  node bench/match.mjs --a "$h" --b base --sprt --nodes 25000 --elo0 0 --elo1 15 --games 2000 --seed 31 \
    --suite bench/fens/openings.epd --variety --workers "$WORKERS" --quiet --out "results/sprt_$h.json" || true
done
