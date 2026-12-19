#!/usr/bin/env node
/**
 * SPSA tuner (ROADMAP R2). Tunes named engine parameters by fixed-node paired matches, in the fishtest style:
 * each iteration plays theta+c*delta against theta-c*delta (delta = random +-1 per parameter), and moves theta along
 * delta by the match result. Games run through match.mjs (use --workers on a many-core machine).
 *
 *   node bench/spsa.mjs --base gravity --iters 200 --games 64 --nodes 25000 --workers 8 \
 *        --param search.historyGravity.max:16384:4096:2048:32768:int \
 *        --out results/spsa_gravity.json
 *
 * --param path:initial:c:min:max[:int]   path is relative to the engine params object (src/engine/evaluate.mjs DEFAULT_PARAMS);
 *                                        c = perturbation size in the parameter's own units
 * --base NAME                            match.mjs config providing the rest of the setting (e.g. a hook switched on)
 * --set path=JSON                    fixed override applied to every candidate (repeatable), e.g. --set eval.kingDanger.enabled=true
 * --R 0.2                                step size in units of c per iteration (decays as (k+1)^-0.602)
 * Writes the full trajectory (every iteration) to --out and resumes from it if the file exists.
 * The tuned vector is a CANDIDATE: confirm it with a separate >= 1000-game match against the base before any default changes.
 */
import fs from 'node:fs';
import { CONFIGS, runMatch, runMatchParallel } from './match.mjs';

const argv = process.argv.slice(2);
const flag = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const multi = (k) => argv.flatMap((a, i) => (a === '--' + k ? [argv[i + 1]] : []));

export const setPath = (obj, path, v) => {
  const ks = path.split('.'); let o = obj;
  for (let i = 0; i < ks.length - 1; i++) { if (typeof o[ks[i]] !== 'object' || o[ks[i]] === null) o[ks[i]] = {}; o = o[ks[i]]; }
  o[ks[ks.length - 1]] = v;
};
export const parseParam = (spec) => {
  const [path, init, c, min, max, kind] = spec.split(':');
  const p = { path, init: +init, c: +c, min: +min, max: +max, int: kind === 'int' };
  if (!path || [p.init, p.c, p.min, p.max].some((x) => !Number.isFinite(x)) || p.c <= 0 || p.min > p.max) throw new Error(`bad --param "${spec}" (path:initial:c:min:max[:int])`);
  return p;
};
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const quant = (p, v) => { v = clamp(v, p.min, p.max); return p.int ? Math.round(v) : v; };
export const buildConfig = (baseName, params, theta, fixed = []) => {
  const base = CONFIGS[baseName]; if (!base) throw new Error(`unknown --base "${baseName}"`);
  const cfg = { label: 'spsa', params: JSON.parse(JSON.stringify(base.params || {})), opts: { ...(base.opts || {}) } };
  for (const f of fixed) setPath(cfg.params, f.path, f.value);
  params.forEach((p, i) => setPath(cfg.params, p.path, quant(p, theta[i])));
  return cfg;
};
// deterministic PRNG so a run is reproducible from --seed
const rng = (seed) => { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); };

export async function spsa({ base = 'base', params, fixed = [], iters, games, nodes, workers = 1, R = 0.2, seed = 1, suite = 'bench/fens/openings.epd', out = null, log = console.error }) {
  let theta = params.map((p) => p.init), history = [], k0 = 0;
  if (out && fs.existsSync(out)) {
    const prev = JSON.parse(fs.readFileSync(out, 'utf8'));
    if (prev.history && prev.history.length) { history = prev.history; theta = history[history.length - 1].theta; k0 = history.length; log(`resuming at iteration ${k0}`); }
  }
  for (let k = k0; k < iters; k++) {
    const ck = params.map((p) => p.c / Math.pow(k + 1, 0.101));
    const rand = rng(seed * 2654435761 + k * 40503);   // per-iteration stream: a resumed run draws the same deltas as a straight one
    const delta = params.map(() => (rand() < 0.5 ? -1 : 1));
    const plus = theta.map((t, i) => quant(params[i], t + ck[i] * delta[i]));
    const minus = theta.map((t, i) => quant(params[i], t - ck[i] * delta[i]));
    const mopts = { a: 'spsa+', b: 'spsa-', cfgA: buildConfig(base, params, plus, fixed), cfgB: buildConfig(base, params, minus, fixed),
      depth: 5, nodes, games, seed: seed * 1000 + k, maxPlies: 300, suite, variety: true, quiet: true, time: 0, sprt: false };
    const res = workers > 1 ? await runMatchParallel(mopts, workers) : runMatch(mopts);
    const sc = res.summary.a.score;          // plus-side score in [0,1]
    const result = 2 * sc - 1;               // -1..1
    const Rk = R / Math.pow(k + 1, 0.602);
    theta = theta.map((t, i) => quant(params[i], t + Rk * ck[i] * result * delta[i]));
    history.push({ k, plus, minus, score: sc, theta: theta.slice() });
    log(`iter ${k + 1}/${iters} plus-score ${(sc * 100).toFixed(1)}%  theta ${theta.map((t, i) => params[i].path.split('.').pop() + '=' + (params[i].int ? t : t.toFixed(4))).join(' ')}`);
    if (out) { fs.mkdirSync(out.replace(/[^/\\]*$/, '') || '.', { recursive: true }); fs.writeFileSync(out, JSON.stringify({ base, params, fixed, games, nodes, history }, null, 1)); }
  }
  return { theta, history };
}

if (/[\\/]spsa\.mjs$/.test(process.argv[1] || '')) {
  const params = multi('param').map(parseParam);
  if (!params.length) { console.error('usage: node bench/spsa.mjs --base NAME --param path:init:c:min:max[:int] [--set path=JSON] [--iters N --games N --nodes N --workers N --R x --seed n --out file]'); process.exit(2); }
  const fixed = multi('set').map((x) => { const i = x.indexOf('='); return { path: x.slice(0, i), value: JSON.parse(x.slice(i + 1)) }; });
  const r = await spsa({ base: flag('base', 'base'), params, fixed, iters: +flag('iters', 100), games: +flag('games', 64), nodes: +flag('nodes', 25000), workers: +flag('workers', 1), R: +flag('R', 0.2), seed: +flag('seed', 1), out: flag('out', null) });
  console.log('tuned (CANDIDATE, confirm with a >=1000-game match before use):');
  r.theta.forEach((t, i) => console.log(`  ${params[i].path} = ${params[i].int ? t : t.toFixed(4)}`));
}
