// Opening book (src/engine/book.mjs): every line is legal, every book move is legal where it is offered,
// weighted/seeded selection, depth cap, transpositions, UCI option off by default.
import { spawnSync } from 'node:child_process';
import { Position, moveToUci } from '../src/engine/core.mjs';
import { BOOK_LINES, buildBook, openingBook, bookMove, bookStats, moveFromSan, bookKey } from '../src/engine/book.mjs';

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL:', m); } };

let built = null, err = null;
try { built = buildBook(); } catch (e) { err = e; }
ok(built && !err, `all ${BOOK_LINES.length} lines compile through the move generator${err ? ': ' + err.message : ''}`);
let bad = 0;
try { buildBook(['e4 e5 Qa5']); } catch { bad++; }
ok(bad === 1, 'an illegal move in a line is rejected, not skipped');

// every stored move is legal in a position reached by replaying the lines
let checked = 0, illegal = 0;
for (const line of BOOK_LINES) {
  const p = Position.start();
  for (const san of line.split(/\s+/)) {
    const slot = built.get(bookKey(p));
    const legal = new Set(p.legalMoves().map(moveToUci));
    for (const uci of slot.keys()) { checked++; if (!legal.has(uci)) illegal++; }
    p.makeMove(moveFromSan(p, san));
  }
}
ok(checked > 600 && illegal === 0, `${checked} stored moves checked, ${illegal} illegal`);

const st = bookStats();
ok(st.positions > 400 && st.moves >= st.positions, `book size ${st.lines} lines, ${st.positions} positions, ${st.moves} moves`);

// seeded selection is reproducible and follows the weights
const lcg = (s) => () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
const start = Position.start();
const picks = (seed, n) => { const r = lcg(seed), c = {}; for (let i = 0; i < n; i++) { const b = bookMove(start, r); c[b.uci] = (c[b.uci] || 0) + 1; } return c; };
ok(JSON.stringify(picks(5, 300)) === JSON.stringify(picks(5, 300)), 'same seed, same choices');
const c = picks(11, 3000), slot = openingBook().get(bookKey(start));
let tot = 0; for (const e of slot.values()) tot += e.weight;
let maxDev = 0; for (const e of slot.values()) maxDev = Math.max(maxDev, Math.abs((c[e.uci] || 0) / 3000 - e.weight / tot));
ok(maxDev < 0.03, `choice frequencies follow the line weights (max deviation ${maxDev.toFixed(3)})`);

// out of book, and the depth cap
const out = Position.start(); out.makeMove(moveFromSan(out, 'a3')); out.makeMove(moveFromSan(out, 'a6'));
ok(bookMove(out) === null, 'a position outside the book gives no move');
const late = new Position(); late.setFEN('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 20');
ok(bookMove(late) === null, 'beyond the move cap the book is silent');

// transposition: 1.Nf3 d5 2.d4 and 1.d4 d5 2.Nf3 reach the same key
const t1 = Position.start(), t2 = Position.start();
for (const s of ['Nf3', 'd5', 'd4']) t1.makeMove(moveFromSan(t1, s));
for (const s of ['d4', 'd5', 'Nf3']) t2.makeMove(moveFromSan(t2, s));
ok(bookMove(t1, () => 0) !== null && bookMove(t2, () => 0) !== null, 'both move orders of a transposition find the same book entries');
const slotKey = (p) => JSON.stringify([...(bookMove(p, () => 0) ? [bookMove(p, () => 0).uci] : [])]);
ok(slotKey(t1) === slotKey(t2), 'transposed positions give the same book move');

// UCI: off by default, on when asked
const run = (input) => spawnSync(process.execPath, ['src/engine/index.mjs', 'uci'], { input, encoding: 'utf8', timeout: 20000 }).stdout;
const off = run('position startpos\ngo depth 1\nquit\n');
ok(!/info string book/.test(off) && /bestmove /.test(off), 'OwnBook is off by default');
const on = run('setoption name OwnBook value true\nposition startpos\ngo depth 1\nquit\n');
ok(/info string book/.test(on) && /bestmove [a-h][1-8][a-h][1-8]/.test(on), 'OwnBook on: a book move is played from the start position');
ok(/option name OwnBook type check default false/.test(run('uci\nquit\n')), 'OwnBook is announced as a check option, default false');

console.log(`book: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
