// Independent move-generation completeness oracle (audit R-02/R-15).
// Generates pseudo-legal moves from scratch (8x8 coordinates, no Position.generateMoves),
// filters by independent king-safety check, and compares legal move sets to the engine.
// This is a test oracle, not production code.
import { Engine } from '../src/engine/index.mjs';
import { moveToUci, MOVE_FROM, MOVE_TO, MOVE_PROMO, MOVE_FLAGS, FLAG_CAPTURE, FLAG_EP, FLAG_CASTLE, FLAG_DOUBLE, FLAG_PROMO,
  PAWN, KNIGHT, BISHOP, ROOK, QUEEN, KING, WHITE, BLACK,
  CASTLE_WK, CASTLE_WQ, CASTLE_BK, CASTLE_BQ } from '../src/engine/core.mjs';

// Opt-in deeper fuzz/perft controls (default = current bounded behavior).
// Examples:
//   MOVEGEN_ORACLE_SEEDS=10 MOVEGEN_ORACLE_GAMES=120 MOVEGEN_ORACLE_PLIES=200 node tests/engine.movegen_oracle.mjs
//   MOVEGEN_ORACLE_EXTRA_PERFT=1 node tests/engine.movegen_oracle.mjs
//   MOVEGEN_ORACLE_MAX_MS=120000 MOVEGEN_ORACLE_SEEDS=20 ... (explicit runtime budget)
const envInt = (name, def, min, max) => {
  const v = process.env[name];
  if (v == null || v === '') return def;
  const n = Number(v);
  if (!Number.isFinite(n)) return def;
  return Math.max(min, Math.min(max, Math.floor(n)));
};
const ORACLE_SEEDS = envInt('MOVEGEN_ORACLE_SEEDS', 5, 1, 200);
const ORACLE_GAMES = envInt('MOVEGEN_ORACLE_GAMES', 60, 1, 500);
const ORACLE_PLIES = envInt('MOVEGEN_ORACLE_PLIES', 120, 1, 500);
const ORACLE_EXTRA_PERFT = envInt('MOVEGEN_ORACLE_EXTRA_PERFT', 0, 0, 1);
const ORACLE_MAX_MS = envInt('MOVEGEN_ORACLE_MAX_MS', 0, 0, 3600000); // 0 = no explicit limit
const oracleStart = Date.now();
const oracleBudgetExceeded = () => ORACLE_MAX_MS > 0 && (Date.now() - oracleStart) > ORACLE_MAX_MS;

let failures = 0;
const check = (cond, msg) => { if (!cond) { failures++; if (failures <= 20) console.error('FAIL', msg); } };

const inb = (r, f) => r >= 0 && r < 8 && f >= 0 && f < 8;
const idx = (r, f) => r * 16 + f; // 0x88
const R = sq => sq >> 4;
const F = sq => sq & 7;
const pieceAt = (board, r, f) => board[idx(r, f)];
const typeOf = p => p & 7;
const colorOf = p => p >> 3;
const isEmpty = p => !p;

const KN = [[1,2],[2,1],[-1,2],[-2,1],[1,-2],[2,-1],[-1,-2],[-2,-1]];
const DIAG = [[1,1],[1,-1],[-1,1],[-1,-1]];
const ORTH = [[1,0],[-1,0],[0,1],[0,-1]];

function attacksSquare(board, r, f, byColor) {
  // pawn attacks
  const dir = byColor === WHITE ? -1 : 1; // white pawns attack toward lower row indices (rank increases)
  for (const df of [-1,1]) {
    const rr = r - dir, ff = f + df;
    if (!inb(rr,ff)) continue;
    const p = pieceAt(board, rr, ff);
    if (p && colorOf(p) === byColor && typeOf(p) === PAWN) return true;
  }
  for (const [dr,df] of KN) {
    const rr=r+dr, ff=f+df; if(!inb(rr,ff)) continue;
    const p=pieceAt(board,rr,ff); if(p && colorOf(p)===byColor && typeOf(p)===KNIGHT) return true;
  }
  for (const [dr,df] of DIAG) {
    for (let k=1;k<8;k++) {
      const rr=r+dr*k, ff=f+df*k; if(!inb(rr,ff)) break;
      const p=pieceAt(board,rr,ff); if(!p) continue;
      if (colorOf(p)===byColor && (typeOf(p)===BISHOP||typeOf(p)===QUEEN)) return true;
      break;
    }
  }
  for (const [dr,df] of ORTH) {
    for (let k=1;k<8;k++) {
      const rr=r+dr*k, ff=f+df*k; if(!inb(rr,ff)) break;
      const p=pieceAt(board,rr,ff); if(!p) continue;
      if (colorOf(p)===byColor && (typeOf(p)===ROOK||typeOf(p)===QUEEN)) return true;
      break;
    }
  }
  for (let dr=-1;dr<=1;dr++) for (let df=-1;df<=1;df++) {
    if (dr===0 && df===0) continue;
    const rr=r+dr, ff=f+df; if(!inb(rr,ff)) continue;
    const p=pieceAt(board,rr,ff); if(p && colorOf(p)===byColor && typeOf(p)===KING) return true;
  }
  return false;
}

function findKing(board, color) {
  for (let r=0;r<8;r++) for (let f=0;f<8;f++) {
    const p=pieceAt(board,r,f);
    if (p && colorOf(p)===color && typeOf(p)===KING) return idx(r,f);
  }
  return -1;
}

function makeBoard(pos) {
  const b = new Array(128).fill(0);
  for (let i=0;i<128;i++) { if (i&0x88) continue; b[i]=pos.board[i]||0; }
  return b;
}

function applyPseudo(board, m, pos) {
  // returns undo info; applies move on plain board array for king-safety check
  const from=MOVE_FROM(m), to=MOVE_TO(m), promo=MOVE_PROMO(m), flags=MOVE_FLAGS(m);
  const u = { from,to,flags,promo, moved:board[from], captured:board[to], epCap:-1, epCapPiece:0, rookFrom:-1, rookTo:-1, rookPiece:0 };
  board[to] = board[from];
  board[from] = 0;
  if (flags & FLAG_EP) {
    const capSq = to + ((colorOf(u.moved)===WHITE) ? 16 : -16);
    u.epCap = capSq; u.epCapPiece = board[capSq]; board[capSq] = 0;
  }
  if (flags & FLAG_PROMO) {
    board[to] = (promo) | (colorOf(u.moved) << 3);
  }
  if (flags & FLAG_CASTLE) {
    if (to === idx(7,6)) { u.rookFrom=idx(7,7); u.rookTo=idx(7,5); }
    else if (to === idx(7,2)) { u.rookFrom=idx(7,0); u.rookTo=idx(7,3); }
    else if (to === idx(0,6)) { u.rookFrom=idx(0,7); u.rookTo=idx(0,5); }
    else if (to === idx(0,2)) { u.rookFrom=idx(0,0); u.rookTo=idx(0,3); }
    if (u.rookFrom !== -1) { u.rookPiece=board[u.rookFrom]; board[u.rookTo]=u.rookPiece; board[u.rookFrom]=0; }
  }
  return u;
}
function undoPseudo(board, u) {
  board[u.from] = u.moved;
  board[u.to] = u.captured;
  if (u.epCap !== -1) board[u.epCap] = u.epCapPiece;
  if (u.rookFrom !== -1) { board[u.rookFrom]=u.rookPiece; board[u.rookTo]=0; }
}

function genPseudo(board, pos) {
  const us = pos.turn;
  const them = us ^ 1;
  const out = [];
  const push = (from,to,promo,flags) => out.push({from,to,promo,flags});
  for (let r=0;r<8;r++) for (let f=0;f<8;f++) {
    const p = pieceAt(board,r,f);
    if (!p || colorOf(p)!==us) continue;
    const t = typeOf(p);
    const from = idx(r,f);
    if (t===PAWN) {
      const dir = us===WHITE ? -1 : 1;
      const startRank = us===WHITE ? 6 : 1;
      const promoRank = us===WHITE ? 0 : 7;
      const oneR = r+dir;
      if (inb(oneR,f) && isEmpty(pieceAt(board,oneR,f))) {
        if (oneR===promoRank) for (const pr of [QUEEN,ROOK,BISHOP,KNIGHT]) push(from,idx(oneR,f),pr,FLAG_PROMO);
        else {
          push(from,idx(oneR,f),0,0);
          const twoR=r+dir*2;
          if (r===startRank && isEmpty(pieceAt(board,twoR,f))) push(from,idx(twoR,f),0,FLAG_DOUBLE);
        }
      }
      for (const df of [-1,1]) {
        const rr=r+dir, ff=f+df;
        if (!inb(rr,ff)) continue;
        const target = pieceAt(board,rr,ff);
        const to = idx(rr,ff);
        if (target && colorOf(target)===them) {
          if (rr===promoRank) for (const pr of [QUEEN,ROOK,BISHOP,KNIGHT]) push(from,to,pr,FLAG_PROMO|FLAG_CAPTURE);
          else push(from,to,0,FLAG_CAPTURE);
        } else if (pos.ep !== -1 && to === pos.ep) {
          push(from,to,0,FLAG_CAPTURE|FLAG_EP);
        }
      }
    } else if (t===KNIGHT) {
      for (const [dr,df] of KN) { const rr=r+dr,ff=f+df; if(!inb(rr,ff)) continue; const target=pieceAt(board,rr,ff); if(target && colorOf(target)===us) continue; push(from,idx(rr,ff),0,target?FLAG_CAPTURE:0); }
    } else if (t===KING) {
      for (let dr=-1;dr<=1;dr++) for (let df=-1;df<=1;df++) {
        if (dr===0&&df===0) continue; const rr=r+dr,ff=f+df; if(!inb(rr,ff)) continue; const target=pieceAt(board,rr,ff); if(target && colorOf(target)===us) continue; push(from,idx(rr,ff),0,target?FLAG_CAPTURE:0);
      }
      // castling
      const homeR = us===WHITE?7:0;
      if (r===homeR && f===4 && !attacksSquare(board,r,f,them)) {
        const canK = us===WHITE ? (pos.castling&1) : (pos.castling&4);
        const canQ = us===WHITE ? (pos.castling&2) : (pos.castling&8);
        if (canK && isEmpty(pieceAt(board,homeR,5)) && isEmpty(pieceAt(board,homeR,6)) && !attacksSquare(board,homeR,5,them) && !attacksSquare(board,homeR,6,them)) {
          const rook=pieceAt(board,homeR,7); if (rook && colorOf(rook)===us && typeOf(rook)===ROOK) push(from,idx(homeR,6),0,FLAG_CASTLE);
        }
        if (canQ && isEmpty(pieceAt(board,homeR,1)) && isEmpty(pieceAt(board,homeR,2)) && isEmpty(pieceAt(board,homeR,3)) && !attacksSquare(board,homeR,3,them) && !attacksSquare(board,homeR,2,them)) {
          const rook=pieceAt(board,homeR,0); if (rook && colorOf(rook)===us && typeOf(rook)===ROOK) push(from,idx(homeR,2),0,FLAG_CASTLE);
        }
      }
    } else {
      const dirs = (t===BISHOP)?DIAG:(t===ROOK)?ORTH:[...DIAG,...ORTH];
      for (const [dr,df] of dirs) for (let k=1;k<8;k++) {
        const rr=r+dr*k, ff=f+df*k; if(!inb(rr,ff)) break;
        const target=pieceAt(board,rr,ff);
        if (target && colorOf(target)===us) break;
        push(from,idx(rr,ff),0,target?FLAG_CAPTURE:0);
        if (target) break;
      }
    }
  }
  return out;
}

function legalByOracle(pos) {
  const board = makeBoard(pos);
  const pseudo = genPseudo(board, pos);
  const us = pos.turn;
  const them = us ^ 1;
  const legal = [];
  for (const m of pseudo) {
    // encode to engine move for apply/uci comparison
    const enc = (m.from & 127) | ((m.to & 127) << 7) | ((m.promo & 7) << 14) | ((m.flags & 31) << 17);
    const u = applyPseudo(board, enc, pos);
    const ksq = findKing(board, us);
    const kr = R(ksq), kf = F(ksq);
    if (ksq !== -1 && !attacksSquare(board, kr, kf, them)) legal.push(enc);
    undoPseudo(board, u);
  }
  return legal;
}

function keySet(moves) { return new Set(moves.map(m => moveToUci(m))); }

function expectedAfter(pos, m) {
  const from = MOVE_FROM(m), to = MOVE_TO(m), flags = MOVE_FLAGS(m), promo = MOVE_PROMO(m);
  const us = pos.turn, them = us ^ 1;
  const board = makeBoard(pos);
  const piece = board[from];
  const type = typeOf(piece);
  // capture
  let capSq = -1;
  if (flags & FLAG_EP) capSq = us === WHITE ? to + 16 : to - 16;
  else if (board[to]) capSq = to;
  if (capSq >= 0) board[capSq] = 0;
  // move
  board[from] = 0;
  board[to] = (flags & FLAG_PROMO) ? (promo | (us << 3)) : piece;
  // castling rook
  if (flags & FLAG_CASTLE) {
    const homeR = us === WHITE ? 7 : 0;
    if (F(to) === 6) { board[idx(homeR,5)] = board[idx(homeR,7)]; board[idx(homeR,7)] = 0; }
    else { board[idx(homeR,3)] = board[idx(homeR,0)]; board[idx(homeR,0)] = 0; }
  }
  // castling rights
  let castling = pos.castling;
  if (type === KING) castling &= us === WHITE ? ~(CASTLE_WK | CASTLE_WQ) : ~(CASTLE_BK | CASTLE_BQ);
  if (from === idx(7,7) || to === idx(7,7)) castling &= ~CASTLE_WK;
  if (from === idx(7,0) || to === idx(7,0)) castling &= ~CASTLE_WQ;
  if (from === idx(0,7) || to === idx(0,7)) castling &= ~CASTLE_BK;
  if (from === idx(0,0) || to === idx(0,0)) castling &= ~CASTLE_BQ;
  // ep
  const ep = (flags & FLAG_DOUBLE) ? (from + to) / 2 : -1;
  // clocks
  const isCapture = !!(flags & (FLAG_CAPTURE | FLAG_EP));
  const halfmove = (type === PAWN || isCapture) ? 0 : pos.halfmove + 1;
  const fullmove = pos.fullmove + (us === BLACK ? 1 : 0);
  // kings
  let kingW = -1, kingB = -1;
  for (let r=0;r<8;r++) for (let f=0;f<8;f++) {
    const p = board[idx(r,f)];
    if (p && typeOf(p)===KING) { if (colorOf(p)===WHITE) kingW=idx(r,f); else kingB=idx(r,f); }
  }
  return { board, turn: them, castling, ep, halfmove, fullmove, kingW, kingB };
}

function checkStateAfterMove(pos, m, ctx) {
  const exp = expectedAfter(pos, m);
  const undo = pos.makeMove(m);
  try {
    check(pos.turn === exp.turn, `turn ${ctx}`);
    check(pos.castling === exp.castling, `castling ${ctx} got=${pos.castling} exp=${exp.castling}`);
    check(pos.ep === exp.ep, `ep ${ctx} got=${pos.ep} exp=${exp.ep}`);
    check(pos.halfmove === exp.halfmove, `halfmove ${ctx} got=${pos.halfmove} exp=${exp.halfmove}`);
    check(pos.fullmove === exp.fullmove, `fullmove ${ctx} got=${pos.fullmove} exp=${exp.fullmove}`);
    check(pos.kingSq[WHITE] === exp.kingW, `kingW ${ctx}`);
    check(pos.kingSq[BLACK] === exp.kingB, `kingB ${ctx}`);
    for (let r=0;r<8;r++) for (let f=0;f<8;f++) {
      const sq = idx(r,f);
      check((pos.board[sq]||0) === (exp.board[sq]||0), `board ${sq} ${ctx}`);
      if (failures > 20) return;
    }
  } finally {
    pos.unmakeMove(undo);
  }
}

const e = new Engine();

const positions = [
  'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
  '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1',
  'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1',
  'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8',
  'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10',
  // EP pin / legality edge cases
  '8/8/8/2k5/3Pp3/8/8/4K3 b - d3 0 1',
  '8/8/3p4/1Pp4r/1K5k/8/4P1P1/8 w - c6 0 2',
  '4k3/8/8/8/5pP1/8/8/4K3 b - g3 0 1',
  // castling/check-through cases
  'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1',
  'r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1',
  'r3k2r/8/8/8/8/8/4r3/R3K2R w KQkq - 0 1',
  'r3k2r/8/8/8/8/8/5r2/R3K2R w KQkq - 0 1',
  // promotions/check evasions
  '8/P7/8/8/8/8/k6p/7K w - - 0 1',
  'n1n5/PPPk4/8/8/8/8/4Kppp/5N1N b - - 0 1',
  'rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3',
  // extra edge cases: EP horizontal pin, castling rights by rook capture, promotions, pins
  '8/2p5/3p4/KP5r/1R2Pp1k/8/6P1/8 b - e3 0 1',
  'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/1R2K2R b Kkq - 1 1',
  'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K1R1 b Qkq - 1 1',
  '2kr3r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w - - 0 1',
  'rnbqkb1r/pp1p1ppp/2p5/4P3/2B5/8/PPP1NnPP/RNBQK2R w KQkq - 0 6',
  '8/8/1k6/2b5/2pP4/8/5K2/8 b - d3 0 1',
  '3k4/3p4/8/K1P4r/8/8/8/8 b - - 0 1',
  'k7/8/8/8/8/8/7p/K6R b - - 0 1',
  'k7/8/8/8/8/8/7p/K6R w - - 0 1',
  '4k3/4p3/8/3P4/8/8/8/4K3 b - - 0 1',
];

let total = 0;
let perftNodes = 0;
for (const fen of positions) {
  e.setFEN(fen);
  const pos = e.pos;
  const engMoves = pos.legalMoves();
  const eng = keySet(engMoves);
  const ref = keySet(legalByOracle(pos));
  for (const m of ref) check(eng.has(m), `missing in engine: ${m} fen=${fen}`);
  for (const m of eng) check(ref.has(m), `extra in engine: ${m} fen=${fen}`);
  check(eng.size===ref.size, `size mismatch ${eng.size} vs ${ref.size} fen=${fen}`);
  for (const m of engMoves) checkStateAfterMove(pos, m, `fixed fen=${fen} mv=${moveToUci(m)}`);
  total++;
}

for (let si = 0; si < ORACLE_SEEDS; si++) {
  const seed0 = 20261127 + si;
  let seed = seed0;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  for (let g = 0; g < ORACLE_GAMES; g++) {
    if (oracleBudgetExceeded()) { check(false, `oracle budget exceeded during fuzz seed=${seed0} game=${g}`); si = ORACLE_SEEDS; break; }
    e.setFEN('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
    const pos = e.pos;
    for (let ply = 0; ply < ORACLE_PLIES; ply++) {
      const engMoves = pos.legalMoves();
      if (!engMoves.length) break;
      const eng = keySet(engMoves);
      const ref = keySet(legalByOracle(pos));
      for (const m of ref) check(eng.has(m), `missing in engine: ${m} seed=${seed0} ply=${ply} fen=${pos.fen()}`);
      for (const m of eng) check(ref.has(m), `extra in engine: ${m} seed=${seed0} ply=${ply} fen=${pos.fen()}`);
      check(eng.size === ref.size, `size mismatch ${eng.size} vs ${ref.size} seed=${seed0} ply=${ply} fen=${pos.fen()}`);
      total++;
      const m = engMoves[rnd(engMoves.length)];
      checkStateAfterMove(pos, m, `rand seed=${seed0} ply=${ply} fen=${pos.fen()} mv=${moveToUci(m)}`);
      pos.pushRep(); pos.makeMove(m);
    }
  }
}

function perftOracle(pos, depth) {
  const moves = legalByOracle(pos);
  const engMoves = pos.legalMoves();
  const engSet = keySet(engMoves);
  const refSet = keySet(moves);
  for (const m of refSet) check(engSet.has(m), `perft missing in engine: ${m} depth=${depth} fen=${pos.fen()}`);
  for (const m of engSet) check(refSet.has(m), `perft extra in engine: ${m} depth=${depth} fen=${pos.fen()}`);
  if (depth === 0) return 1;
  if (depth === 1) {
    for (const m of moves) checkStateAfterMove(pos, m, `perft1 fen=${pos.fen()} mv=${moveToUci(m)}`);
    return moves.length;
  }
  let nodes = 0;
  for (const m of moves) {
    const exp = expectedAfter(pos, m);
    const u = pos.makeMove(m);
    check(pos.turn === exp.turn, `perft turn d=${depth}`);
    check(pos.castling === exp.castling, `perft castling d=${depth}`);
    check(pos.ep === exp.ep, `perft ep d=${depth}`);
    check(pos.halfmove === exp.halfmove, `perft halfmove d=${depth}`);
    check(pos.fullmove === exp.fullmove, `perft fullmove d=${depth}`);
    check(pos.kingSq[WHITE] === exp.kingW && pos.kingSq[BLACK] === exp.kingB, `perft kings d=${depth}`);
    pos.pushRep();
    nodes += perftOracle(pos, depth - 1);
    pos.popRep();
    pos.unmakeMove(u);
  }
  return nodes;
}

const perftCases = [
  { fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', depths: [1,2,3,4] },
  { fen: 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', depths: [1,2,3] },
  { fen: '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', depths: [1,2,3,4] },
  { fen: 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', depths: [1,2,3] },
  { fen: 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', depths: [1,2,3] },
  { fen: 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', depths: [1,2,3] }, // castling rights/paths
  { fen: 'n1n5/PPPk4/8/8/8/8/4Kppp/5N1N b - - 0 1', depths: [1,2,3] }, // promotion-heavy
];
if (ORACLE_EXTRA_PERFT) {
  // Opt-in deeper/broader perft cross-checks; bounded by explicit runtime budget if provided.
  perftCases.push(
    { fen: 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', depths: [4] }, // kiwipete depth 4
    { fen: 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', depths: [4] }, // position 4
    { fen: 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', depths: [4] }, // position 5
    { fen: '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', depths: [5] },
  );
}
for (const c of perftCases) {
  for (const d of c.depths) {
    if (oracleBudgetExceeded()) { check(false, `oracle budget exceeded during perft fen=${c.fen} d=${d}`); break; }
    e.setFEN(c.fen);
    const pos = e.pos;
    const refNodes = perftOracle(pos, d);
    e.setFEN(c.fen);
    const engNodes = e.pos.perft(d);
    check(refNodes === engNodes, `perft count mismatch d=${d} ref=${refNodes} eng=${engNodes} fen=${c.fen}`);
    perftNodes += refNodes;
  }
  if (oracleBudgetExceeded()) break;
}

const cfg = `seeds=${ORACLE_SEEDS} games=${ORACLE_GAMES} plies=${ORACLE_PLIES} extraPerft=${ORACLE_EXTRA_PERFT} maxMs=${ORACLE_MAX_MS}`;
if (failures) {
  console.error(`MOVEGEN_ORACLE FAIL: ${failures} failures, ${total} position checks, ${perftNodes} perft nodes (${cfg})`);
  process.exit(1);
}
console.log(`MOVEGEN_ORACLE OK: ${total} position checks, ${perftNodes} perft nodes cross-checked (${cfg})`);
