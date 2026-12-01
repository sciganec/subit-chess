// 6-line "hexagram" features per position, from the engine's own eval groups (ablation differences).
import fs from 'node:fs';
import { Position } from '../../src/engine/core.mjs';
import { evaluateFast, cloneParams, DEFAULT_PARAMS } from '../../src/engine/evaluate.mjs';
const OFF = { mobility: null, bishopPair: 0, doubled: 0, isolated: 0, passed: null, rookOpen: 0, outpost: 0, rookSemiOpen: 0, kingShield: 0, kingOpenFile: 0 };
const mk = (on) => { const p = cloneParams(DEFAULT_PARAMS); Object.assign(p.eval, OFF); for (const k of Object.keys(on)) p.eval[k] = on[k]; return p; };
const full = DEFAULT_PARAMS, none = mk({});
const mob = mk({ mobility: DEFAULT_PARAMS.eval.mobility });
const king = mk({ kingShield: DEFAULT_PARAMS.eval.kingShield, kingOpenFile: DEFAULT_PARAMS.eval.kingOpenFile });
const pawn = mk({ doubled: DEFAULT_PARAMS.eval.doubled, isolated: DEFAULT_PARAMS.eval.isolated, passed: DEFAULT_PARAMS.eval.passed });
const act = mk({ bishopPair: DEFAULT_PARAMS.eval.bishopPair, rookOpen: DEFAULT_PARAMS.eval.rookOpen, rookSemiOpen: DEFAULT_PARAMS.eval.rookSemiOpen, outpost: DEFAULT_PARAMS.eval.outpost });
const out = [];
for (const f of process.argv.slice(2)) {
  const lines = fs.readFileSync(f, 'utf8').split('\n').filter(Boolean); const cut = Math.floor(lines.length * 0.9);
  lines.forEach((l, i) => {
    const d = JSON.parse(l); const p = new Position(); p.setFEN(d.fen);
    const m0 = evaluateFast(p, none);
    const g = [m0, evaluateFast(p, act) - m0, evaluateFast(p, mob) - m0, evaluateFast(p, king) - m0, evaluateFast(p, pawn) - m0];
    // initiative: stm has a legal checking move
    let chk = 0; const them = p.turn ^ 1;
    for (const m of p.legalMoves()) { const u = p.makeMove(m); const c = p.inCheck(them); p.unmakeMove(u); if (c) { chk = 1; break; } }
    out.push({ g, chk, h: d.h, s: d.s, r: d.r, w: d.fen.split(' ')[1] === 'w' ? 1 : 0, te: i >= cut ? 1 : 0 });
  });
}
fs.writeFileSync(process.argv[2].replace(/h\.jsonl$/, '') + '_hexa.json', JSON.stringify(out));
console.error('rows', out.length);
