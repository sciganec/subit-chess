// emits JSON lines: one per visited position, with the engine's view; python-chess checks them
import fs from 'node:fs';
import { Position, moveToUci, MOVE_FLAGS } from '../../src/engine/core.mjs';
let seed = +process.argv[2] || 1; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const nGames = +process.argv[3] || 200, maxPly = +process.argv[4] || 160;
const starts = ['rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'];
for (const f of ['openings.epd', 'V_val.epd', 'T_train.epd']) {
  try { for (const l of fs.readFileSync(new URL('../fens/', import.meta.url).pathname + f, 'utf8').split('\n')) {
    if (!l || l[0] === '#') continue; const fen = l.split(';')[0].trim().split(/\s+/).slice(0, 6).join(' '); if (fen.split(' ').length >= 4) starts.push(fen); } } catch {}
}
// tricky hand-made starts: castling through check, ep pins, promotions, underpromotion, discovered checks
starts.push('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', '4k3/8/8/2KPp2r/8/8/8/8 w - e6 0 1', '8/P6k/8/8/8/8/p6K/8 w - - 0 1',
  'r3k2r/pPp2ppp/8/8/8/8/PpP2PPP/R3K2R w KQkq - 0 1', '4k3/4r3/8/8/8/8/4R3/4K3 w - - 0 1', '8/8/8/3k4/3P4/8/8/3K4 b - - 0 1',
  'rnbq1bnr/pppkpppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQ - 2 3', '3k4/8/8/8/8/8/8/R3K2R w KQ - 0 1', 'k7/8/8/8/8/8/8/4K2R w K - 0 1');
const out = [];
let bad = 0;
for (let g = 0; g < nGames; g++) {
  const p = new Position(); const start = starts[Math.floor(rnd() * starts.length)]; p.setFEN(start);
  const hist = [];
  for (let ply = 0; ply < maxPly; ply++) {
    const fen = p.fen(); const moves = p.legalMoves();
    // make/unmake round trip + incremental hash for every legal move
    const before = { fen, hlo: p.hashLo, hhi: p.hashHi };
    const kids = [];
    for (const m of moves) {
      p.pushRep(); const u = p.makeMove(m);
      const childFen = p.fen(); const hlo = p.hashLo, hhi = p.hashHi; p.recomputeHash();
      if (hlo !== p.hashLo || hhi !== p.hashHi) { bad++; out.push({ err: 'incremental hash != recompute', fen, move: moveToUci(m) }); }
      const q = new Position(); q.setFEN(childFen, { validate: false }); q.recomputeHash();
      if (q.hashLo !== p.hashLo || q.hashHi !== p.hashHi) { bad++; out.push({ err: 'hash after FEN round trip differs', fen, move: moveToUci(m), childFen }); }
      p.unmakeMove(u); p.popRep();
      if (p.fen() !== before.fen || p.hashLo !== before.hlo || p.hashHi !== before.hhi) { bad++; out.push({ err: 'unmake did not restore', fen, move: moveToUci(m) }); }
      kids.push([moveToUci(m), childFen]);
    }
    const st = p.status();
    out.push({ g, ply, fen, moves: kids, inCheck: p.inCheck(), status: st ? st.reason : null, insuff: p.insufficientMaterial(), rep: p.repetitionCount(), hist: hist.slice(-12) });
    if (!moves.length || (st && st.over)) break;
    const m = moves[Math.floor(rnd() * moves.length)];
    hist.push(fen.split(' ').slice(0, 4).join(' '));
    p.pushRep(); p.makeMove(m);
  }
}
fs.writeFileSync(process.argv[5] || 'fuzz.jsonl', out.map((o) => JSON.stringify(o)).join('\n'));
console.error('records', out.length, 'engine-side errors', bad);
