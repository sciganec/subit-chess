#!/usr/bin/env node
/**
 * EPD checker: does the engine find the `bm` move (or avoid the `am` move)?
 *
 *   node bench/epd_check.mjs bench/fens/mates.epd [--depth 6 | --nodes 200000] [--min 0.95] [--verbose]
 *
 * Modes
 *   --depth N / --nodes N   one search per position with that budget; solved = the move matches
 *   --config NAME           run a configuration from bench/match.mjs (e.g. gravity, probcut) instead of the shipped defaults
 *   --solve [--max-depth D] (default D = 10) search depth 1, 2, ... until the move matches and report the depth and the nodes
 *                           of the search that first solved it: a low-noise, game-free measure of how fast selective
 *                           search sees a proved tactic (use it to compare two builds, e.g. before/after a pruning change)
 * Exit code 1 when the solved fraction is below --min (default 1.0 for a suite with proved answers).
 * Moves are compared as SAN with check/mate marks and annotations stripped.
 */
import { readFileSync } from 'node:fs';
import { Engine } from '../src/engine/index.mjs';
import { CONFIGS } from './match.mjs';
import { cloneParams, DEFAULT_PARAMS } from '../src/engine/evaluate.mjs';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 && args[i + 1] !== undefined ? Number(args[i + 1]) : d; };
if (!file) { console.error('usage: node bench/epd_check.mjs <file.epd> [--depth N | --nodes N] [--min F] [--verbose]'); process.exit(2); }
const fixedDepth = opt('--depth', 0), nodes = opt('--nodes', 0), minFrac = opt('--min', 1), verbose = args.includes('--verbose');
const solveMode = args.includes('--solve') || (!fixedDepth && !nodes), maxDepth = opt('--max-depth', 10);
const solveDepths = [], solveNodes = [];
const cfgName = args.includes('--config') ? args[args.indexOf('--config') + 1] : 'base';
if (!CONFIGS[cfgName]) { console.error(`unknown config ${cfgName}`); process.exit(2); }
const merge = (t, u) => { for (const k of Object.keys(u)) { if (u[k] && typeof u[k] === 'object' && !Array.isArray(u[k]) && t[k] && typeof t[k] === 'object') merge(t[k], u[k]); else t[k] = u[k]; } return t; };
const makeParams = () => merge(cloneParams(DEFAULT_PARAMS), CONFIGS[cfgName].params || {});
const norm = (s) => s.replace(/[+#!?]/g, '');

let total = 0, solved = 0, longer = 0; const failed = [];
for (const raw of readFileSync(file, 'utf8').split('\n')) {
  const line = raw.trim(); if (!line || line.startsWith('#')) continue;
  const parts = line.split(';').map((x) => x.trim()).filter(Boolean);
  const head = parts[0].split(/\s+/); const fen = head.slice(0, 4).join(' ') + ' 0 1';
  let bm = [], am = [], id = '';
  const ops = [parts[0].split(/\s+/).slice(4).join(' '), ...parts.slice(1)];
  for (const op of ops) {
    const m = /^(bm|am|id)\s+(.*)$/.exec(op); if (!m) continue;
    if (m[1] === 'bm') bm = m[2].split(/\s+/).map(norm); else if (m[1] === 'am') am = m[2].split(/\s+/).map(norm); else id = m[2].replace(/"/g, '');
  }
  if (!bm.length && !am.length) continue;
  const fresh = () => { const e = new Engine(makeParams(), { ttBits: 18, usePlans: false, useMeta: false, adaptiveTime: false, ...(CONFIGS[cfgName].opts || {}) }); e.setFEN(fen); return e; };
  // a `mateN-k` position counts as solved only when the engine also reports a mate score: a lucky first guess does not count
  const isMate = /^mate\d+-/.test(id);
  const matches = (r) => { const san = norm(r.san || ''); return (bm.length ? bm.includes(san) : true) && (am.length ? !am.includes(san) : true) && (!isMate || Math.abs(r.score) > 90000); };
  let r, ok;
  if (solveMode) {
    ok = false;
    for (let d = 1; d <= maxDepth; d++) {
      r = fresh().search({ depth: d, fixedTime: true });
      if (matches(r)) { ok = true; solveDepths.push(d); solveNodes.push(r.nodes); break; }
    }
  } else {
    r = fresh().search(nodes ? { depth: 64, nodes, fixedTime: true } : { depth: fixedDepth, fixedTime: true });
    ok = matches(r);
  }
  total++; if (ok) solved++; else { if (isMate && Math.abs(r.score) > 90000) longer++; failed.push({ id, fen, got: r.san, bm, am, depth: r.depth, score: r.score }); }
  if (verbose) console.log(`${ok ? 'ok  ' : 'FAIL'} ${id.padEnd(10)} got ${String(r.san).padEnd(8)} bm ${bm.join('/')} depth ${r.depth} nodes ${r.nodes} score ${Math.round(r.score)}`);
}
const frac = total ? solved / total : 0;
console.log(`epd_check ${file} [${cfgName}]: ${solved}/${total} solved (${(frac * 100).toFixed(1)}%)`);
if (solveMode && solveDepths.length) {
  const sorted = [...solveDepths].sort((a, b) => a - b); const med = sorted[Math.floor(sorted.length / 2)];
  console.log(`  solve depth: median ${med}, mean ${(solveDepths.reduce((a, b) => a + b, 0) / solveDepths.length).toFixed(2)}, max ${sorted[sorted.length - 1]}; nodes of the solving search: total ${solveNodes.reduce((a, b) => a + b, 0)}`);
}
if (longer) console.log(`  of the misses, ${longer} reported a (longer) forced mate with a different move: the engine stops at the first mate score, not the shortest`);
for (const f of failed.slice(0, 20)) console.log(`  FAIL ${f.id} got ${f.got} expected ${f.bm.join('/')}${f.am.length ? ' avoid ' + f.am.join('/') : ''} (d${f.depth}, ${Math.round(f.score)}) ${f.fen}`);
process.exit(frac + 1e-9 >= minFrac ? 0 : 1);
