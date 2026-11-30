// Adversarial Lazy SMP guardrails (R-07/R-08). Bounded, deterministic, no strength claim.
// Standalone audit test: helper hints and cancellation flags must never decide or publish a move.
import { Engine } from '../src/engine/index.mjs';
import { Position, moveToUci } from '../src/engine/core.mjs';
import { createPool } from '../src/engine/smp.mjs';
import { MATE, TT_EXACT } from '../src/engine/search.mjs';

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL:', m); } };

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const OTHER = '8/8/8/8/8/8/8/4K2k w - - 0 1';
const fens = [
  START,
  'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4',
  'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1'
];

const engine = new Engine();
const pool = createPool(engine, 2, { ttBits: 18 });
try {
  // A helper sees no repetition history and can have a stale/wrong context. A
  // forged mate hint under the root key must not become the main search's move.
  const root = Position.fromFEN(START);
  const rootLegal = new Set(root.legalMoves().map(moveToUci));
  const foreign = Position.fromFEN(OTHER).legalMoves().find((m) => !rootLegal.has(moveToUci(m)));
  ok(foreign !== undefined, 'foreign-context move differs from every root legal move');
  const key = root.ttKey;
  const idx = (key % pool.tt.size) | 0;
  pool.tt.store(key, 16, MATE, TT_EXACT, foreign, 0);
  pool.tt.age[idx] = pool.tt.generation + 1; // survive the generation bump at search start
  const seen = pool.tt.probe(key, 16, -1000000, 1000000, 0);
  ok(seen && seen.move === foreign && seen.flag === TT_EXACT, 'forged helper hint is visible in the shared TT');

  engine.setFEN(START);
  const r1 = engine.search({ depth: 3 });
  const mv1 = moveToUci(r1.move);
  ok(rootLegal.has(mv1), `main rejects forged hint and returns a legal move (${mv1})`);
  ok(mv1 !== moveToUci(foreign), 'main does not adopt a foreign-context mate hint');
  ok(Number.isFinite(r1.score), 'main score remains finite under a forged mate hint');
  ok(r1.completed && r1.depth === 3, 'main completes its own depth under helper contention');
  ok(r1.boundary.termination !== 'RESOURCE_LIMIT', 'helper stop flag does not relabel main search as resource-limited');

  // A stop flag armed before a search must roll the partial iteration back:
  // depth/score/PV are published only from a completed iteration.
  const stopFlag = new Int32Array(new SharedArrayBuffer(4));
  engine.searcher.stopFlag = stopFlag;
  engine.searcher.stopId = 0;
  Atomics.store(stopFlag, 0, 1);
  engine.setFEN(START);
  const r2 = engine.search({ depth: 4 });
  ok(rootLegal.has(moveToUci(r2.move)), 'pre-armed cancellation still returns a legal move');
  ok(r2.depth === 0 && !r2.completed, 'pre-armed cancellation publishes no completed depth');
  ok(r2.boundary.termination === 'INCOMPLETE', 'pre-armed cancellation is reported as INCOMPLETE');

  Atomics.store(stopFlag, 0, 0);
  engine.searcher.stopFlag = null;
  const r3 = engine.search({ depth: 3 });
  ok(r3.completed && r3.depth === 3 && rootLegal.has(moveToUci(r3.move)), 'cleared flag restores a normal completed search');

  // Repeated start/stop pressure: stale helper generations must not leak into
  // the next main decision, and the shared table must stay usable.
  for (let i = 0; i < 12; i++) {
    const fen = fens[i % fens.length];
    engine.setFEN(fen);
    pool.start(fen, 5 + (i % 3) * 5, 6);
    if (i % 2 === 0) pool.stop();
    const legal = new Set(engine.pos.legalMoves().map(moveToUci));
    const r = engine.search({ depth: 3 });
    ok(legal.has(moveToUci(r.move)), `start/stop ${i}: legal move`);
    ok(Number.isFinite(r.score), `start/stop ${i}: finite score`);
    ok(r.completed && r.depth >= 1, `start/stop ${i}: completed depth`);
  }
  pool.stop();
  ok(pool.workers.length === 2 && pool.tt && pool.tt.buffers, 'shared pool still intact after adversarial cycles');

  // Failure isolation (ADR 0024): an uncaught helper error is recorded, and a
  // malformed message is swallowed inside the helper instead of killing main.
  const errorsBefore = pool.workerErrors.length;
  pool.workers[0].emit('error', new Error('injected helper failure'));
  ok(pool.workerErrors.length === errorsBefore + 1 &&
    /injected helper failure/.test(pool.workerErrors[pool.workerErrors.length - 1].message),
    'helper error event is recorded, not rethrown to main');
  pool.workers[0].postMessage({ id: 4242, fen: '', timeMs: 1, depth: 4 });
  await new Promise((resolve) => setTimeout(resolve, 50));
  ok(pool.workerErrors.length === errorsBefore + 1, 'malformed helper message is swallowed inside the helper');
  engine.setFEN(START);
  const rCrash = engine.search({ depth: 3 });
  ok(rootLegal.has(moveToUci(rCrash.move)) && Number.isFinite(rCrash.score),
    'main search remains legal and finite after helper failures');
} finally {
  pool.close();
}

ok(pool.workers.length === 0, 'pool.close terminates helper workers');
engine.setFEN(START);
const after = engine.search({ depth: 3 });
ok(after.completed && after.depth === 3 && new Set(Position.fromFEN(START).legalMoves().map(moveToUci)).has(moveToUci(after.move)),
  'engine remains usable after pool close');

console.log(`smp_race: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
console.log('SMP_RACE OK');
