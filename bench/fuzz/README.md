# bench/fuzz — differential fuzzing against an independent oracle

Not part of `npm test` (needs `pip install chess`; python-chess is used only as a *test oracle*, the engine does not use it).

```
node bench/fuzz/movegen_fuzz.mjs <seed> <games> <maxPly> out.jsonl   # random games from ~200 start positions
python3 bench/fuzz/movegen_check.py out.jsonl                        # legal moves, check, mate/stalemate, child FEN (ep, castling, clocks), dead positions
python3 bench/fuzz/repetition_check.py out.jsonl                     # repetition count vs FIDE position identity
node bench/fuzz/search_fuzz.mjs out.jsonl mates.json                 # bestmove legality; mates.json = list of FENs with a mate in one
node bench/fuzz/uci_fuzz.mjs                                         # malformed UCI input must not crash or hang
```

The generator also checks, for every legal move at every visited position: incremental hash == recomputed hash,
hash after a FEN round trip, and make/unmake restoring FEN and hash exactly.
Results of the 2026-12-17 run are in `docs/AUDIT_2026-12-17.md`.
