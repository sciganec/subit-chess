// Adds the handcrafted static eval ("h", centipawns, side-to-move relative) to each line of a data file.
//   node bench/nn/prep.mjs in.jsonl out.jsonl
import fs from 'node:fs';
import { Position } from '../../src/engine/core.mjs';
import { evaluateFast } from '../../src/engine/evaluate.mjs';
const [inp, outp] = process.argv.slice(2);
const out = fs.openSync(outp, 'w'); let n = 0;
for (const l of fs.readFileSync(inp, 'utf8').split('\n')) {
  if (!l) continue; const d = JSON.parse(l); const p = new Position(); p.setFEN(d.fen);
  d.h = Math.round(evaluateFast(p)); fs.writeSync(out, JSON.stringify(d) + '\n'); n++;
}
console.error('prepared', n);
