import { Position, moveToUci, MOVE_FLAGS, FLAG_CAPTURE, FLAG_PROMO, FLAG_EP } from '../src/engine/core.mjs';
import { Evaluation, DEFAULT_PARAMS } from '../src/engine/evaluate.mjs';
import { Searcher, TranspositionTable } from '../src/engine/search.mjs';
import { Percept } from '../src/engine/percept.mjs';

const fens = [
  ['start', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'],
  ['tactical', 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4'],
  ['middlegame', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1'],
  ['endgame', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1'],
  ['tension', 'r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2PP1N2/PP3PPP/RNBQR1K1 w - - 0 7'],
];

const ev = new Evaluation(DEFAULT_PARAMS, { mode: DEFAULT_PARAMS.search.evalMode });
for (const [name, fen] of fens) {
  const pos = Position.fromFEN(fen);
  const legal = pos.legalMoves();
  const scored = [];
  for (const m of legal) {
    const flags = MOVE_FLAGS(m);
    const isCap = !!(flags & (FLAG_CAPTURE|FLAG_PROMO|FLAG_EP));
    pos.pushRep();
    const undo = pos.makeMove(m);
    let score = null, mate = false, draw = false;
    if (pos.legalMoves().length === 0) {
      if (pos.inCheck()) { score = 100000; mate = true; }
      else { score = 0; draw = true; }
    } else {
      score = -ev.fast(pos);
    }
    pos.unmakeMove(undo);
    pos.popRep();
    scored.push({ uci: moveToUci(m), score, isCap, mate, draw });
  }
  scored.sort((a,b)=>b.score-a.score);
  const top = scored[0];
  const top5 = scored.slice(0,5).map(x=>`${x.uci}:${x.score.toFixed(0)}${x.isCap?'c':''}`).join(' ');
  const spread = (scored[0].score - scored[scored.length-1].score).toFixed(0);
  const caps = scored.filter(x=>x.isCap).length;
  // shallow search
  const s = new Searcher(new Evaluation(DEFAULT_PARAMS,{mode:DEFAULT_PARAMS.search.evalMode}), DEFAULT_PARAMS, { tt: new TranspositionTable(16) });
  const r = s.search(Position.fromFEN(fen), { depth: 4, nodes: 200000 });
  const best = moveToUci(r.move);
  const bestRank = scored.findIndex(x=>x.uci===best)+1;
  console.log(JSON.stringify({name, legal: legal.length, caps, spread, top: top.uci, topScore: top.score.toFixed(0), bestD4: best, bestD4Score: r.score, bestRankByStatic: bestRank, top5}));
}
