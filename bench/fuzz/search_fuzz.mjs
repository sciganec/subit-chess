// bestmove legality + mate-in-1 detection + node budget behaviour on fuzz positions
import fs from 'node:fs';
import { Engine } from '../../src/engine/index.mjs';
import { Position, moveToUci } from '../../src/engine/core.mjs';
const recs = fs.readFileSync(process.argv[2], 'utf8').split('\n').filter(Boolean).map(JSON.parse).filter((r) => !r.err && r.moves.length && !r.status);
const mates = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));   // fens with a mate in one (from python-chess)
let n = 0, illegal = 0, noMove = 0, thrown = 0; const stride = Math.max(1, Math.floor(recs.length / 1500));
const e = new Engine(undefined, { ttBits: 16, usePlans: false, useMeta: false, adaptiveTime: false });
for (let i = 0; i < recs.length; i += stride) {
  const r = recs[i]; n++;
  try {
    e.newGame && e.newGame(); e.setFEN ? e.setFEN(r.fen) : e.pos.setFEN(r.fen);
    const res = e.search({ depth: 3, fixedTime: true });
    if (!res.move) { noMove++; console.error('NOMOVE', r.fen, 'legal', r.moves.length, 'score', res.score, 'depth', res.depth); continue; }
    if (!r.moves.some(([u]) => u === res.uci)) { illegal++; console.error('ILLEGAL', r.fen, res.uci); }
  } catch (err) { thrown++; console.error('THROW', r.fen, String(err).slice(0, 120)); }
}
console.log(`legality: ${n} positions, illegal ${illegal}, no move ${noMove}, exceptions ${thrown}`);
let missed = 0, mn = 0;
for (const fen of mates) {
  mn++; e.setFEN ? e.setFEN(fen) : e.pos.setFEN(fen);
  const res = e.search({ depth: 3, fixedTime: true });
  const p = new Position(); p.setFEN(fen); const m = p.legalMoves().find((x) => moveToUci(x) === res.uci); let mate = false;
  if (m) { p.makeMove(m); mate = p.status() && p.status().reason === 'checkmate'; }
  if (!mate) { missed++; if (missed <= 5) console.error('MISSED MATE-IN-1', fen, res.uci, res.score); }
}
console.log(`mate-in-1: ${mn} positions, missed ${missed}`);
