/**
 * Targeted search/qsearch regressions (audit R-04/R-05).
 * Test-only; no engine behavior changes. No strength claim.
 */
import { Position, moveToUci } from '../src/engine/core.mjs';
import { Evaluation, DEFAULT_PARAMS } from '../src/engine/evaluate.mjs';
import { Searcher, TranspositionTable, MATE } from '../src/engine/search.mjs';

let fails = 0;
function check(name, cond, extra = '') {
  const ok = !!cond;
  if (!ok) fails++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`);
}

function cloneParams() {
  return JSON.parse(JSON.stringify(DEFAULT_PARAMS));
}

function mk(overrides = {}, paramPatch = null) {
  const params = cloneParams();
  if (paramPatch) paramPatch(params);
  const evaluator = new Evaluation(params, { mode: params.search.evalMode });
  const searcher = new Searcher(evaluator, params, { tt: new TranspositionTable(16) });
  Object.assign(searcher, overrides);
  return searcher;
}

// R-05: qsearch in check must not stand-pat; it must search evasions.
{
  // White king in check from rook; only legal evasions exist. Stand-pat would be illegal.
  const fen = '4r2k/8/8/8/8/8/4K3/4R3 w - - 0 1';
  const p = Position.fromFEN(fen);
  check('qsearch in-check fixture', p.inCheck(), fen);
  const s = mk();
  s.setLimits({ depth: 1, nodes: 10000 });
  const score = s.quiescence(p, -MATE, MATE, 0, 0);
  check('qsearch in check does not return static stand-pat mate-equivalent', Math.abs(score) < MATE - 100, `score=${score}`);
  const legal = p.legalMoves();
  check('qsearch in check has evasions', legal.length > 0, `legal=${legal.length}`);
}

// R-05: promotion capture in qsearch should be considered.
{
  // White can promote by capture; qsearch should see it.
  const fen = '3r4/4P3/8/8/8/8/8/4K2k w - - 0 1';
  const p = Position.fromFEN(fen);
  const s = mk();
  s.setLimits({ depth: 1, nodes: 20000 });
  const score = s.quiescence(p, -MATE, MATE, 0, 0);
  check('qsearch sees promotion capture', score >= 0, `score=${score}`);
}

// R-05: EP capture in qsearch should be considered.
{
  // EP capture available; material swing should be visible.
  const fen = '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1';
  const p = Position.fromFEN(fen);
  const s = mk();
  s.setLimits({ depth: 1, nodes: 20000 });
  const score = s.quiescence(p, -MATE, MATE, 0, 0);
  check('qsearch sees EP capture', score >= -50, `score=${score}`);
}

// R-04 note: an earlier audit draft flagged 5rk1/5ppp/8/8/8/8/8/R5K1 as "mate-in-2 missed";
// that was a test-case error (1.Ra8 is not check, 1...Rxa8). No engine issue confirmed from that case.

// R-04: futility should not hide short tactical mate (depth-limited, but mate exists).
{
  const fen = '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1';
  for (const [name, overrides] of [['default', {}], ['no-futility', { useFutility: false }]]) {
    const s = mk(overrides);
    const r = s.search(Position.fromFEN(fen), { depth: 3, nodes: 100000 });
    check(`futility regression mate (${name})`, r.completed && Math.abs(r.score) > MATE - 1000, `score=${r.score} move=${moveToUci(r.move)}`);
  }
}

// R-04: NMP should not be applied in pawn-only/zugzwang-prone endgames (guarded by existing logic).
{
  const fen = '8/8/8/8/8/8/4P3/4K2k w - - 0 1';
  const s = mk();
  let nullCalls = 0;
  const p = Position.fromFEN(fen);
  const orig = p.makeNullMove;
  p.makeNullMove = function() { nullCalls++; return orig.call(this); };
  try { s.search(p, { depth: 4, nodes: 100000 }); } finally { p.makeNullMove = orig; }
  check('NMP not used in pawn-only endgame', nullCalls === 0, `nullCalls=${nullCalls}`);
}

// R-05: stalemate at qsearch horizon should score 0, not static eval.
{
  const fen = '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1'; // black stalemated, no captures
  const p = Position.fromFEN(fen);
  check('stalemate fixture', !p.inCheck() && p.legalMoves().length === 0, fen);
  const s = mk();
  s.setLimits({ depth: 1, nodes: 10000 });
  const score = s.quiescence(p, -MATE, MATE, 0, 0);
  check('qsearch stalemate returns 0', score === 0, `score=${score}`);
}

// R-05: checkmated position in qsearch should return -MATE+ply.
{
  const mated = Position.fromFEN('R5k1/5ppp/8/8/8/8/8/6K1 b - - 0 1'); // Ra8#
  check('mated fixture in check', mated.inCheck(), 'mated fixture');
  check('mated fixture no legal moves', mated.legalMoves().length === 0, `legal=${mated.legalMoves().length}`);
  const s = mk();
  s.setLimits({ depth: 1, nodes: 10000 });
  const score = s.quiescence(mated, -MATE, MATE, 3, 0);
  check('qsearch mated returns -MATE+ply', score === -MATE + 3, `score=${score}`);
}

// R-05: quiet promotion should be considered by qsearch.
{
  const fen = '8/P7/8/8/8/8/7k/4K3 w - - 0 1';
  const p = Position.fromFEN(fen);
  const s = mk();
  s.setLimits({ depth: 1, nodes: 20000 });
  const score = s.quiescence(p, -MATE, MATE, 0, 0);
  check('qsearch sees quiet promotion', score > 500, `score=${score}`);
}

// R-05: in check, qsearch must search quiet evasions (not only captures).
{
  // King in check from rook on e8; quiet block Ke2-d2? Or interpose. Only quiet evasion is Kd2/Kf2/Kd1/Kf1? Let's craft carefully.
  // 4r3/8/8/8/8/8/4K3/4R2k w - - 0 1 - white in check? Re8 checks Ke2. Legal evasions: Kd1,Kf1,Kd2,Kf2,Kd3,Kf3 and Re1 blocks? Re1 captures? e1 rook can go to e8? capture! Also can interpose Re3? No, Re1 can capture e8 if on same file. Better use a position where capture is bad/unavailable and quiet evasion exists.
  const fen = '4r3/8/8/8/8/8/4K3/7k w - - 0 1'; // Ke2 in check from Re8, no white pieces to capture/block except king moves
  const p = Position.fromFEN(fen);
  check('quiet-evasion fixture in check', p.inCheck(), fen);
  const legal = p.legalMoves().map(moveToUci);
  check('quiet-evasion fixture has legal moves', legal.length > 0, `legal=${legal}`);
  const s = mk();
  s.setLimits({ depth: 1, nodes: 20000 });
  const score = s.quiescence(p, -MATE, MATE, 0, 0);
  check('qsearch in check handles quiet evasions', Math.abs(score) < MATE - 100, `score=${score}`);
}

// R-04: search should always return a legal move when one exists.
{
  const cases = [
    'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
    '4r3/8/8/8/8/8/4K3/7k w - - 0 1',
    '8/P7/8/8/8/8/7k/4K3 w - - 0 1',
  ];
  for (const fen of cases) {
    const p = Position.fromFEN(fen);
    const legal = new Set(p.legalMoves().map(moveToUci));
    const s = mk();
    const r = s.search(Position.fromFEN(fen), { depth: 3, nodes: 50000 });
    const mv = moveToUci(r.move);
    check(`search returns legal move: ${fen.slice(0, 20)}`, legal.has(mv), `mv=${mv}`);
  }
}

// ADR 0020: threefold repetition is claimable, not automatic terminal. Search must not treat as terminal 0.
{
  const p = Position.fromFEN('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
  const uciSeq = ['g1f3','g8f6','f3g1','f6g8','g1f3','g8f6','f3g1','f6g8']; // 2 full cycles -> 3rd occurrence
  for (const uci of uciSeq) {
    p.pushRep();
    const m = p.legalMoves().find(x => moveToUci(x) === uci);
    if (!m) throw new Error(`bad setup move ${uci}`);
    p.makeMove(m);
  }
  check('threefold fixture rep>=3', p.repetitionCount() >= 3, `rep=${p.repetitionCount()}`);
  check('threefold fixture rep<5', p.repetitionCount() < 5, `rep=${p.repetitionCount()}`);
  const st = p.status();
  check('threefold fixture not auto-draw', !st, `status=${st ? st.reason : 'playable'}`);
  const s = mk();
  const r = s.search(p, { depth: 3, nodes: 50000 });
  const mv = moveToUci(r.move);
  const legal = new Set(p.legalMoves().map(moveToUci));
  check('threefold claimable: search returns legal move', legal.has(mv), `mv=${mv}`);
  check('threefold claimable: search not terminal draw reason', r.reason !== 'fivefold repetition' && r.reason !== 'seventy-five-move rule' && r.reason !== 'insufficient material', `reason=${r.reason}`);
}

// R-04: LMR on/off should both find obvious mate; result must be legal.
{
  const fen = '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1';
  for (const [name, overrides] of [['default', {}], ['no-lmr', { useLMR: false }]]) {
    const s = mk(overrides);
    const r = s.search(Position.fromFEN(fen), { depth: 4, nodes: 100000 });
    check(`LMR regression mate (${name})`, r.completed && Math.abs(r.score) > MATE - 1000, `score=${r.score} move=${moveToUci(r.move)}`);
  }
}

// R-04: PV first move is legal and matches best move; full PV is replayable.
{
  const fens = [
    'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
    'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10',
  ];
  for (const fen of fens) {
    const root = Position.fromFEN(fen);
    const legal = new Set(root.legalMoves().map(moveToUci));
    const s = mk();
    const r = s.search(Position.fromFEN(fen), { depth: 4, nodes: 100000 });
    const best = moveToUci(r.move);
    check(`PV best move legal: ${fen.slice(0,18)}`, legal.has(best), `mv=${best}`);
    if (r.pv && r.pv.length) {
      const pv0 = typeof r.pv[0] === 'number' ? moveToUci(r.pv[0]) : String(r.pv[0]);
      check(`PV[0] matches best: ${fen.slice(0,18)}`, pv0 === best, `pv0=${pv0} best=${best}`);
      const p = Position.fromFEN(fen);
      let okPv = true;
      for (let i = 0; i < r.pv.length; i++) {
        const mv = r.pv[i];
        const uci = typeof mv === 'number' ? moveToUci(mv) : String(mv);
        const legalSet = new Set(p.legalMoves().map(moveToUci));
        if (!legalSet.has(uci)) { okPv = false; check(`PV replay legal: ${fen.slice(0,18)}`, false, `i=${i} uci=${uci}`); break; }
        p.pushRep();
        p.makeMove(mv);
      }
      if (okPv) check(`PV replay legal: ${fen.slice(0,18)}`, true, `len=${r.pv.length}`);
    } else {
      check(`PV[0] matches best: ${fen.slice(0,18)}`, false, 'empty pv');
    }
  }
}

// R-04: TT/PV interaction - warm TT search must keep PV/best legal and replayable.
{
  const fen = 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1';
  const s = mk();
  let prevBest = null;
  for (let i = 0; i < 2; i++) {
    const p = Position.fromFEN(fen);
    const legal = new Set(p.legalMoves().map(moveToUci));
    const r = s.search(Position.fromFEN(fen), { depth: 4, nodes: 100000 });
    const best = moveToUci(r.move);
    check(`TT warm best legal iter${i}`, legal.has(best), `mv=${best}`);
    if (prevBest !== null) check(`TT warm best stable iter${i}`, best === prevBest, `prev=${prevBest} cur=${best}`);
    prevBest = best;
    const q = Position.fromFEN(fen);
    let okPv = true;
    for (let j = 0; j < (r.pv || []).length; j++) {
      const mv = r.pv[j];
      const uci = typeof mv === 'number' ? moveToUci(mv) : String(mv);
      const lset = new Set(q.legalMoves().map(moveToUci));
      if (!lset.has(uci)) { okPv = false; check(`TT warm PV replay iter${i}`, false, `j=${j} uci=${uci}`); break; }
      q.pushRep();
      q.makeMove(mv);
    }
    if (okPv) check(`TT warm PV replay iter${i}`, true, `len=${(r.pv||[]).length}`);
  }
}

// R-04/ADR 0022: search bumps TT generation; stale TT hint must not make PV illegal.
{
  const fen = 'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10';
  const s = mk();
  const r1 = s.search(Position.fromFEN(fen), { depth: 4, nodes: 80000 });
  const g1 = s.tt.generation;
  const r2 = s.search(Position.fromFEN(fen), { depth: 4, nodes: 80000 });
  const g2 = s.tt.generation;
  check('TT generation bumps on search', g2 > g1, `g1=${g1} g2=${g2}`);
  for (const [name, r] of [['r1', r1], ['r2', r2]]) {
    const p = Position.fromFEN(fen);
    const legal = new Set(p.legalMoves().map(moveToUci));
    check(`TT gen ${name} best legal`, legal.has(moveToUci(r.move)), `mv=${moveToUci(r.move)}`);
  }
}

// R-04/R-05: LMR/futility must not prune tactical exceptions (captures/promotions/checks/recaptures).
{
  // Quiet checking mate must survive LMR and futility.
  const mateFen = '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1';
  for (const [name, overrides, patch] of [
    ['lmr-on', {}, null],
    ['lmr-off', { useLMR: false }, null],
    ['futility-on', {}, null],
    ['futility-off', { useFutility: false }, null],
  ]) {
    const s = mk(overrides, patch);
    const r = s.search(Position.fromFEN(mateFen), { depth: 4, nodes: 100000 });
    check(`tactical exception mate ${name}`, r.completed && Math.abs(r.score) > MATE - 1000, `score=${r.score} mv=${moveToUci(r.move)}`);
  }

  // Promotion capture is tactical; LMR/futility must not hide it.
  const promoCap = '3r4/4P3/8/8/8/8/8/4K2k w - - 0 1';
  for (const [name, overrides] of [['default', {}], ['no-lmr', { useLMR: false }], ['no-futility', { useFutility: false }]]) {
    const s = mk(overrides);
    const r = s.search(Position.fromFEN(promoCap), { depth: 3, nodes: 50000 });
    const legal = new Set(Position.fromFEN(promoCap).legalMoves().map(moveToUci));
    check(`promotion capture legal ${name}`, legal.has(moveToUci(r.move)), `mv=${moveToUci(r.move)}`);
    check(`promotion capture good ${name}`, r.score >= 0, `score=${r.score}`);
  }

  // Recapture: winning recapture should remain visible with LMR/futility enabled.
  const recap = '4k3/8/8/3p4/4Q3/8/8/4K3 b - - 0 1'; // ...dxe4 recapture wins queen? black plays dxe4
  {
    const p = Position.fromFEN(recap);
    const legal = new Set(p.legalMoves().map(moveToUci));
    for (const [name, overrides] of [['default', {}], ['no-lmr', { useLMR: false }], ['no-futility', { useFutility: false }]]) {
      const s = mk(overrides);
      const r = s.search(Position.fromFEN(recap), { depth: 3, nodes: 50000 });
      const mv = moveToUci(r.move);
      check(`recapture legal ${name}`, legal.has(mv), `mv=${mv}`);
      check(`recapture finds d5e4 ${name}`, mv === 'd5e4', `mv=${mv} score=${r.score}`);
    }
  }
}

// R-04/R-05: LMP enabled must not prune checks/captures/promotions.
{
  const mateFen = '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1';
  const s = mk({}, p => { p.search.lmp = { enabled: true, maxDepth: 4, base: 1 }; });
  const r = s.search(Position.fromFEN(mateFen), { depth: 4, nodes: 100000 });
  check('LMP enabled keeps mate', r.completed && Math.abs(r.score) > MATE - 1000, `score=${r.score} mv=${moveToUci(r.move)}`);

  const promoCap = '3r4/4P3/8/8/8/8/8/4K2k w - - 0 1';
  const s2 = mk({}, p => { p.search.lmp = { enabled: true, maxDepth: 4, base: 1 }; });
  const r2 = s2.search(Position.fromFEN(promoCap), { depth: 3, nodes: 50000 });
  check('LMP enabled keeps promotion capture legal', new Set(Position.fromFEN(promoCap).legalMoves().map(moveToUci)).has(moveToUci(r2.move)), `mv=${moveToUci(r2.move)}`);
}

// R-04: TT/PV/repetition-history interaction. Same board can have different repetition history;
// TT key is hash/halfmove-bucket based, so search must remain legal and not treat claimable 3-fold as terminal.
{
  const baseFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const makeThreefold = () => {
    const p = Position.fromFEN(baseFen);
    const seq = ['g1f3','g8f6','f3g1','f6g8','g1f3','g8f6','f3g1','f6g8'];
    for (const uci of seq) { p.pushRep(); const m = p.legalMoves().find(x => moveToUci(x) === uci); p.makeMove(m); }
    return p;
  };
  const s = mk();
  // Warm TT on clean-history position.
  const clean = Position.fromFEN(baseFen);
  const rClean = s.search(clean, { depth: 3, nodes: 50000 });
  const cleanLegal = new Set(Position.fromFEN(baseFen).legalMoves().map(moveToUci));
  check('TT rep-history: clean best legal', cleanLegal.has(moveToUci(rClean.move)), `mv=${moveToUci(rClean.move)}`);

  // Same board by FEN but threefold-claimable history; TT warm from clean search.
  const rep = makeThreefold();
  const repLegal = new Set(rep.legalMoves().map(moveToUci));
  const rRep = s.search(rep, { depth: 3, nodes: 50000 });
  check('TT rep-history: threefold best legal', repLegal.has(moveToUci(rRep.move)), `mv=${moveToUci(rRep.move)}`);
  check('TT rep-history: threefold not terminal draw', rRep.reason !== 'fivefold repetition' && rRep.reason !== 'seventy-five-move rule' && rRep.reason !== 'insufficient material', `reason=${rRep.reason}`);
  // PV replayable on the actual repetition-history position.
  const pvPos = makeThreefold();
  let okPv = true;
  for (let i = 0; i < (rRep.pv || []).length; i++) {
    const mv = rRep.pv[i];
    const uci = typeof mv === 'number' ? moveToUci(mv) : String(mv);
    const lset = new Set(pvPos.legalMoves().map(moveToUci));
    if (!lset.has(uci)) { okPv = false; check('TT rep-history: threefold PV replay', false, `i=${i} uci=${uci}`); break; }
    pvPos.pushRep();
    pvPos.makeMove(mv);
  }
  if (okPv) check('TT rep-history: threefold PV replay', true, `len=${(rRep.pv||[]).length}`);
}

// R-04/R-05: history malus enabled should not break legality or obvious tactical result.
{
  const mateFen = '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1';
  const s = mk({}, p => { p.search.historyMalus = { enabled: true }; });
  const r = s.search(Position.fromFEN(mateFen), { depth: 4, nodes: 100000 });
  check('historyMalus enabled keeps mate', r.completed && Math.abs(r.score) > MATE - 1000, `score=${r.score} mv=${moveToUci(r.move)}`);
  const legal = new Set(Position.fromFEN(mateFen).legalMoves().map(moveToUci));
  check('historyMalus enabled move legal', legal.has(moveToUci(r.move)), `mv=${moveToUci(r.move)}`);
}

// Audit v3.0.19: conservative TT-move pseudo-legality guard (no false negatives on legal moves).
{
  const fens = [
    'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
    '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1',
    'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8',
    'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1'
  ];
  let total = 0, bad = 0;
  for (const fen of fens) {
    const p = Position.fromFEN(fen);
    for (const m of p.legalMoves()) {
      total++;
      if (!p.isPseudoLegalTTMove(m)) bad++;
    }
  }
  check('TT pseudo-legal accepts all legal moves (sample)', bad === 0, `bad=${bad}/${total}`);
  const p = Position.fromFEN('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
  check('TT pseudo-legal rejects zero', p.isPseudoLegalTTMove(0) === false);
  check('TT pseudo-legal rejects junk', p.isPseudoLegalTTMove(0xFFFFFF) === false);
}

// Audit v3.0.19: new behavior-changing knobs are default-off and do not alter fixed-depth result.
{
  const p = cloneParams(DEFAULT_PARAMS);
  check('improving default off', p.search.improving?.enabled === false, JSON.stringify(p.search.improving));
  check('contHist default off', p.search.contHist?.enabled === false, JSON.stringify(p.search.contHist));
  check('cont2Hist default off', p.search.cont2Hist?.enabled === false, JSON.stringify(p.search.cont2Hist));
  check('corrHist default off', p.search.corrHist?.enabled === false, JSON.stringify(p.search.corrHist));
  check('probCut default off', p.search.probCut?.enabled === false, JSON.stringify(p.search.probCut));
  check('singular default off', p.search.singular?.enabled === false, JSON.stringify(p.search.singular));
  check('historyGravity default off', p.search.historyGravity?.enabled === false, JSON.stringify(p.search.historyGravity));
  check('captureHist default off', p.search.captureHist?.enabled === false, JSON.stringify(p.search.captureHist));
  check('hanging default off', (p.eval.hanging || 0) === 0, `hanging=${p.eval.hanging}`);
  check('pawnThreat default off', (p.eval.pawnThreat || 0) === 0, `pawnThreat=${p.eval.pawnThreat}`);
  check('kingDanger default off', p.eval.kingDanger?.enabled === false, JSON.stringify(p.eval.kingDanger));

  const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 2 3';
  const base = mk({});
  const r1 = base.search(Position.fromFEN(fen), { depth: 4, nodes: 50000 });
  const tuned = mk({}, q => {
    q.search.improving = { enabled: false };
    q.search.contHist = { enabled: false, scale: 1 };
    q.search.cont2Hist = { enabled: false, scale: 1 };
    q.search.corrHist = { enabled: false, max: 256, weight: 1 };
    q.search.probCut = { enabled: false, depth: 5, margin: 100, seeMargin: 0 };
    q.search.singular = { enabled: false, minDepth: 6, margin: 2, ext: 1, doubleMargin: 16, maxDepth: 32 };
    q.search.historyGravity = { enabled: false, max: 16384 };
    q.search.captureHist = { enabled: false, scale: 1 };
    q.eval.hanging = 0;
    q.eval.pawnThreat = 0;
    q.eval.kingDanger = { enabled: false, scale: 0 };
  });
  const r2 = tuned.search(Position.fromFEN(fen), { depth: 4, nodes: 50000 });
  check('default-off audit knobs preserve move', moveToUci(r1.move) === moveToUci(r2.move), `${moveToUci(r1.move)} vs ${moveToUci(r2.move)}`);
  check('default-off audit knobs preserve score', r1.score === r2.score, `${r1.score} vs ${r2.score}`);
}

console.log(`\nSEARCH_REGRESSIONS: ${fails === 0 ? 'ALL CHECKS PASSED' : fails + ' CHECK(S) FAILED'}`);
process.exit(fails === 0 ? 0 : 1);
