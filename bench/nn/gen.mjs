/**
 * Labelled positions for the small eval net (SUBIT autonomy: data = the engine's own play only).
 *   node bench/nn/gen.mjs --games 100 --seed 1 --depth 5 --out data.jsonl
 * One line per quiet position: {"fen", "s": search score in cp for the side to move, "r": game result from White's view}.
 * Games start from seeded random 6-ply openings and are played at fixed depth by the engine against itself.
 */
import fs from 'node:fs';
import { Engine } from '../../src/engine/index.mjs';
import { makeStartFEN } from '../../src/engine/learn.mjs';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const games = +arg('games', 100), seed0 = +arg('seed', 1), depth = +arg('depth', 5), out = arg('out', 'nn.jsonl'), maxPlies = +arg('maxPlies', 240);
const fd = fs.openSync(out, 'a'); let nPos = 0;
for (let g = 0; g < games; g++) {
  const e = new Engine(undefined, { ttBits: 18, usePlans: false, useMeta: false, adaptiveTime: false });
  e.setFEN(makeStartFEN(seed0 * 100000 + g, 6));
  const samples = []; let result = 0;
  for (let ply = 0; ply < maxPlies; ply++) {
    const st = e.pos.status(); if (st && st.over) { result = st.result === 'white' ? 1 : st.result === 'black' ? -1 : 0; break; }
    const fen = e.fen, r = e.search({ depth, fixedTime: true }); if (!r.move) break;
    const cap = r.uci.length >= 4 && e.pos.board[(8 - +r.uci[3]) * 16 + (r.uci.charCodeAt(2) - 97)] !== 0;
    if (ply >= 8 && !e.pos.inCheck() && !cap && Math.abs(r.score) < 3000) samples.push({ fen, s: Math.round(r.score) });
    e.play(r.uci);
  }
  const rr = result === 1 ? 1 : result === -1 ? 0 : 0.5; let buf = '';
  for (const x of samples) { buf += JSON.stringify({ ...x, r: rr }) + '\n'; nPos++; }
  fs.writeSync(fd, buf);
}
console.error('positions', nPos);
