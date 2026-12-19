/**
 * UCI robustness (extended audit 2026-12-17): malformed input must not kill the engine process.
 * Found by feeding the UCI loop bad FENs, illegal moves and nonsense numbers; an invalid FEN used to
 * throw out of the line handler (exit 1, no readyok).
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const ENGINE = path.join(here, '..', 'src', 'engine', 'index.mjs');
let pass = 0, fail = 0;
const check = (name, ok, detail = '') => { if (ok) { pass++; console.log('ok   ', name); } else { fail++; console.log('FAIL ', name, detail); } };

const run = (lines) => new Promise((resolve) => {
  const p = spawn(process.execPath, [ENGINE, 'uci']); let out = '', err = '';
  p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (err += d));
  const to = setTimeout(() => { p.kill('SIGKILL'); resolve({ code: 'timeout', out, err }); }, 20000);
  p.on('exit', (code) => { clearTimeout(to); resolve({ code, out, err }); });
  p.stdin.write(lines.join('\n') + '\n');
});

// `stop` interrupts a running search (stdin is read on a worker thread)
{
  const t0 = Date.now();
  const r = await new Promise((resolve) => {
    const p = spawn(process.execPath, [ENGINE, 'uci']); let out = '', tStop = 0, tBest = 0;
    p.stdout.on('data', (d) => { out += d; if (!tBest && /bestmove/.test(out)) { tBest = Date.now(); p.stdin.write('quit\n'); } });
    const to = setTimeout(() => { p.kill('SIGKILL'); resolve({ out, tStop, tBest: 0 }); }, 15000);
    p.on('exit', () => { clearTimeout(to); resolve({ out, tStop, tBest }); });
    p.stdin.write('position startpos\ngo infinite\n');
    setTimeout(() => { tStop = Date.now(); p.stdin.write('stop\n'); }, 1500);
  });
  check('go infinite + stop: bestmove arrives soon after stop', r.tBest > 0 && r.tBest - r.tStop < 3000 && r.tBest >= r.tStop && /bestmove [a-h][1-8][a-h][1-8]/.test(r.out), JSON.stringify({ d: r.tBest - r.tStop, out: r.out.slice(-200) }));
  const r2 = await run(['position startpos', 'go infinite', 'stop', 'isready', 'quit']);
  check('stop sent immediately after go infinite still ends it', /bestmove [a-h][1-8][a-h][1-8]/.test(r2.out) && /readyok/.test(r2.out) && r2.code === 0, r2.out);
  check('immediate stop still reports a real score (depth 1, not a placeholder)', /info depth 1 score cp -?\d{1,4} /.test(r2.out) && !/-1000000/.test(r2.out), r2.out);
  const r3 = await run(['position startpos', 'go depth 6', 'quit']);
  check('quit after go depth 6 does not truncate the search', /info depth 6 /.test(r3.out), r3.out.slice(-200));
}
{
  const nodesOf = (o) => Number((o.match(/info depth 5 .*?nodes (\d+)/) || [])[1]);
  const dflt = await run(['position startpos', 'go depth 5', 'quit']);
  const six = await run(['setoption name Hash value 6', 'position startpos', 'go depth 5', 'quit']);
  const big = await run(['setoption name Hash value 64', 'position startpos', 'go depth 5', 'quit']);
  const bad = await run(['setoption name Hash value abc', 'setoption name Hash value -5', 'position startpos', 'go depth 3', 'quit']);
  check('Hash 6 MB equals the built-in default (identical nodes)', nodesOf(dflt.out) > 0 && nodesOf(dflt.out) === nodesOf(six.out), `${nodesOf(dflt.out)} vs ${nodesOf(six.out)}`);
  check('Hash 64 MB is accepted and searches', nodesOf(big.out) > 0 && /bestmove/.test(big.out), big.out || '');
  check('bad Hash values are ignored', /bestmove/.test(bad.out) && bad.code === 0, bad.out);
}
const bestmoves = (o) => o.match(/bestmove \S+/g) || [];
const legalFirst = new Set(['a2a3', 'a2a4', 'b2b3', 'b2b4', 'c2c3', 'c2c4', 'd2d3', 'd2d4', 'e2e3', 'e2e4', 'f2f3', 'f2f4', 'g2g3', 'g2g4', 'h2h3', 'h2h4', 'b1a3', 'b1c3', 'g1f3', 'g1h3']);

for (const [name, fen] of [['garbage FEN', 'not a fen at all'], ['two white kings', '4k3/8/8/8/8/8/8/3KK3 w - - 0 1'], ['no kings', '8/8/8/8/8/8/8/8 w - - 0 1'],
  ['side not to move in check', '4k3/4R3/8/8/8/8/8/4K3 w - - 0 1']]) {
  const r = await run([`position fen ${fen}`, 'isready', 'go depth 2', 'quit']);
  check(`${name}: process survives (exit 0)`, r.code === 0, `exit ${r.code}\n${r.err.slice(0, 200)}`);
  check(`${name}: readyok and a message`, /readyok/.test(r.out) && /info string invalid position/.test(r.out), r.out);
  check(`${name}: the previous (start) position is searched`, legalFirst.has((bestmoves(r.out)[0] || '').split(' ')[1]), r.out);
}
{
  const r = await run(['go depth 2', 'quit']);
  check('go before any position searches the start position', legalFirst.has((bestmoves(r.out)[0] || '').split(' ')[1]), r.out);
}
{
  const r = await run(['position startpos moves e2e4 e2e4 d7d5', 'go depth 2', 'quit']);
  check('illegal move in the list is reported and the list stops there', /illegal move e2e4 ignored/.test(r.out) && r.code === 0, r.out);
}
{
  const r = await run(['position startpos', 'go depth -5', 'go depth abc', 'go nodes -1', 'go movetime -3', 'isready', 'quit']);
  check('negative / non-numeric limits do not crash and still answer', r.code === 0 && bestmoves(r.out).length === 4, r.out + r.err);
}
console.log(`\nuci_robust: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
