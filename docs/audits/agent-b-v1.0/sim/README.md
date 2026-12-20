# B-03 simulation appendix

- `sim.py` — all Monte Carlo code (numpy, no chess engine). Run: `python3 -u sim.py` (rewrites `results.json`).
- `results.json` — machine-readable results: parameters, per-scenario RNG seeds, probabilities with Monte Carlo CIs, ASN, stopping quantiles.
- Replications: 20,000 per scenario per true Elo (0 and 15). Seeds 20261221–20261244, recorded per run in `results.json`.
- Runtime ≈ 3–4 min. Deterministic given seeds and numpy version (recorded in results.json).
