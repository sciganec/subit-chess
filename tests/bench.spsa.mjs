/** SPSA tuner plumbing: spec parsing, config building, determinism and resume (tiny matches, not a tuning run). */
import fs from 'node:fs';
import { parseParam, setPath, buildConfig, spsa } from '../bench/spsa.mjs';
let fails = 0; const check = (n, ok, d = '') => { if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${n}${d ? '  ' + d : ''}`); };
const p1 = parseParam('search.historyGravity.max:16384:4096:2048:32768:int'), p2 = parseParam('eval.kingDanger.scale:0.5:0.3:0:2');
check('parseParam reads path/init/c/min/max/int', p1.int && p1.c === 4096 && p2.max === 2 && !p2.int);
let bad = false; try { parseParam('x:1:0:0:1'); } catch { bad = true; }
check('parseParam rejects c <= 0', bad);
const o = {}; setPath(o, 'a.b.c', 5); check('setPath creates nested objects', o.a.b.c === 5);
const cfg = buildConfig('gravity', [p2], [9], [{ path: 'eval.kingDanger.enabled', value: true }]);
check('buildConfig clamps to max, keeps the base hook and applies fixed overrides', cfg.params.eval.kingDanger.scale === 2 && cfg.params.eval.kingDanger.enabled === true && cfg.params.search.historyGravity.enabled === true);
const args = { base: 'base', params: [p2], fixed: [{ path: 'eval.kingDanger.enabled', value: true }], iters: 2, games: 2, nodes: 800, workers: 1, R: 0.3, seed: 5, log: () => {} };
const r1 = await spsa(args), r2 = await spsa(args);
check('same seed gives the same trajectory', JSON.stringify(r1.theta) === JSON.stringify(r2.theta));
const f = '/tmp/spsa_test_' + process.pid + '.json';
await spsa({ ...args, iters: 1, out: f }); const r3 = await spsa({ ...args, iters: 2, out: f });
check('resume continues from the saved state and matches a straight run', JSON.stringify(r3.theta) === JSON.stringify(r1.theta) && r3.history.length === 2);
fs.rmSync(f, { force: true });
console.log(fails === 0 ? '\nSPSA OK' : `\n${fails} FAILURE(S)`);
process.exit(fails === 0 ? 0 : 1);
