#!/usr/bin/env python3
"""TASK B-04 simulation entry point. No chess engine involved.
Runs the two independent simulation suites:
  cluster_sim.py  - controlled clustering scenarios C0-C6 (identical-data grouped vs shuffled)
  methods_sim.py  - method comparison A/B/B-cat/C/D calibration
  methods_tests.py- independent implementation validation tests
Each suite is self-contained with documented seeds; results land in
cluster_results.json / methods_results.json / methods_test_results.json,
merged into b04_results.json / b04_parameters.json / b04_test_results.json.
"""
import runpy, sys, os
here = os.path.dirname(os.path.abspath(__file__))
for script in ('cluster_sim.py', 'methods_sim.py', 'methods_tests.py'):
    print(f'=== {script} ===', flush=True)
    runpy.run_path(os.path.join(here, script), run_name='__main__')
