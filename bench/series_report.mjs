#!/usr/bin/env node
/**
 * Report for one or more match result files of the SAME hook test (Phase-1 protocol).
 *   node bench/series_report.mjs results_a.json results_b.json [--elo0 0 --elo1 15] [--md]
 * Re-derives W/D/L from the stored games (does not trust the stored summary), checks that the series differ only in
 * seed, and prints per series and pooled: W/D/L, score, Elo with the 95 % CI (two methods: match.mjs symmetric band and
 * the score-interval mapped through the Elo curve), the trinomial SPRT LLR with its bounds (computed after the fact on the
 * pooled games, not a sequential test), and a verdict: H1 / H0 only when the LLR crosses a bound, else INCONCLUSIVE.
 */
import fs from 'node:fs';
import { sprtStatus } from './match.mjs';

const args = process.argv.slice(2);
const files = args.filter((a) => a.endsWith('.json'));
const val = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? +args[i + 1] : d; };
const elo0 = val('elo0', 0), elo1 = val('elo1', 15), md = args.includes('--md');
if (!files.length) { console.error('usage: node bench/series_report.mjs a.json [b.json ...] [--elo0 0 --elo1 15] [--md]'); process.exit(2); }

const elo = (p) => -400 * Math.log10(1 / Math.min(0.995, Math.max(0.005, p)) - 1);
function stats(games) {
  const w = games.filter((g) => g.score === 1).length, d = games.filter((g) => g.score === 0.5).length, l = games.filter((g) => g.score === 0).length;
  const n = games.length, m = (w + d / 2) / n;
  const v = (w * (1 - m) ** 2 + d * (0.5 - m) ** 2 + l * m ** 2) / n, se = Math.sqrt(v / n);
  const p = Math.min(0.99, Math.max(0.01, m));
  return { n, w, d, l, score: m, elo: elo(m), ciLo: elo(m - 1.96 * se), ciHi: elo(m + 1.96 * se), symCi: (400 / Math.LN10) * 1.96 * se / (p * (1 - p)), sprt: sprtStatus(w, d, l, elo0, elo1) };
}
const runs = files.map((f) => { const r = JSON.parse(fs.readFileSync(f, 'utf8')); return { f, r, games: r.games, s: stats(r.games) }; });
const fmt = (s) => `${s.w}W ${s.d}D ${s.l}L  ${(s.score * 100).toFixed(1)} %  Elo ${s.elo >= 0 ? '+' : ''}${s.elo.toFixed(0)} [${s.ciLo.toFixed(0)}, ${s.ciHi.toFixed(0)}] (±${s.symCi.toFixed(0)} sym.)  LLR ${s.sprt.llr.toFixed(2)} [${s.sprt.la.toFixed(2)}, ${s.sprt.lb.toFixed(2)}]`;

const keys = ['a', 'b'], optKeys = ['games', 'nodes', 'depth', 'suite', 'variety', 'maxPlies', 'time', 'sprt'];
const same = runs.every((x) => keys.every((k) => x.r.configs[k] === runs[0].r.configs[k]) && optKeys.every((k) => JSON.stringify(x.r.opts[k]) === JSON.stringify(runs[0].r.opts[k])));
const seeds = runs.map((x) => x.r.opts.seed);
const errors = runs.reduce((a, x) => a + x.games.filter((g) => g.error).length, 0);
const storedOk = runs.every((x) => Math.abs((x.r.summary?.a?.score ?? x.s.score) - x.s.score) < 1e-9);
const pooled = stats(runs.flatMap((x) => x.games));
const verdict = pooled.sprt.decision === 'CONTINUE' ? 'INCONCLUSIVE (LLR inside the bounds)' : pooled.sprt.decision;

const L = [];
L.push(`${runs[0].r.configs.a} vs ${runs[0].r.configs.b}  (${runs[0].r.opts.nodes ? runs[0].r.opts.nodes + ' nodes/move' : 'depth ' + runs[0].r.opts.depth}, suite ${runs[0].r.opts.suite}, variety ${runs[0].r.opts.variety})`);
runs.forEach((x, i) => L.push(`  series ${i + 1} seed ${x.r.opts.seed} (${x.s.n} games, ${x.f}): ${fmt(x.s)}`));
L.push(`  pooled (${pooled.n} games): ${fmt(pooled)}`);
L.push(`  SPRT window [${elo0}, ${elo1}] alpha=beta=0.05, evaluated after the fact on the pooled games => ${verdict}`);
L.push(`  checks: identical configs/options across series: ${same}; distinct seeds: ${new Set(seeds).size === seeds.length} (${seeds.join(', ')}); game errors: ${errors}; stored summary == recomputed: ${storedOk}`);
console.log(md ? L.map((l) => (l.startsWith('  ') ? '- ' + l.trim() : '**' + l + '**')).join('\n') : L.join('\n'));
