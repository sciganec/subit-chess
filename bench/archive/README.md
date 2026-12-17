# bench/archive

One-off diagnostic and A/B scripts written while chasing specific bugs or testing a single idea
(`ab_*` knob checks, `repro_g*`/`trace_*` reproductions of particular games, `diag_*`, `show_*`).
They are kept for provenance only: nothing in `package.json`, the tests, the build or the release
manifest references them, and several contain absolute paths from the machine that wrote them.
Imports were rewritten to `../../src/...` when they were moved here; they are not run in CI and
are not guaranteed to still reproduce the numbers quoted in `CHANGELOG.md`.

For anything reusable use `bench/match.mjs` (paired matches, SPRT, `--nodes`), `bench/version_match.mjs`
(UCI) and `bench/anchor.py` (Stockfish `UCI_Elo` anchor).
