# B-04 simulations

No chess engine. Python + numpy Monte Carlo, 50,000 replications per main
scenario, seeds documented inside the JSON results.

- `b04_sim.py` — entry point running all suites below.
- `cluster_sim.py` / `cluster_results.json` — clustering scenarios C0–C6,
  including the identical-data grouped-vs-shuffled controlled experiment.
- `methods_sim.py` / `methods_results.json` — methods A/B/B-cat/C/D calibration.
- `methods_tests.py` / `methods_test_results.json` — 32 independent
  implementation validation tests (expected vs actual).
- `b04_results.json`, `b04_parameters.json`, `b04_test_results.json` — merged
  machine-readable results and parameters.

Scenario parameters are controlled simulation hypotheses, not measured
properties of SUBIT-CHESS. Real rho/ICC remain UNKNOWN.
