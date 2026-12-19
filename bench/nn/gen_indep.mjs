/**
 * Independent-position generator for the Phase-5 data project (docs/ROADMAP.md).
 *   node bench/nn/gen_indep.mjs --games 200 --seed 1 --playDepth 4 --labelDepth 8 --per 2 --out indep.jsonl
 * Each game is played by the engine against itself at --playDepth from a seeded random opening; --per quiet positions
 * are drawn at random plies of that game (not adjacent), each re-labelled with a deeper --labelDepth search
 * ("s": cp for the side to move) plus the game result ("r", White's view). Data = the engine's own play only.
 * Prints positions/min so the real cost of independent data is measured, not assumed.
 */
import fs from 'node:fs';
import { Engine } from '../../src/engine/index.mjs';
import { makeStartFEN } from '../../src/engine/learn.mjs';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const games = +arg('games', 100), seed0 = +arg('seed', 1), playDepth = +arg('playDepth', 4), labelDepth = +arg('labelDepth', 8), per = +arg('per', 2), out = arg('out', 'indep.jsonl'), maxPlies = +arg('maxPlies', 240);
let rs = seed0 * 7919 + 13; const rnd = () => ((rs = (rs * 1664525 + 1013904223) >>> 0) / 4294967296);
const fd = fs.openSync(out, 'a'); let nPos = 0; const t0 = Date.now();
for (let g = 0; g < games; g++) {
  const e = new Engine(undefined, { ttBits: 18, usePlans: false, useMeta: false, adaptiveTime: false });
  e.setFEN(makeStartFEN(seed0 * 100000 + g, 6));
  const cand = []; let result = 0;
  for (let ply = 0; ply < maxPlies; ply++) {
    const st = e.pos.status(); if (st && st.over) { result = st.result === 'white' ? 1 : st.result === 'black' ? -1 : 0; break; }
    const fen = e.fen; const r = e.search({ depth: playDepth, fixedTime: true }); if (!r.move) break;
    const cap = e.pos.board[(8 - +r.uci[3]) * 16 + (r.uci.charCodeAt(2) - 97)] !== 0;
    if (ply >= 8 && !e.pos.inCheck() && !cap && Math.abs(r.score) < 3000) cand.push({ ply, fen });
    e.play(r.uci);
  }
  const rr = result === 1 ? 1 : result === -1 ? 0 : 0.5;
  const picked = [];
  while (picked.length < Math.min(per, cand.length)) { const c = cand[Math.floor(rnd() * cand.length)]; if (picked.every((p) => Math.abs(p.ply - c.ply) >= 6)) picked.push(c); else if (cand.length < per * 6) break; }
  let buf = '';
  for (const c of picked) {
    const l = new Engine(undefined, { ttBits: 18, usePlans: false, useMeta: false, adaptiveTime: false }); l.setFEN(c.fen);
    const lr = l.search({ depth: labelDepth, fixedTime: true });
    if (Math.abs(lr.score) < 3000) { buf += JSON.stringify({ fen: c.fen, s: Math.round(lr.score), r: rr, ply: c.ply }) + '\n'; nPos++; }
  }
  fs.writeSync(fd, buf);
}
const min = (Date.now() - t0) / 60000;
console.error(`positions ${nPos} in ${min.toFixed(2)} min = ${(nPos / min).toFixed(1)} pos/min (one process)`);
