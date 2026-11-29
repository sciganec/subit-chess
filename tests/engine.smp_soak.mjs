// Opt-in SMP soak (audit R-07/R-08). NOT wired into test:engine.
// Bounded by iterations/time budget; deterministic PRNG. No strength claim.
// Usage:
//   node tests/engine.smp_soak.mjs [iterations=200] [maxMsPerSearch=80]
//   node tests/engine.smp_soak.mjs --profile=short|medium|long
// Profiles are explicit bounded campaigns (opt-in only):
//   short:  200 iterations, 80ms/search
//   medium: 1000 iterations, 80ms/search
//   long:   5000 iterations, 120ms/search (longer runtime; explicit opt-in)
import { Engine } from '../src/engine/index.mjs';
import { createPool } from '../src/engine/smp.mjs';
import { moveToUci } from '../src/engine/core.mjs';

const profileArg = process.argv.find(a => a.startsWith('--profile='));
const profile = profileArg ? profileArg.split('=')[1] : (process.env.SMP_SOAK_PROFILE || '');
const profiles = {
  short: { iterations: 200, maxMs: 80 },
  medium: { iterations: 1000, maxMs: 80 },
  long: { iterations: 5000, maxMs: 120 },
};
const p = profiles[profile] || null;
const iterations = Math.max(1, Number(process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : (p?.iterations ?? 200)));
const maxMs = Math.max(10, Number(process.argv[3] && !process.argv[3].startsWith('--') ? process.argv[3] : (p?.maxMs ?? 80)));
let seed = 0xC0FFEE;
function rnd() { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed; }
function pick(arr) { return arr[rnd() % arr.length]; }

const fens = [
  'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4',
  'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
  '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1',
  'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10',
  '4r3/8/8/8/8/8/4K3/7k w - - 0 1',
  '8/P7/8/8/8/8/7k/4K3 w - - 0 1',
];

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.error('FAIL', m); } };

for (const helpers of [1, 2]) {
  const e = new Engine();
  const pool = createPool(e, helpers, { ttBits: 16 });
  try {
    ok(pool.tt && pool.tt.buffers, `helpers=${helpers}: pool has TT`);
    ok(pool.workers.length === helpers, `helpers=${helpers}: worker count`);
    ok(Number.isFinite(pool.tt.size) && pool.tt.size > 0, `helpers=${helpers}: TT size sane`);
    for (let i = 0; i < iterations; i++) {
      const fen = pick(fens);
      e.setFEN(fen);
      const legal = new Set(e.pos.legalMoves().map(moveToUci));
      const mode = rnd() % 4;
      if (mode === 0) pool.start(fen, 5 + (rnd() % 20), 6);
      if (mode === 1) { pool.start(fen, 5, 4); pool.stop(); }
      const opts = (rnd() % 3 === 0)
        ? { depth: 2 + (rnd() % 3) }
        : { timeMs: 20 + (rnd() % Math.max(1, maxMs - 20)), fixedTime: true };
      const r = e.search(opts);
      const mv = moveToUci(r.move);
      ok(legal.has(mv), `helpers=${helpers} i=${i}: legal ${mv} fen=${fen}`);
      ok(Number.isFinite(r.score), `helpers=${helpers} i=${i}: finite score`);
      ok(r.depth >= 1, `helpers=${helpers} i=${i}: depth>=1`);
      ok(Number.isFinite(pool.tt.hits), `helpers=${helpers} i=${i}: TT hits finite`);
      ok(Number.isFinite(pool.tt.cutoffs), `helpers=${helpers} i=${i}: TT cutoffs finite`);
      if ((i + 1) % 50 === 0) console.log(`helpers=${helpers} progress ${i + 1}/${iterations}`);
    }
    pool.stop();
    // Shared-TT sanity after soak: TT object stable and still produces legal results.
    ok(pool.tt && pool.tt.buffers, `helpers=${helpers}: TT buffers still present`);
    e.setFEN(fens[0]);
    const r = e.search({ depth: 3 });
    ok(moveToUci(r.move) && r.depth >= 1, `helpers=${helpers}: usable after soak`);
    const legal0 = new Set(e.pos.legalMoves().map(moveToUci));
    ok(legal0.has(moveToUci(r.move)), `helpers=${helpers}: post-soak move legal`);
  } finally {
    pool.close();
  }
}

console.log(`smp_soak: ${pass} passed, ${fail} failed (iterations=${iterations}, maxMs=${maxMs}, profile=${profile || 'custom/default'})`);
if (fail) process.exit(1);
console.log('SMP_SOAK OK');
