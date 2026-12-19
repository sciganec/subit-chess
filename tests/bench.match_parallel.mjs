/** `match.mjs --workers N` must reproduce the sequential result exactly (same games, same order, same SPRT stop). */
import { runMatch, runMatchParallel } from '../bench/match.mjs';
const opts = { a: 'base', b: 'plain', depth: 3, nodes: 1500, games: 8, seed: 3, maxPlies: 120, suite: 'bench/fens/openings.epd', variety: true, quiet: true };
const key = (r) => r.games.map((g) => [g.score, g.fen, g.aWhite, g.plies.length, g.nodes].join('|')).join(';');
let fails = 0; const check = (n, ok) => { if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${n}`); };
const seq = runMatch(opts);
const par = await runMatchParallel(opts, 2);
check('2 workers: identical games, order and score', key(seq) === key(par) && seq.summary.a.score === par.summary.a.score);
const sOpts = { ...opts, games: 40, sprt: true, elo0: 0, elo1: 400 };   // wide window: stops early
const s1 = runMatch(sOpts), s2 = await runMatchParallel(sOpts, 3);
check('SPRT stops at the same game with 3 workers', s1.games.length === s2.games.length && key(s1) === key(s2));
console.log(fails === 0 ? '\nPARALLEL MATCH OK' : `\n${fails} FAILURE(S)`);
process.exit(fails === 0 ? 0 : 1);
