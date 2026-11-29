// SMP stress smoke (audit R-07/R-08). Bounded, deterministic-ish, no strength claim.
import { Engine } from '../src/engine/index.mjs';
import { createPool } from '../src/engine/smp.mjs';
import { moveToUci } from '../src/engine/core.mjs';

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL:', m); } };

const fens = [
  'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4',
  'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
  '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1',
  'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10',
];

for (const helpers of [0, 1, 2]) {
  const e = new Engine();
  const pool = helpers > 0 ? createPool(e, helpers, { ttBits: 16 }) : null;
  try {
    for (let i = 0; i < 20; i++) {
      const fen = fens[i % fens.length];
      e.setFEN(fen);
      const legal = new Set(e.pos.legalMoves().map(moveToUci));
      const opts = i % 3 === 0 ? { depth: 4 } : { timeMs: i % 3 === 1 ? 40 : 80, fixedTime: true };
      const r = e.search(opts);
      const mv = moveToUci(r.move);
      ok(legal.has(mv), `helpers=${helpers} i=${i}: legal move ${mv}`);
      ok(r.depth >= 1, `helpers=${helpers} i=${i}: depth>=1`);
      ok(Number.isFinite(r.score), `helpers=${helpers} i=${i}: finite score`);
      ok(typeof r.completed === 'boolean', `helpers=${helpers} i=${i}: completed bool`);
    }
    if (pool) {
      // repeated stop/start pressure with interleaved searches
      for (let i = 0; i < 15; i++) {
        const fen = fens[i % fens.length];
        e.setFEN(fen);
        pool.start(fen, 10, 6);
        if (i % 2 === 0) pool.stop();
        const r = e.search({ timeMs: 30, fixedTime: true });
        const legal = new Set(e.pos.legalMoves().map(moveToUci));
        ok(legal.has(moveToUci(r.move)), `helpers=${helpers} stop/start ${i}: legal`);
        ok(Number.isFinite(r.score), `helpers=${helpers} stop/start ${i}: finite`);
      }
      pool.stop();
    }
  } finally {
    if (pool) pool.close();
  }
  // engine should remain usable after pool close / no pool
  e.setFEN(fens[0]);
  const r = e.search({ depth: 3 });
  ok(r.depth >= 1, `helpers=${helpers} post-close usable`);
}

console.log(`smp_stress: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
console.log('SMP_STRESS OK');
