// C64-TRIT telemetry adapter tests (docs/spec/SUBIT-CHESS-SUBIT-TRIT-v0.1.md §9).
import { ContextProfile } from '../src/engine/context.mjs';
import {
  c64FromIndices, c64FromProfile, applyRound, routeCandidates,
  expectedRouteCount, telemetryRecord, TRITS,
} from '../src/engine/c64trit.mjs';
import { Engine } from '../src/engine/index.mjs';

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL:', m); } };

// §9.1.1: 64 states, unique code6
const codes = new Set();
for (let i = 0; i < 4; i++) for (let z = 0; z < 4; z++) for (let p = 0; p < 4; p++) {
  const c = c64FromIndices([i, z, p]);
  codes.add(c.code6);
  ok(c.code === 16 * i + 4 * z + p, 'code formula');
}
ok(codes.size === 64, '64 unique code6');
// §2.2 example: ATTACK(2), CENTER(3), ENDGAME(2) -> 101110
ok(c64FromIndices([2, 3, 2]).code6 === '101110', 'spec example code6');
ok(c64FromIndices([2, 3, 2]).labels.join() === 'ATTACK,CENTER,ENDGAME', 'spec example labels');

// §9.1.3: argmax tie rule matches ContextProfile.key()
const prof = new ContextProfile();
prof.w.set([0.5, 0.5, 0.1, 0.5]); prof.z.set([0, 0, 0, 0]); prof.p.set([0.1, 0.9, 0.9, 0]);
ok(c64FromProfile(prof).indices.join() === '0,0,1', 'first-index tie rule');
ok(prof.key() === 'QUIET|GLOBAL|MIDDLEGAME', 'key() agrees');

// §9.1.4: local cycle and inverses, all 12 cases per axis value
for (let q = 0; q < 4; q++) {
  ok(applyRound([q, q, q], ['+', '+', '+'])[0] === (q + 1) % 4, 'forward step');
  ok(applyRound([q, q, q], ['-', '-', '-'])[0] === (q + 3) % 4, 'reverse step');
  ok(applyRound([q, q, q], ['0', '0', '0'])[0] === q, 'identity');
  let s = [q, q, q];
  for (let n = 0; n < 4; n++) s = applyRound(s, ['+', '+', '+']);
  ok(s[0] === q, 'cycle closure ++++');
  ok(applyRound(applyRound([q, q, q], ['+', '+', '+']), ['-', '-', '-'])[0] === q, 'inverse +-');
  ok(applyRound(applyRound([q, q, q], ['+', '+', '+']), ['+', '+', '+'])[0] === (q + 2) % 4, 'half-turn');
}

// §9.1.5-6: all 4096 endpoint pairs, multiplicity formula, endpoint correctness
let totalConfigs = 0;
for (let a = 0; a < 64; a++) {
  const ai = [a >> 4, (a >> 2) & 3, a & 3];
  let sum = 0;
  for (let b = 0; b < 64; b++) {
    const bi = [b >> 4, (b >> 2) & 3, b & 3];
    const routes = routeCandidates(ai, bi);
    ok(routes.length === expectedRouteCount(ai, bi), `multiplicity ${a}->${b}`);
    for (const r of routes) {
      const end = applyRound(applyRound(ai, r.T1), r.T2);
      ok(end.join() === bi.join(), 'route reaches B');
      ok(r.intermediate_indices.join() === applyRound(ai, r.T1).join(), 'intermediate consistent');
    }
    // distinct routes remain distinct (TRIT-04)
    const keys = new Set(routes.map((r) => r.T1.join() + '/' + r.T2.join()));
    ok(keys.size === routes.length, 'routes distinct');
    sum += routes.length;
  }
  ok(sum === 729, 'multiplicity sum 729 per initial state');
  totalConfigs += sum;
}
ok(totalConfigs === 46656, '46,656 configurations');

// §6 record shape + provenance
const before = new ContextProfile(); before.w[0] = 1; before.z[0] = 1; before.p[0] = 1;
const after = new ContextProfile(); after.w[2] = 1; after.z[3] = 1; after.p[1] = 1;
const rec = telemetryRecord({
  fenBefore: 'start', moveUci: 'e2e4', fenAfter: 'after', before, after,
});
ok(rec.schema === 'subit-chess-trit/0.1', 'schema');
ok(rec.morphology.before.code6 === '000000', 'before code6');
ok(rec.morphology.after.code6 === '101101', 'after code6 (spec §6 example)');
ok(rec.trajectory.selected_hypothesis === null, 'no selected hypothesis');
ok(rec.trajectory.candidate_count === expectedRouteCount([0, 0, 0], [2, 3, 1]), 'candidate count');
ok(rec.source.move_uci === 'e2e4' && !('candidate_move' in rec.source), 'observed provenance');
const cand = telemetryRecord({ fenBefore: 's', moveUci: 'e2e4', fenAfter: 'a', before, after, candidateMove: true });
ok(cand.source.candidate_move === 'e2e4' && !('move_uci' in cand.source), 'candidate provenance');

// §9.2 non-regression: building telemetry records must not change search
const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
const run = () => {
  const e = new Engine();
  e.setFEN(fen);
  const r = e.search({ depth: 4 });
  return { uci: r.uci, score: r.score, nodes: r.nodes };
};
const base1 = run();
for (let n = 0; n < 50; n++) telemetryRecord({ fenBefore: fen, moveUci: 'd2d4', fenAfter: fen, before, after });
const base2 = run();
ok(base1.uci === base2.uci && base1.score === base2.score && base1.nodes === base2.nodes,
  'SEARCH-01 decision isolation');

console.log(`c64trit: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
