/**
 * SUBIT-CHESS v3.0.0 — Search Engine
 *
 * Spec basis:
 *   docs/theory/05_SUBIT_SEARCH_ARCHITECTURE §4-§24
 *   docs/theory/31_UNIFIED_COMPUTATIONAL_ARCH PART XIV §51-56
 *   docs/theory/33_COMPUTATIONAL_COMPLEXITY  (budgets, determinism)
 *
 * Policy (doc 05 §15.4 — incremental introduction, each step independently verifiable):
 *   minimax → alpha-beta → iterative deepening → PV ordering → TT → quiescence
 *   → killer/history → SUBIT structural ordering → controlled LMR / null / futility
 *
 * Hard constraints:
 *   UCA-INV-003  the legal move set at a full node is never reduced
 *   UCA-INV-005  search owns the decision; heuristics only order and reduce
 *   UCA-INV-013  reproducible decisions in deterministic mode
 */

import { shouldStop } from './budget.mjs';
import {
  WHITE, PAWN, KNIGHT, BISHOP, ROOK, QUEEN, KING,
  MATERIAL, pieceType, rankOf, opposite, MOVE_FROM, MOVE_TO, MOVE_FLAGS,
  MOVE_PROMO, FLAG_CAPTURE, FLAG_PROMO, FLAG_EP, FLAG_CASTLE,
  KNIGHT_DELTAS, BISHOP_DIRS, ROOK_DIRS
} from './core.mjs';
import { lastPawnHashIndex } from './evaluate.mjs';

export const MATE = 100000;
export const INF = 1000000;
export const MATE_THRESHOLD = MATE - 1000;
const SCORE_NONE = -32767;

export const TT_EXACT = 0;
export const TT_LOWER = 1;
export const TT_UPPER = 2;

const EMPTY_KILLER = [0, 0];
const SEE_VAL = [0, 100, 320, 330, 500, 900, 20000];
const SKIP_SIZE = [1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4];
const SKIP_PHASE = [0, 1, 0, 1, 2, 3, 0, 1, 2, 3, 4, 5, 0, 1, 2, 3, 4, 5, 6, 7];

const SRCH_PAWN_DF = [-1, 1];
const SRCH_QUEEN_DIRS = [...BISHOP_DIRS, ...ROOK_DIRS];
const SRCH_KING_STEPS = [-17, -16, -15, -1, 1, 15, 16, 17];
// scratch for see(): squares already used up in the exchange (indexed 0x88, cleared after each call)
const SEE_GONE = new Uint8Array(128);
let SEE_EXACT_LVA = false; // set from params.search.see.exactLva; false = legacy order (measured stronger, see CHANGELOG)
export function setSeeExactLva(v) { SEE_EXACT_LVA = !!v; }
const SEE_LIST = new Int32Array(40);
const SEE_GAIN = new Int32Array(40);

/** Packed result (from << 3 | piece) of the least valuable attacker of `to` for `side`, or -1. No allocation. */
function smallestAttacker(pos, to, side) {
  const board = pos.board;
  const pawnFromDir = side === WHITE ? 16 : -16; // attackers are behind target from side's perspective
  for (let k = 0; k < 2; k++) {
    const from = to + pawnFromDir + SRCH_PAWN_DF[k];
    if (from & 0x88) continue;
    const p = board[from];
    if (p && !SEE_GONE[from] && (p >> 3) === side && (p & 7) === PAWN) return (from << 3) | PAWN;
  }
  for (let k = 0; k < KNIGHT_DELTAS.length; k++) {
    const from = to + KNIGHT_DELTAS[k];
    if (from & 0x88) continue;
    const p = board[from];
    if (p && !SEE_GONE[from] && (p >> 3) === side && (p & 7) === KNIGHT) return (from << 3) | KNIGHT;
  }
  // sliders: a bishop or a rook is cheaper than a queen, so a queen found on a diagonal must not be returned before
  // a rook on a file has been looked for (conformance finding, tests/engine.conformance.mjs)
  let queenSq = -1;
  for (let k = 0; k < BISHOP_DIRS.length; k++) {
    const d = BISHOP_DIRS[k];
    let from = to + d;
    while ((from & 0x88) === 0) {
      const p = board[from];
      if (p && !SEE_GONE[from]) {
        if ((p >> 3) === side) {
          const pt = p & 7;
          if (pt === BISHOP) return (from << 3) | BISHOP;
          if (pt === QUEEN) { if (!SEE_EXACT_LVA) return (from << 3) | QUEEN; if (queenSq < 0) queenSq = from; }
        }
        break;
      }
      from += d;
    }
  }
  for (let k = 0; k < ROOK_DIRS.length; k++) {
    const d = ROOK_DIRS[k];
    let from = to + d;
    while ((from & 0x88) === 0) {
      const p = board[from];
      if (p && !SEE_GONE[from]) {
        if ((p >> 3) === side) {
          const pt = p & 7;
          if (pt === ROOK) return (from << 3) | ROOK;
          if (pt === QUEEN) { if (!SEE_EXACT_LVA) return (from << 3) | QUEEN; if (queenSq < 0) queenSq = from; }
        }
        break;
      }
      from += d;
    }
  }
  if (queenSq >= 0) return (queenSq << 3) | QUEEN;
  for (let k = 0; k < 8; k++) {
    const from = to + SRCH_KING_STEPS[k];
    if (from & 0x88) continue;
    const p = board[from];
    if (p && !SEE_GONE[from] && (p >> 3) === side && (p & 7) === KING) return (from << 3) | KING;
  }
  return -1;
}

/** Max material value of enemy piece attacked by `piece` on `to` (quiet-move threat heuristic). */
function maxAttackedVictim(pos, to, piece, us) {
  const board = pos.board;
  const them = us ^ 1;
  let best = 0;
  if (piece === PAWN) {
    const dir = us === WHITE ? -16 : 16;
    for (let k = 0; k < 2; k++) {
      const t = to + dir + SRCH_PAWN_DF[k];
      if (t & 0x88) continue;
      const p = board[t];
      if (p && (p >> 3) === them) { const v = SEE_VAL[p & 7]; if (v > best) best = v; }
    }
    return best;
  }
  if (piece === KNIGHT) {
    for (let k = 0; k < 8; k++) {
      const t = to + KNIGHT_DELTAS[k];
      if (t & 0x88) continue;
      const p = board[t];
      if (p && (p >> 3) === them) { const v = SEE_VAL[p & 7]; if (v > best) best = v; }
    }
    return best;
  }
  if (piece === KING) {
    for (let dr = -1; dr <= 1; dr++) for (let df = -1; df <= 1; df++) {
      if (!dr && !df) continue;
      const t = to + dr * 16 + df;
      if (t & 0x88) continue;
      const p = board[t];
      if (p && (p >> 3) === them) { const v = SEE_VAL[p & 7]; if (v > best) best = v; }
    }
    return best;
  }
  const dirs = piece === BISHOP ? BISHOP_DIRS : piece === ROOK ? ROOK_DIRS : SRCH_QUEEN_DIRS;
  for (let k = 0; k < dirs.length; k++) {
    const d = dirs[k];
    let t = to + d;
    while ((t & 0x88) === 0) {
      const p = board[t];
      if (p) {
        if ((p >> 3) === them) { const v = SEE_VAL[p & 7]; if (v > best) best = v; }
        break;
      }
      t += d;
    }
  }
  return best;
}

export function see(pos, move) {
  const from = MOVE_FROM(move);
  const to = MOVE_TO(move);
  const flags = MOVE_FLAGS(move);
  const victimPiece = (flags & FLAG_EP) ? PAWN : (pos.board[to] ? (pos.board[to] & 7) : 0);
  let gain0 = SEE_VAL[victimPiece];
  if (flags & FLAG_PROMO) gain0 += SEE_VAL[MOVE_PROMO(move)] - SEE_VAL[PAWN];
  const gain = SEE_GAIN;
  gain[0] = gain0;
  let nGone = 0;
  SEE_GONE[from] = 1; SEE_LIST[nGone++] = from;
  if (flags & FLAG_EP) {
    const capSq = to + (pos.turn === WHITE ? 16 : -16);
    SEE_GONE[capSq] = 1; SEE_LIST[nGone++] = capSq;
  }
  let side = opposite(pos.turn);
  let depth = 0;
  let cur = (flags & FLAG_PROMO) ? MOVE_PROMO(move) : (pos.board[from] & 7);
  while (true) {
    depth++;
    gain[depth] = SEE_VAL[cur] - gain[depth - 1];
    if (Math.max(-gain[depth - 1], gain[depth]) < 0) break;
    const att = smallestAttacker(pos, to, side);
    if (att < 0) break;
    const af = att >> 3;
    SEE_GONE[af] = 1; SEE_LIST[nGone++] = af;
    cur = att & 7;
    side ^= 1;
    if (depth > 31) break;
  }
  for (let i = 0; i < nGone; i++) SEE_GONE[SEE_LIST[i]] = 0;
  while (--depth > 0) gain[depth - 1] = -Math.max(-gain[depth - 1], gain[depth]);
  return gain[0];
}

/**
 * Sign-only SEE for callers that ask "does this capture lose material?". A capture whose victim is worth at
 * least as much as the capturing piece cannot lose (the side may stop after the first exchange), so the
 * exchange list is skipped and 0 is returned; otherwise the exact value. Not for callers that use the magnitude
 * of a non-negative result.
 */
function seeSign(pos, move) {
  const flags = MOVE_FLAGS(move);
  if (!(flags & FLAG_PROMO)) {
    const victim = (flags & FLAG_EP) ? PAWN : (pos.board[MOVE_TO(move)] & 7);
    if (SEE_VAL[victim] >= SEE_VAL[pos.board[MOVE_FROM(move)] & 7]) return 0;
  }
  return see(pos, move);
}

/** History counters saturate at this value (see MoveOrder.addHistory). */
const HISTORY_MAX = 1 << 20;

/**
 * For each king square, the squares from which a piece could check it.
 *
 * A direct check lands on one of these squares (a knight jump or a ray from
 * the king; pawns and sliders are on rays). A *discovered* check instead has
 * its vacated origin on one of them. Testing `origin || destination` before
 * making the move avoids a make/unmake for every quiet move at the horizon
 * while keeping every legal checking move. The table is geometry only — no
 * evaluation, no legality claim; `isAttacked()` after makeMove still decides.
 */
function buildCheckTargets() {
  const table = new Array(128);
  for (let king = 0; king < 128; king++) {
    if (king & 0x88) { table[king] = null; continue; }
    const hit = new Uint8Array(128);
    for (const d of KNIGHT_DELTAS) {
      const to = king + d;
      if ((to & 0x88) === 0) hit[to] = 1;
    }
    for (const d of [...BISHOP_DIRS, ...ROOK_DIRS]) {
      let to = king + d;
      while ((to & 0x88) === 0) {
        hit[to] = 1;
        to += d;
      }
    }
    table[king] = hit;
  }
  return table;
}
const CHECK_TARGETS = buildCheckTargets();

/**
 * How many search generations a TT entry stays usable.
 *
 * An entry written by an older search was produced under a different move
 * order, so its bound flags can flip the root choice: on the position after
 * 11...O-O a fresh d12 search reported Kxf1 +81.0, while the same search after
 * d6/d8/d10 reported Nf5 +113.2. v3.0.4 kept entries one generation old; with
 * the v3.0.9 quiescence fix (no stand-pat in check) that is no longer enough —
 * a one-generation-old *move hint* from ttMoveFor() reorders the tree and
 * changes the published score even though the entry's score is still rejected.
 * An entry is now usable only inside the search that wrote it. Iterative
 * deepening is unaffected (one generation per root search); Memory still
 * carries the move and score across moves of a game.
 */
const TT_MAX_AGE_DEFAULT = 0; // ADR 0022

/* ------------------------------------------------------------------ *
 * Transposition table
 * ------------------------------------------------------------------ */

export class TranspositionTable {
  /**
   * `shared`: allocate every array on a SharedArrayBuffer so worker threads can search into the same table
   * (Lazy SMP, see smp.mjs). `attach` is a buffer record produced by `buffers()` on another thread.
   * Entries are written key-last and read key-twice, so a torn entry is dropped rather than trusted.
   */
  constructor(bits = 18, maxAge = TT_MAX_AGE_DEFAULT, shared = false, attach = null) {
    this.size = 1 << bits;
    this.mask = this.size - 1;
    this.maxAge = maxAge;
    this.shared = !!(shared || attach);
    const mk = (Ctor, name) => {
      if (attach) return new Ctor(attach[name]);
      if (this.shared) return new Ctor(new SharedArrayBuffer(Ctor.BYTES_PER_ELEMENT * (name === 'gen' ? 1 : this.size)));
      return new Ctor(name === 'gen' ? 1 : this.size);
    };
    this.keys = mk(Float64Array, 'keys');
    this.scores = mk(Int32Array, 'scores');
    this.depths = mk(Int8Array, 'depths');
    this.flags = mk(Int8Array, 'flags');
    this.moves = mk(Int32Array, 'moves');
    this.age = mk(Int32Array, 'age');
    this.gen = mk(Int32Array, 'gen');
    this.hits = 0;
    this.cutoffs = 0;
  }

  get generation() { return this.gen[0]; }
  set generation(v) { this.gen[0] = v; }

  /** Buffers to hand to another thread (only meaningful for a shared table). */
  buffers() {
    return { keys: this.keys.buffer, scores: this.scores.buffer, depths: this.depths.buffer, flags: this.flags.buffer,
      moves: this.moves.buffer, age: this.age.buffer, gen: this.gen.buffer };
  }

  clear() {
    this.keys.fill(0);
    this.depths.fill(0);
    this.flags.fill(0);
    this.moves.fill(0);
    this.generation++;
  }

  newGeneration() { this.generation++; }

  /**
   * Mate scores carry the absolute ply at which the mate occurs, so an entry
   * reused at another ply must be shifted. `ply` is the distance from the root.
   */
  static toTT(score, ply) {
    if (score > MATE_THRESHOLD) return score + ply;
    if (score < -MATE_THRESHOLD) return score - ply;
    return score;
  }

  static fromTT(score, ply) {
    if (score > MATE_THRESHOLD) return score - ply;
    if (score < -MATE_THRESHOLD) return score + ply;
    return score;
  }

  probe(key, depth, alpha, beta, ply = 0) {
    const idx = (key % this.size) | 0;
    if (this.keys[idx] !== key) return null;
    // stale entries came from a different move order: their bounds can change
    // the root choice, so age them out instead of trusting them (TT_MAX_AGE)
    if (this.generation - this.age[idx] > this.maxAge) return null;
    if (this.depths[idx] < depth) return null;
    const score = TranspositionTable.fromTT(this.scores[idx], ply);
    const flag = this.flags[idx];
    if (this.shared && this.keys[idx] !== key) return null;   // overwritten while reading
    if (flag === TT_EXACT) return { score, move: this.moves[idx], flag };
    if (flag === TT_LOWER && score >= beta) return { score, move: this.moves[idx], flag };
    if (flag === TT_UPPER && score <= alpha) return { score, move: this.moves[idx], flag };
    return { score, move: this.moves[idx], flag, partial: true };
  }

  probeInfo(key, ply = 0) {
    const idx = (key % this.size) | 0;
    if (this.keys[idx] !== key) return null;
    if (this.generation - this.age[idx] > this.maxAge) return null;
    const info = {
      depth: this.depths[idx],
      flag: this.flags[idx],
      score: TranspositionTable.fromTT(this.scores[idx], ply),
      move: this.moves[idx]
    };
    if (this.shared && this.keys[idx] !== key) return null;
    return info;
  }

  store(key, depth, score, flag, move, ply = 0) {
    const idx = (key % this.size) | 0;
    const stale = this.keys[idx] === key && (this.generation - this.age[idx] > this.maxAge);
    // AUD-311-06: stale same-key entries must not block replacement.
    // Prefer exact entries at equal depth (upstream 3ae5af7): do not overwrite an exact bound with a non-exact one.
    const replace = this.keys[idx] !== key || stale || this.depths[idx] < depth ||
      (this.depths[idx] === depth && !(this.flags[idx] === TT_EXACT && flag !== TT_EXACT));
    if (replace) {
      if (this.shared) this.keys[idx] = 0;      // readers reject the entry while it is being rewritten
      this.scores[idx] = TranspositionTable.toTT(score, ply);
      this.depths[idx] = depth;
      this.flags[idx] = flag;
      this.moves[idx] = move;
      this.age[idx] = this.generation;
      this.keys[idx] = key;
    }
  }

  moveFor(key) {
    const idx = (key % this.size) | 0;
    return this.keys[idx] === key ? this.moves[idx] : 0;
  }
}

/* ------------------------------------------------------------------ *
 * Move ordering
 * ------------------------------------------------------------------ */

export class MoveOrder {
  constructor(params) {
    this.params = params;
    this.killers = [];                       // [ply][2]
    this.history = new Int32Array(2 * 128 * 128);
    this.counter = new Map();
    this.cm = new Int32Array(128 * 128);   // countermove: reply that refuted the previous move (indexed by its from/to)
    this.cont = new Int32Array(2 * 128 * 128); // 1-ply continuation history: side*128*128 + prevTo*128 + to (default-off)
    this.cont2 = new Int32Array(2 * 128 * 128); // 2-ply follow-up history: side*128*128 + prev2To*128 + to (default-off)
    this.capHist = new Int32Array(2 * 7 * 128 * 7); // capture history: side*7*128*7 + piece*128*7 + to*7 + captured (default-off)
    this.prevMove = 0;                      // previous move on the path, set by the searcher before scoreMoves
    this.prev2Move = 0;
    for (let i = 0; i < 128; i++) this.killers.push([0, 0]);
    // reusable per-ply ordering buffers: no per-node allocation, and each ply
    // keeps its own buffer because the recursion re-enters scoreMoves deeper.
    // 256 covers the maximum legal move count in standard chess with margin,
    // but the buffers grow instead of silently truncating the legal set.
    this.capacity = 256;
    this.buffers = [];
    for (let p = 0; p < 128; p++) this.buffers.push(new Int32Array(this.capacity));
    this.packed = new Float64Array(this.capacity); // score * 256 + (255 - slot)
    this.scratch = new Int32Array(this.capacity);
    this.count = 0;
  }

  clear() {
    this.history.fill(0);
    this.cm.fill(0);
    this.cont.fill(0);
    this.cont2.fill(0);
    this.capHist.fill(0);
    this.killers = [];
    for (let i = 0; i < 128; i++) this.killers.push([0, 0]);
  }

  /** Grow the shared scratch arrays instead of dropping legal moves. */
  ensureCapacity(need) {
    if (need <= this.capacity) return;
    let cap = this.capacity;
    while (cap < need) cap *= 2;
    this.capacity = cap;
    for (let p = 0; p < this.buffers.length; p++) {
      const grown = new Int32Array(cap);
      grown.set(this.buffers[p]);
      this.buffers[p] = grown;
    }
    const packed = new Float64Array(cap);
    packed.set(this.packed);
    this.packed = packed;
    const scratch = new Int32Array(cap);
    scratch.set(this.scratch);
    this.scratch = scratch;
  }

  /**
   * Fill `buf` with the moves in descending priority order and return the count.
   * Priority = heuristic score; legality is never decided here.
   */
  scoreMoves(pos, moves, ply, ttMove, pvMove, ctx) {
    this.ensureCapacity(moves.length);
    const n = moves.length;
    const packed = this.packed;
    const buf = this.buffers[ply];
    const board = pos.board;
    const us = pos.turn;
    const w = this.params.search.ordering;
    const killers = this.killers[ply] || EMPTY_KILLER;
    const history = this.history;
    const cmOn = this.params.search.countermove && this.params.search.countermove.enabled && this.prevMove;
    const cmMove = cmOn ? this.cm[MOVE_FROM(this.prevMove) * 128 + MOVE_TO(this.prevMove)] : 0;
    const contOn = this.params.search.contHist && this.params.search.contHist.enabled && this.prevMove;
    const cont2On = this.params.search.cont2Hist && this.params.search.cont2Hist.enabled && this.prev2Move;
    const seeOn = this.params.search.see ? this.params.search.see.enabled !== false : true;
    const capCfg = this.params.search.captureHist;
    const capOn = !!(capCfg && capCfg.enabled);
    const capScale = capOn ? (capCfg.scale || 1) : 1;

    for (let i = 0; i < n; i++) {
      const m = moves[i];
      let s = 0;
      if (pvMove && m === pvMove) s += w.pv;
      if (ttMove && m === ttMove) s += w.tt;

      const flags = MOVE_FLAGS(m);
      const to = MOVE_TO(m);
      if (flags & (FLAG_CAPTURE | FLAG_EP)) {
        const victim = (flags & FLAG_EP) ? PAWN : (board[to] & 7);
        const attacker = board[MOVE_FROM(m)] & 7;
        const seeScore = seeOn ? seeSign(pos, m) : 0;
        if (seeOn && seeScore < 0) s += w.tactic * 0.2 + seeScore * 0.01; // bad capture: below quiet killers/history
        else s += w.tactic + MATERIAL[victim] * 10 - MATERIAL[attacker];
        if (capOn) {
          const capIdx = ((us * 7 + attacker) * 128 + to) * 7 + victim;
          s += (this.capHist[capIdx] / HISTORY_MAX) * w.tactic * 0.2 * capScale;
        }
      } else if (flags & FLAG_PROMO) {
        s += w.tactic + MATERIAL[MOVE_PROMO(m)] * 8;
      } else {
        if (m === killers[0]) s += w.history * 0.9;
        else if (m === killers[1]) s += w.history * 0.7;
        else if (cmMove && m === cmMove) s += w.history * 0.65;
        else s += (history[(us * 128 + MOVE_FROM(m)) * 128 + to] / HISTORY_MAX) * w.history * 0.6;
        if (contOn) {
          const cont = this.cont[us * 128 * 128 + MOVE_TO(this.prevMove) * 128 + to];
          s += (cont / HISTORY_MAX) * w.history * 0.5 * (this.params.search.contHist.scale || 1);
        }
        if (cont2On) {
          const cont2 = this.cont2[us * 128 * 128 + MOVE_TO(this.prev2Move) * 128 + to];
          s += (cont2 / HISTORY_MAX) * w.history * 0.35 * (this.params.search.cont2Hist.scale || 1);
        }
        // Quiet threat: direct attack on enemy piece. Tactical signal (not Gate 3 structural/context).
        // Keeps b4c5-like quiet refutations visible to shallow search/LMR.
        const movedPiece = board[MOVE_FROM(m)] & 7;
        const threat = maxAttackedVictim(pos, to, movedPiece, us);
        if (threat >= 500) s += w.history * 0.8 + threat * 30;       // rook/queen
        else if (threat >= 300) s += w.history * 0.6 + threat * 20;  // minor
      }

      // Gate 3 kill: structural/context ordering removed. Ordering is now
      // pv > tt > tactic > history; legality is never decided here.

      const slot = (n - 1 - i) & 255;          // keeps the sort stable on ties
      buf[i] = m;
      packed[i] = Math.round(s) * 256 + slot;
    }

    const view = packed.subarray(0, n);
    view.sort();
    const scratch = this.scratch;
    for (let i = 0; i < n; i++) scratch[i] = buf[i];
    for (let k = n - 1, o = 0; k >= 0; k--, o++) {
      buf[o] = scratch[n - 1 - (view[k] & 255)];
    }
    this.count = n;
    return n;
  }

  addKiller(ply, m) {
    if (ply < 0 || ply >= this.killers.length) return;
    const k = this.killers[ply];
    if (k[0] === m) return;
    k[1] = k[0];
    k[0] = m;
  }

  addCounter(m) {
    if (this.prevMove) this.cm[MOVE_FROM(this.prevMove) * 128 + MOVE_TO(this.prevMove)] = m;
  }

  addHistory(pos, m, depth) {
    const us = pos.turn;
    const idx = (us * 128 + MOVE_FROM(m)) * 128 + MOVE_TO(m);
    const delta = depth >= 0 ? depth * depth : -(depth * depth);
    const g = this.params.search.historyGravity;
    if (g && g.enabled) {
      const max = g.max || 16384;
      const cur = this.history[idx];
      this.history[idx] = Math.max(-max, Math.min(max, cur + delta - (cur * Math.abs(delta) / max)));
    } else {
      this.history[idx] = Math.max(-(1 << 20), Math.min(1 << 20, this.history[idx] + delta));
    }
  }

  addContHistory(pos, prevMove, m, depth) {
    if (!prevMove) return;
    const us = pos.turn;
    const idx = us * 128 * 128 + MOVE_TO(prevMove) * 128 + MOVE_TO(m);
    const delta = depth >= 0 ? depth * depth : -(depth * depth);
    const g = this.params.search.historyGravity;
    if (g && g.enabled) {
      const max = g.max || 16384;
      const cur = this.cont[idx];
      this.cont[idx] = Math.max(-max, Math.min(max, cur + delta - (cur * Math.abs(delta) / max)));
    } else {
      this.cont[idx] = Math.max(-(1 << 20), Math.min(1 << 20, this.cont[idx] + delta));
    }
  }

  addCont2History(pos, prev2Move, m, depth) {
    if (!prev2Move) return;
    const us = pos.turn;
    const idx = us * 128 * 128 + MOVE_TO(prev2Move) * 128 + MOVE_TO(m);
    const delta = depth >= 0 ? depth * depth : -(depth * depth);
    const g = this.params.search.historyGravity;
    if (g && g.enabled) {
      const max = g.max || 16384;
      const cur = this.cont2[idx];
      this.cont2[idx] = Math.max(-max, Math.min(max, cur + delta - (cur * Math.abs(delta) / max)));
    } else {
      this.cont2[idx] = Math.max(-(1 << 20), Math.min(1 << 20, this.cont2[idx] + delta));
    }
  }

  addCaptureHistory(pos, m, depth) {
    const us = pos.turn;
    const from = MOVE_FROM(m);
    const to = MOVE_TO(m);
    const pt = pos.board[from] & 7;
    const captured = (MOVE_FLAGS(m) & FLAG_EP) ? PAWN : (pos.board[to] & 7);
    const idx = ((us * 7 + pt) * 128 + to) * 7 + captured;
    const delta = depth >= 0 ? depth * depth : -(depth * depth);
    this.capHist[idx] = Math.max(-(1 << 20), Math.min(1 << 20, this.capHist[idx] + delta));
  }

  ageHistory() {
    for (let i = 0; i < this.history.length; i++) this.history[i] >>= 1;
    if (this.cont) for (let i = 0; i < this.cont.length; i++) this.cont[i] >>= 1;
    if (this.cont2) for (let i = 0; i < this.cont2.length; i++) this.cont2[i] >>= 1;
    if (this.capHist) for (let i = 0; i < this.capHist.length; i++) this.capHist[i] >>= 1;
  }
}

/* ------------------------------------------------------------------ *
 * Searcher
 * ------------------------------------------------------------------ */

export class Searcher {
  constructor(evaluator, params, opts = {}) {
    this.ev = evaluator;
    this.params = params;
    SEE_EXACT_LVA = !!(params.search && params.search.see && params.search.see.exactLva);
    this.tt = opts.tt || new TranspositionTable(18);
    this.stopFlag = opts.stopFlag || null;   // shared Int32Array(1): a helper thread stops when it reaches its search id
    this.stopId = 0;
    this.tt.maxAge = this.params.search?.ttMaxAge ?? 0; // ADR 0022
    this.order = opts.order || new MoveOrder(params);
    this.pos = null;
    this.nodes = 0;
    this.stop = false;
    this.deadline = 0;
    this.nodeLimit = 0;
    this.pvTable = new Int32Array(128 * 64);   // triangular PV: pvTable[ply*64 + i]
    this.pvLength = new Int32Array(128);
    this.staticEval = new Int32Array(128);      // ply-indexed static eval for improving (default-off use)
    this.corrPawn = new Int32Array(2 * 16384);  // pawn correction history (default-off use)
    this.seldepth = 0;
    this.qStalemate = true;   // horizon stalemate check (audit v3.0.6 §4.1)
    this.useTT = true;
    this.useNull = true;
    this.moveAt = new Int32Array(130);   // move played at each ply of the current path (0 = none / null move)
    this.useLMR = true;
    {
      const l = this.params.search.lmrLog || { base: 0.75, div: 2.25 };
      this.lmrTable = new Uint8Array(64 * 256);
      for (let d = 1; d < 64; d++) for (let n = 1; n < 256; n++) {
        this.lmrTable[d * 256 + n] = Math.min(8, Math.floor(l.base + Math.log(d) * Math.log(n) / l.div));
      }
    }
    this.useFutility = true;
    this.qSee = (params.search.qSee && params.search.qSee.enabled) ? params.search.qSee : null;
    this.trace = null;
    this.lastIteration = null;
  }

  setLimits({ timeMs = 0, nodes = 0, depth = 64 } = {}) {
    this.nodeLimit = nodes;
    this.maxDepth = Math.min(64, depth);
  }

  checkStop() {
    if (this.stop) return true;
    if (this.stopFlag && this.stopFlag[0] >= this.stopId) { this.stop = true; return true; }
    if (this.nodeLimit && this.nodes >= this.nodeLimit) { this.stop = true; return true; }
    if (this.deadline && Date.now() >= this.deadline) { this.stop = true; return true; }
    return false;
  }

  /**
   * Horizon stalemate probe with early exit. `legalMoves()` builds the full
   * legal array (and scans make/unmake for every pseudo-move) just to answer
   * "is there at least one?". The AUD-03 rule is unchanged; only the work is
   * reduced on quiet leaves, where the answer is almost always yes.
   */
  hasLegalMove(pos) {
    pos.refreshPieces();
    const us = pos.turn;
    const them = opposite(us);
    for (const m of pos.generateMoves(false)) {
      const victim = pos.board[MOVE_TO(m)];
      if (victim && pieceType(victim) === KING) continue;
      const undo = pos.makeMove(m);
      const legal = !pos.isAttacked(pos.kingSq[us], them);
      pos.unmakeMove(undo);
      if (legal) return true;
    }
    return false;
  }

  /**
   * The three automatic draws shared by the root and the rule authority
   * (`Position.status()`, ADR 0020). A claimable 50-move or threefold draw is
   * deliberately absent: it is an available claim, not a terminal position.
   */
  automaticDrawReason(pos) {
    if (pos.halfmove >= 150) return 'seventy-five-move rule';
    if (pos.repetitionCount() >= 5) return 'fivefold repetition';
    if (pos.insufficientMaterial()) return 'insufficient material';
    return null;
  }

  /** Root search with iterative deepening. */
  search(pos, opts = {}) {
    const t0 = Date.now();
    this.pos = pos;
    this.nodes = 0;
    // the selective depth belongs to one search: carrying the previous maximum
    // into the next result corrupts the risk estimate and the Us component
    this.seldepth = 0;
    this.stop = false;
    this.maxDepth = Math.min(64, opts.depth || this.maxDepth || 8);
    this.deadline = opts.timeMs ? t0 + opts.timeMs : 0;
    this.nodeLimit = opts.nodes || 0;
    this.pvLength.fill(0);
    this.order.clear();
    if (!opts.helper) this.tt.newGeneration();

    const rootMoves = pos.legalMoves();
    if (rootMoves.length === 0) {
      return { move: 0, score: pos.inCheck() ? -MATE : 0, depth: 0, nodes: 0, pv: [], completed: false, reason: 'no legal moves' };
    }
    // AUD-05: automatic draws are terminal at the root too. The 75-move rule,
    // fivefold repetition and dead material end the game whatever the search
    // would otherwise find; claimable draws (50-move, threefold) stay playable
    // per ADR 0020 and are searched as normal positions.
    const autoDraw = this.automaticDrawReason(pos);
    if (autoDraw) {
      return {
        move: 0, score: 0, scoreSpread: 0, secondScore: 0, depth: 0, nodes: 0,
        pv: [], completed: false, reason: autoDraw, seldepth: 0,
        timeMs: Date.now() - t0, nps: 0, flag: null, ttHits: 0, ttCutoffs: 0
      };
    }
    // a single legal move is not special-cased: it still has a real value
    // (it may be a mate-in-1), which the normal loop below reports exactly

    let best = (opts.prevBest && rootMoves.includes(opts.prevBest)) ? opts.prevBest : rootMoves[0];
    let bestScore = -INF;
    let lastCompleted = null;
    let abortedDepth = 0;
    // a remembered score from an earlier search of this position seeds the
    // aspiration window and the first move ordering (doc 05 §21, P3.1)
    let prevScore = typeof opts.prevScore === 'number' && Number.isFinite(opts.prevScore) ? opts.prevScore : 0;

    const budget = opts.budget || null;          // { softMs, hardMs } (SEARCH-15), else fixed budget
    const history = [];
    let iterStart = t0;
    for (let depth = 1; depth <= this.maxDepth; depth++) {
      // Lazy SMP helper: skip some iterations (Stockfish-style skip blocks) so the helpers fill the shared table
      // with depths the main thread has not reached yet instead of repeating its tree.
      if (opts.helper) {
        const hx = (this.helperIndex | 0) % 20;
        if (depth > 1 && Math.floor((depth + SKIP_PHASE[hx]) / SKIP_SIZE[hx]) % 2 === 1) continue;
      }
      iterStart = Date.now();
      const window = this.params.search.aspiration;
      let alpha = depth >= 4 ? prevScore - window.window : -INF;
      let beta = depth >= 4 ? prevScore + window.window : INF;

      let result = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        result = this.negamaxRoot(rootMoves, depth, alpha, beta, prevScore, best);
        if (this.stop && !result.completed) break;
        if (result.flag === TT_EXACT) break;
        // A bound is not a score: re-search with an open window instead of
        // publishing the bound, which hides a mate outside the aspiration
        // window (doc 05 §aspiration, SEARCH-INV-002).
        alpha = -INF;
        beta = INF;
      }
      if (result && result.completed) {
        prevScore = result.score;
        best = result.move;
        bestScore = result.score;
        lastCompleted = {
          depth, move: best, score: bestScore, nodes: this.nodes, flag: result.flag,
          pv: this.extractPv(),
          seldepth: this.seldepth,
          secondScore: result.secondScore
        };
      } else if (result && !result.completed) {
        abortedDepth = depth; // an incomplete iteration is rolled back: it never replaces the last committed one
        if (!lastCompleted && result.move) { best = result.move; bestScore = result.score; }
      } else if (result && !lastCompleted && result.move) {
        best = result.move;
        bestScore = result.score;
      }
      if (this.checkStop()) break;
      if (Math.abs(bestScore) >= MATE_THRESHOLD) { this.budgetReason = 'mate found'; break; }
      if (Date.now() - t0 > (opts.softTimeMs || 0) && opts.softTimeMs) break;
      if (budget && result && result.completed && lastCompleted) {
        history.push({ depth, move: lastCompleted.move, score: lastCompleted.score,
          spread: lastCompleted.secondScore === -INF || lastCompleted.secondScore === undefined
            ? 0 : Math.abs(lastCompleted.score - lastCompleted.secondScore),
          flag: lastCompleted.flag });
        // a single legal move has nothing to decide (but let a mate-in-1 surface first)
        if (rootMoves.length === 1 && depth >= 3) break;
        const now = Date.now();
        const verdict = shouldStop({ elapsedMs: now - t0, softMs: budget.softMs, hardMs: budget.hardMs,
          lastIterMs: now - iterStart, history }, this.params.search.budgetOpts || undefined);
        if (verdict.stop) { this.budgetReason = verdict.reason; break; }
      }
    }

    const elapsed = Date.now() - t0;
    const pv = lastCompleted ? lastCompleted.pv : [best];
    // score, depth and completion must come from the same (completed) iteration:
    // publishing a partial score under an older depth broke score/depth provenance
    const info = lastCompleted;
    // the gap between the best and the second-best root move: a large gap means
    // the decision is clear, a small gap means the position is hard and the
    // choice could flip with a deeper search (audit v3.0.6 §8.2)
    const secondScore = info ? (info.secondScore === -INF ? info.score : info.secondScore) : bestScore;
    const scoreSpread = info ? Math.abs(info.score - secondScore) : 0;
    return {
      move: best,
      score: info ? info.score : bestScore,
      scoreSpread,
      secondScore,
      depth: info ? info.depth : 0,
      nodes: this.nodes,
      seldepth: this.seldepth,
      pv,
      timeMs: elapsed,
      nps: elapsed > 0 ? Math.round((this.nodes * 1000) / elapsed) : 0,
      completed: !!lastCompleted,
      // transactional boundary: what was committed and what was rolled back
      boundary: { committedDepth: info ? info.depth : 0, abortedDepth, rolledBack: abortedDepth > 0, reason: this.budgetReason || (this.stop ? 'stopped' : 'depth'),
        // SUBIT-CPU v0.2 §3.2 termination kinds: a resource limit is not evidence of convergence
        termination: terminationKind(this.budgetReason, this.stop, !!info) },
      // the bound flag of the iteration that produced score/depth: a published
      // score must be exact (SEARCH-INV-002), never a fail-low/fail-high bound
      flag: info ? info.flag : null,
      ttHits: this.tt.hits,
      ttCutoffs: this.tt.cutoffs
    };
  }

  extractPv() {
    const pv = [];
    const maxLen = Math.min(this.pvLength[0], 64);
    for (let i = 0; i < maxLen; i++) pv.push(this.pvTable[i]);
    return pv;
  }

  negamaxRoot(rootMoves, depth, alpha, beta, prevScore, prevBest) {
    const pos = this.pos;
    let bestScore = -INF;
    let secondScore = -INF;
    let bestMove = 0;
    let completed = true;

    const ttEntry = this.useTT ? this.tt.probe(pos.ttKey, depth, alpha, beta, 0) : null;
    const ttMove = ttEntry ? ttEntry.move : 0;
    const orderedCount = this.order.scoreMoves(pos, rootMoves, 0, ttMove, prevBest || 0, {});

    let alphaOrig = alpha;
    for (let i = 0; i < orderedCount; i++) {
      const m = this.order.buffers[0][i];
      pos.pushRep();
      const undo = pos.makeMove(m);
      this.moveAt[0] = m;
      this.nodes++;
      const givesCheck = pos.inCheck();
      const ext = (givesCheck && this.params.search.checkExtension > 0) ? 1 : 0;
      const nextDepth = Math.max(0, depth - 1 + ext);
      let score;
      if (i === 0) {
        score = -this.negamax(pos, nextDepth, -beta, -alpha, 1);
      } else {
        score = -this.negamax(pos, nextDepth, -alpha - 1, -alpha, 1);
        if (score > alpha && !this.stop) {
          score = -this.negamax(pos, nextDepth, -beta, -alpha, 1);
        }
      }
      pos.unmakeMove(undo);
      pos.popRep();

      if (this.stop) { completed = false; break; }
      if (score > bestScore) {
        secondScore = bestScore;
        bestScore = score;
        bestMove = m;
        this.pvTable[0] = m;
        this.pvLength[0] = 1 + this.pvLength[1];
        this.copyPvLine(0);
      } else if (score > secondScore) {
        secondScore = score;
      }
      if (score > alpha) alpha = score;
      if (alpha >= beta) break;
    }

    let flag = TT_EXACT;
    if (completed && bestMove) {
      flag = bestScore <= alphaOrig ? TT_UPPER : bestScore >= beta ? TT_LOWER : TT_EXACT;
      if (this.useTT) this.tt.store(pos.ttKey, depth, bestScore, flag, bestMove, 0);
    }
    return { move: bestMove, score: bestScore, secondScore, completed, flag };
  }

  copyPvLine(ply) {
    const len = Math.min(this.pvLength[ply + 1], 63);
    const src = (ply + 1) * 64;
    const dst = ply * 64 + 1;
    for (let i = 0; i < len; i++) this.pvTable[dst + i] = this.pvTable[src + i];
  }

  negamax(pos, depth, alpha, beta, ply, excluded = 0) {
    if (this.checkStop()) return 0;
    this.pvLength[ply] = 0;
    if (ply > this.seldepth) this.seldepth = ply;

    const inCheck = pos.inCheck();

    // horizon: hand over to quiescence. Terminal states are resolved inside
    // quiescence for the side to move (it always generates check evasions).
    if (depth <= 0 && !inCheck) return this.quiescence(pos, alpha, beta, ply, 0);

    // Draw rules inside the search (AUD-04, AUD-08). Only the automatic draws
    // are terminal: the 75-move rule (FIDE 9.6.2), fivefold repetition (9.6.1)
    // and dead material (FIDE 5.2.2). The 50-move rule (9.3) and threefold
    // repetition (9.2) are claimable, not automatic: the position stays
    // playable and is searched normally. ADR 0020 already made that
    // distinction for Position.status() and the horizon; the search now
    // agrees instead of scoring a claimable draw as a terminal 0 and hiding a
    // still-winnable continuation. The piece cache is lazy, so refresh it
    // before asking a derived question right after makeMove() (AUD-08).
    pos.refreshPieces();
    if (pos.halfmove >= 150) return 0;
    if (ply > 0 && pos.repetitionCount() >= 5) return 0;
    // `phaseMaterial <= 2` covers every position where insufficientMaterial()
    // can be true (K vs K, K+minor vs K, K+B vs K+B on one colour complex),
    // while keeping the full piece-list scan off normal nodes (AUD-08).
    if (pos.phaseMaterial <= 2 && pos.insufficientMaterial()) return 0;

    const pvNode = beta - alpha > 1;
    const alphaOrig = alpha;

    if (this.useTT && ply > 0 && !excluded) {
      const entry = this.tt.probe(pos.ttKey, depth, alpha, beta, ply);
      if (entry) {
        this.tt.hits++;
        // AUD-311-07: count only actual TT cutoffs as cutoffs; partial entries are hits/hints.
        if (!entry.partial) {
          this.tt.cutoffs++;
          return entry.score;
        }
      }
    }

    // Static eval for improving (default-off) and optional RFP/corrHist reuse.
    const rfp = this.params.search.rfp;
    const improvingCfg = this.params.search.improving;
    const corrCfg = this.params.search.corrHist;
    let staticEval = SCORE_NONE;
    let rawStaticEval = SCORE_NONE;
    let corrIdx = -1;
    let improving = false;
    if (!inCheck) {
      const needStatic = !!(improvingCfg && improvingCfg.enabled) || !!(corrCfg && corrCfg.enabled) || !!(rfp && rfp.enabled && !pvNode && depth <= rfp.maxDepth && Math.abs(beta) < MATE_THRESHOLD);
      if (needStatic) {
        rawStaticEval = this.ev.evaluate(pos, depth);
        staticEval = rawStaticEval;
        if (corrCfg && corrCfg.enabled) {
          corrIdx = ((pos.turn * 16384) + (lastPawnHashIndex() & 16383)) | 0;
          const cw = corrCfg.weight ?? 1;
          staticEval = Math.max(-MATE_THRESHOLD, Math.min(MATE_THRESHOLD, Math.round(rawStaticEval + this.corrPawn[corrIdx] * cw / 256)));
        }
      }
      if (improvingCfg && improvingCfg.enabled) {
        this.staticEval[ply] = staticEval;
        improving = ply >= 2 && this.staticEval[ply - 2] !== SCORE_NONE && staticEval > this.staticEval[ply - 2];
      }
      if (rfp && rfp.enabled && !pvNode && depth <= rfp.maxDepth && Math.abs(beta) < MATE_THRESHOLD) {
        const rfpMargin = rfp.margin * depth + ((improvingCfg && improvingCfg.enabled && !improving) ? rfp.margin : 0);
        if (staticEval - rfpMargin >= beta) return staticEval - rfpMargin;
      }
    } else if (improvingCfg && improvingCfg.enabled) {
      this.staticEval[ply] = SCORE_NONE;
    }

    // null move pruning (never a legal chess move — search-only)
    if (this.useNull && !excluded && this.canNull(pos, depth, inCheck, pvNode)) {
      const R = Math.min(this.params.search.nullMove.maxReduction,
        this.params.search.nullMove.reduction + Math.floor(depth / 6));
      const undo = pos.makeNullMove();
      this.moveAt[ply] = 0;
      const score = -this.negamax(pos, depth - R, -beta, -beta + 1, ply + 1);
      pos.unmakeNullMove(undo);
      if (this.stop) return 0;
      if (score >= beta) return beta;
    }

    const us = pos.turn;
    const them = opposite(us);

    // ProbCut (audit v3.0.19): default-off shallow verification for likely winning captures.
    const pc = this.params.search.probCut;
    if (!excluded && pc && pc.enabled && !pvNode && !inCheck && depth >= (pc.depth || 5) && Math.abs(beta) < MATE_THRESHOLD) {
      let pcStatic = staticEval;
      if (pcStatic === SCORE_NONE) pcStatic = this.ev.evaluate(pos, depth);
      const pcBeta = beta + (pc.margin || 100);
      if (pcStatic >= pcBeta - 200) {
        const caps = pos.generateMoves(true);
        for (let i = 0; i < caps.length; i++) {
          const m = caps[i];
          if ((MOVE_FLAGS(m) & FLAG_PROMO)) continue;
          if (see(pos, m) < (pc.seeMargin || 0)) continue;
          pos.pushRep();
          const undo = pos.makeMove(m);
          this.moveAt[ply] = m;
          if (pos.isAttacked(pos.kingSq[us], them)) { pos.unmakeMove(undo); pos.popRep(); continue; }
          this.nodes++;
          let score = -this.quiescence(pos, -pcBeta, -pcBeta + 1, ply + 1, 0);
          if (score >= pcBeta) {
            score = -this.negamax(pos, depth - 4, -pcBeta, -pcBeta + 1, ply + 1);
          }
          pos.unmakeMove(undo);
          pos.popRep();
          if (this.stop) return 0;
          if (score >= pcBeta) {
            if (this.useTT) this.tt.store(pos.ttKey, depth, score, TT_LOWER, m, ply);
            return score;
          }
        }
      }
    }

    const ttMv = excluded ? 0 : this.ttMoveFor(pos, depth);
    const seCfg = this.params.search.singular;
    let singularExtMove = 0;
    if (!excluded && seCfg && seCfg.enabled && ttMv && !inCheck && depth >= (seCfg.minDepth || 6) && depth <= (seCfg.maxDepth || 32) && Math.abs(alpha) < MATE_THRESHOLD && Math.abs(beta) < MATE_THRESHOLD) {
      const tti = this.tt.probeInfo(pos.ttKey, ply);
      if (tti && tti.move === ttMv && tti.depth >= depth - 3 && (tti.flag === TT_LOWER || tti.flag === TT_EXACT) && Math.abs(tti.score) < MATE_THRESHOLD) {
        const sBeta = tti.score - (seCfg.margin || 2) * depth;
        const sDepth = Math.max(0, Math.floor((depth - 1) / 2));
        const sScore = this.negamax(pos, sDepth, sBeta - 1, sBeta, ply, ttMv);
        this.order.prevMove = ply > 0 ? this.moveAt[ply - 1] : 0;
        this.order.prev2Move = ply > 1 ? this.moveAt[ply - 2] : 0;
        if (!this.stop && sScore < sBeta) singularExtMove = ttMv;
      }
    }
    const iir = this.params.search.iir;
    if (!excluded && iir && iir.enabled && !ttMv && depth >= iir.minDepth && !inCheck) depth -= 1;
    this.order.prevMove = ply > 0 ? this.moveAt[ply - 1] : 0;
    this.order.prev2Move = ply > 1 ? this.moveAt[ply - 2] : 0;
    const prevMoveHere = this.order.prevMove;
    const prev2MoveHere = this.order.prev2Move;

    let bestScore = -INF;
    let bestMove = 0;
    let legal = 0;
    let pruned = 0;
    const lmr = this.params.search.lmr;
    const futility = this.params.search.futility;
    const lmp = this.params.search.lmp;
    const seeP = this.params.search.seePrune;
    const malus = this.params.search.historyMalus;
    const tried = malus && malus.enabled ? [] : null;
    let ttMoveTried = 0;

    // TT-move-before-movegen (audit v3.0.19): probe hash move first; on cutoff skip generation.
    if (ttMv && (!excluded || ttMv !== excluded) && pos.isPseudoLegalTTMove(ttMv)) {
      const flags0 = MOVE_FLAGS(ttMv);
      const isQuiet0 = !(flags0 & (FLAG_CAPTURE | FLAG_PROMO)) && pos.board[MOVE_TO(ttMv)] === 0;
      pos.pushRep();
      const undo0 = pos.makeMove(ttMv);
      this.moveAt[ply] = ttMv;
      if (pos.isAttacked(pos.kingSq[us], them)) {
        pos.unmakeMove(undo0);
        pos.popRep();
      } else {
        const givesCheck0 = pos.inCheck();
        let ext0 = (givesCheck0 && this.params.search.checkExtension > 0 && ply < 8) ? 1 : 0;
        if (!ext0 && singularExtMove === ttMv) ext0 = Math.max(ext0, this.params.search.singular.ext || 1);
        if (!ext0 && isQuiet0 && !inCheck) {
          const qte = this.params.search.quietThreatExtension;
          if (qte?.enabled && ply <= (qte.maxPly ?? 2)) {
            const threat = maxAttackedVictim(pos, MOVE_TO(ttMv), pos.board[MOVE_TO(ttMv)] & 7, us);
            if (threat >= (qte.minVictim ?? 900)) ext0 = 1;
          }
        }
        if (!ext0 && this.params.search.structExtension.enabled && ply < this.params.search.structExtension.maxPly) {
          const to0 = MOVE_TO(ttMv);
          if (pieceType(pos.board[to0]) === PAWN && rankOf(to0) === (us === WHITE ? 1 : 6)) ext0 = 1;
        }
        legal = 1;
        this.nodes++;
        ttMoveTried = ttMv;
        const nextDepth0 = Math.max(0, depth - 1 + ext0);
        const score0 = -this.negamax(pos, nextDepth0, -beta, -alpha, ply + 1);
        pos.unmakeMove(undo0);
        pos.popRep();
        if (this.stop) return 0;
        bestScore = score0;
        bestMove = ttMv;
        if (score0 > alpha) {
          alpha = score0;
          this.pvTable[ply * 64] = ttMv;
          this.copyPvLine(ply);
          this.pvLength[ply] = this.pvLength[ply + 1] + 1;
        }
        if (alpha >= beta) {
          if (isQuiet0) {
            this.order.addKiller(ply, ttMv);
            if (this.params.search.countermove && this.params.search.countermove.enabled) { this.order.prevMove = prevMoveHere; this.order.addCounter(ttMv); }
            this.order.addHistory(pos, ttMv, depth);
            if (this.params.search.contHist && this.params.search.contHist.enabled) this.order.addContHistory(pos, prevMoveHere, ttMv, depth);
            if (this.params.search.cont2Hist && this.params.search.cont2Hist.enabled) this.order.addCont2History(pos, prev2MoveHere, ttMv, depth);
            if (tried) for (const q of tried) {
              this.order.addHistory(pos, q, -depth);
              if (this.params.search.contHist && this.params.search.contHist.enabled) this.order.addContHistory(pos, prevMoveHere, q, -depth);
              if (this.params.search.cont2Hist && this.params.search.cont2Hist.enabled) this.order.addCont2History(pos, prev2MoveHere, q, -depth);
            }
          } else if (this.params.search.captureHist && this.params.search.captureHist.enabled && (flags0 & (FLAG_CAPTURE | FLAG_EP))) {
            this.order.addCaptureHistory(pos, ttMv, depth);
          }
          if (this.useTT && !excluded) this.tt.store(pos.ttKey, depth, bestScore, TT_LOWER, bestMove, ply);
          return bestScore;
        }
        if (tried) tried.push(ttMv);
      }
    }

    const moves = pos.generateMoves(false);
    if (ttMoveTried) {
      let found = false;
      for (let i = 0; i < moves.length; i++) { if (moves[i] === ttMoveTried) { found = true; break; } }
      if (!found) {
        // Guard false positive: discard probe result and fall back to normal search.
        ttMoveTried = 0;
        bestScore = -INF;
        bestMove = 0;
        legal = 0;
        alpha = alphaOrig;
        this.pvLength[ply] = 0;
        if (tried) tried.length = 0;
      }
    }
    const orderedCount = this.order.scoreMoves(pos, moves, ply, ttMv, 0, {});
    const buf = this.order.buffers[ply];

    for (let i = 0; i < orderedCount; i++) {
      const m = buf[i];
      if (m === ttMoveTried) continue;
      if (excluded && m === excluded) continue;
      const flags = MOVE_FLAGS(m);
      const isQuiet = !(flags & (FLAG_CAPTURE | FLAG_PROMO)) && pos.board[MOVE_TO(m)] === 0;

      // SEE pruning (controlled approximation, off by default): a capture that loses more than margin*depth
      // by static exchange is skipped at shallow depth in non-PV nodes, after one move has been searched.
      if (seeP && seeP.enabled && depth <= seeP.maxDepth && !pvNode && !inCheck && legal > 0 &&
          (flags & (FLAG_CAPTURE | FLAG_EP)) && !(flags & FLAG_PROMO) && see(pos, m) < -seeP.margin * depth) {
        pruned++;
        continue;
      }

      pos.pushRep();
      const undo = pos.makeMove(m);
      this.moveAt[ply] = m;

      // UCA-INV-003: legality is decided by the rules here, not by the ordering
      if (pos.isAttacked(pos.kingSq[us], them)) {
        pos.unmakeMove(undo);
        pos.popRep();
        continue;
      }

      const givesCheck = pos.inCheck();

      // Futility pruning at the frontier (controlled, never at the PV). It runs
      // after the move is made, because a quiet move that gives check must
      // survive the frontier: a quiet mate in one is exactly the move that
      // `isQuiet` cannot rule out (audit v3.0.6 §4.4).
      if (this.useFutility && futility.enabled && depth <= futility.maxDepth &&
          !pvNode && isQuiet && !inCheck && !givesCheck && bestScore > -INF) {
        const futMargin = futility.margin + ((improvingCfg && improvingCfg.enabled && !improving) ? futility.margin : 0);
        if (this.futile(pos, alpha, futMargin, depth)) {
          pruned++;
          pos.unmakeMove(undo);
          pos.popRep();
          continue;
        }
      }

      // Late move pruning: at shallow depth in a non-PV node the late quiet moves are skipped (controlled approximation).
      const lmpLimit = lmp ? (lmp.base + depth * depth - ((improvingCfg && improvingCfg.enabled && !improving) ? depth : 0)) : 0;
      if (lmp && lmp.enabled && depth <= lmp.maxDepth && !pvNode && isQuiet && !inCheck && !givesCheck &&
          bestScore > -INF && legal >= lmpLimit) {
        pruned++;
        pos.unmakeMove(undo);
        pos.popRep();
        continue;
      }

      legal++;
      this.nodes++;

      let score;
      let reduction = 0;
      if (this.useLMR && lmr.enabled && depth >= lmr.minDepth && i >= lmr.minMoveIndex &&
          isQuiet && !inCheck && !givesCheck) {
        let threatExempt = false;
        const threatMin = lmr.threatExemptMinVictim || 0;
        if (threatMin > 0) {
          const threat = maxAttackedVictim(pos, MOVE_TO(m), pos.board[MOVE_TO(m)] & 7, us);
          threatExempt = threat >= threatMin;
        }
        if (!threatExempt) {
          if (this.params.search.lmrLog && this.params.search.lmrLog.enabled) {
            reduction = this.lmrTable[Math.min(depth, 63) * 256 + Math.min(i + 1, 255)];
            if (pvNode) reduction -= 1;
            if (improvingCfg && improvingCfg.enabled && !improving) reduction += 1;
            if (reduction < 1) reduction = 1;
          } else {
            reduction = lmr.reduction || 1;
            if (i >= (lmr.extraMoveIndex || 6)) reduction += (lmr.extraReduction ?? 1);
            if (reduction > (lmr.maxReduction || 3)) reduction = lmr.maxReduction || 3;
            if (improvingCfg && improvingCfg.enabled && !improving && !pvNode) reduction += 1;
          }
          if (depth - reduction < 1) reduction = depth - 1;
        }
      }

      let ext = (givesCheck && this.params.search.checkExtension > 0 && ply < 8) ? 1 : 0;
      if (!ext && singularExtMove && m === singularExtMove) ext = Math.max(ext, seCfg.ext || 1);
      if (!ext && isQuiet && !inCheck) {
        const qte = this.params.search.quietThreatExtension;
        if (qte?.enabled && ply <= (qte.maxPly ?? 2)) {
          const threat = maxAttackedVictim(pos, MOVE_TO(m), pos.board[MOVE_TO(m)] & 7, us);
          if (threat >= (qte.minVictim ?? 900)) ext = 1;
        }
      }
      // SEARCH-14 (doc 05 §16.3): a pawn reaching the 7th rank changes the critical
      // structure (promotion threat); extended once, bounded by ply, off by default.
      if (!ext && this.params.search.structExtension.enabled && ply < this.params.search.structExtension.maxPly) {
        const to = MOVE_TO(m);
        if (pieceType(pos.board[to]) === PAWN && rankOf(to) === (us === WHITE ? 1 : 6)) ext = 1;
      }
      const nextDepth = Math.max(0, depth - 1 - reduction + ext);

      if (legal === 1) {
        score = -this.negamax(pos, nextDepth, -beta, -alpha, ply + 1);
      } else {
        score = -this.negamax(pos, nextDepth, -alpha - 1, -alpha, ply + 1);
        if (score > alpha && !this.stop) {
          // the null-window (and possibly reduced) search failed high: verify
          // at full depth with the full window. Searching `depth - 1` here
          // would replace a deeper, extended result with a shallower one.
          const fullDepth = depth - 1 + ext;
          score = -this.negamax(pos, Math.max(nextDepth, fullDepth), -beta, -alpha, ply + 1);
        }
      }
      pos.unmakeMove(undo);
      pos.popRep();

      if (this.stop) return 0;
      if (tried && isQuiet && score < beta) tried.push(m);

      if (score > bestScore) {
        bestScore = score;
        bestMove = m;
        if (score > alpha) {
          alpha = score;
          this.pvTable[ply * 64] = m;
          this.pvLength[ply] = 1 + this.pvLength[ply + 1];
          this.copyPvLine(ply);
        }
      }
      if (alpha >= beta) {
        if (isQuiet) {
          this.order.addKiller(ply, m);
          if (this.params.search.countermove && this.params.search.countermove.enabled) { this.order.prevMove = prevMoveHere; this.order.addCounter(m); }
          this.order.addHistory(pos, m, depth);
          if (this.params.search.contHist && this.params.search.contHist.enabled) this.order.addContHistory(pos, prevMoveHere, m, depth);
          if (this.params.search.cont2Hist && this.params.search.cont2Hist.enabled) this.order.addCont2History(pos, prev2MoveHere, m, depth);
          if (tried) for (const q of tried) {
            this.order.addHistory(pos, q, -depth);
            if (this.params.search.contHist && this.params.search.contHist.enabled) this.order.addContHistory(pos, prevMoveHere, q, -depth);
            if (this.params.search.cont2Hist && this.params.search.cont2Hist.enabled) this.order.addCont2History(pos, prev2MoveHere, q, -depth);
          }
        } else if (this.params.search.captureHist && this.params.search.captureHist.enabled && (flags & (FLAG_CAPTURE | FLAG_EP))) {
          this.order.addCaptureHistory(pos, m, depth);
        }
        if (this.useTT && !excluded) this.tt.store(pos.ttKey, depth, bestScore, TT_LOWER, m, ply);
        return bestScore;
      }
    }

    if (legal === 0) {
      // A node where every quiet move was futility-pruned was never searched:
      // it is not stalemate, and reporting 0 here hides mates and wins. Fall
      // back to the static evaluation (doc 05 §futility).
      if (pruned > 0) return this.ev.evaluate(pos, depth);
      return inCheck ? -MATE + ply : 0;
    }

    if (corrCfg && corrCfg.enabled && corrIdx >= 0 && rawStaticEval !== SCORE_NONE && Math.abs(bestScore) < MATE_THRESHOLD) {
      const flagCorr = bestScore <= alphaOrig ? TT_UPPER : TT_EXACT;
      if (flagCorr === TT_EXACT || (flagCorr === TT_LOWER && bestScore > staticEval) || (flagCorr === TT_UPPER && bestScore < staticEval)) {
        const max = corrCfg.max || 256;
        const err = Math.max(-32, Math.min(32, (bestScore - rawStaticEval)));
        const cur = this.corrPawn[corrIdx];
        this.corrPawn[corrIdx] = Math.max(-max, Math.min(max, (cur + err - Math.trunc(cur * Math.abs(err) / max)) | 0));
      }
    }
    if (this.useTT && !excluded) {
      const flag = bestScore <= alphaOrig ? TT_UPPER : TT_EXACT;
      this.tt.store(pos.ttKey, depth, bestScore, flag, bestMove, ply);
    }
    return bestScore;
  }

  /** Transposition-table move for the current node (ordering hint only). */
  ttMoveFor(pos, depth) {
    if (!this.useTT) return 0;
    const idx = (pos.ttKey % this.tt.size) | 0;
    if (this.tt.keys[idx] !== pos.ttKey) return 0;
    // the same age rule as probe(): a stale hint would reorder the tree and
    // change the score even when the entry's bound is rejected (AUD-01)
    if (this.tt.generation - this.tt.age[idx] > this.tt.maxAge) return 0;
    return this.tt.depths[idx] >= depth ? this.tt.moves[idx] : 0;
  }

  /**
   * Frontier futility predicate. Called AFTER the move was made, so `pos.turn` is
   * the opponent and the static evaluation is from THEIR point of view. The
   * test compares the mover's score with the mover's alpha, hence the sign:
   * v3.0.6-3.0.8 compared the opponent's score with alpha and therefore pruned
   * the best quiet moves (nofut beat base 51-3-6 at 100 ms/move, +338 Elo).
   */
  futile(pos, alpha, margin, depth) {
    const moverScore = -this.ev.evaluate(pos, depth);
    return moverScore + margin <= alpha;
  }

  canNull(pos, depth, inCheck, pvNode) {
    const cfg = this.params.search.nullMove;
    if (!cfg.enabled) return false;
    if (pvNode) return false;
    if (inCheck) return false;
    if (depth < cfg.minDepth) return false;
    // no null move in a position with only pawns and a king (zugzwang risk)
    let hasPiece = false;
    for (let color = 0; color < 2; color++) {
      for (let i = 0; i < pos.listCnt[color]; i++) {
        const t = pieceType(pos.board[pos.listSq[color][i]]);
        if (t !== PAWN && t !== KING) { hasPiece = true; break; }
      }
      if (hasPiece) break;
    }
    return hasPiece;
  }

  /**
   * Horizon fallback for a node still in check at the qsearch cap (AUD-02).
   * A static score of the checked position is not a legal outcome, and -INF
   * would fabricate a loss (the v3.0.0 defect). Resolve the check by one legal
   * evasion and score the resulting position statically; no evasion is mate.
   * No recursion: the cap stays a cap.
   */
  staticCheckEvasion(pos, moves, ply) {
    const us = pos.turn;
    const them = opposite(us);
    let best = -INF;
    let legal = 0;
    for (const m of moves) {
      pos.pushRep();
      const undo = pos.makeMove(m);
      if (pos.isAttacked(pos.kingSq[us], them)) {
        pos.unmakeMove(undo);
        pos.popRep();
        continue;
      }
      legal++;
      const score = -this.ev.evaluate(pos, 0);
      pos.unmakeMove(undo);
      pos.popRep();
      if (score > best) best = score;
    }
    return legal === 0 ? -MATE + ply : best;
  }

  quiescence(pos, alpha, beta, ply, qdepth) {
    if (this.checkStop()) return 0;
    if (ply > this.seldepth) this.seldepth = ply;

    // Automatic draws are terminal whatever the depth: the 75-move rule and
    // fivefold repetition (FIDE 9.6) end the game, and dead material (FIDE
    // 5.2.2) ends it as well. The horizon must score 0 instead of evaluating
    // a position that the rule authority already declares finished (AUD-08).
    // Refresh the lazy piece cache before the derived material query.
    pos.refreshPieces();
    if (pos.halfmove >= 150) return 0;
    if (ply > 0 && pos.repetitionCount() >= 5) return 0;
    if (pos.phaseMaterial <= 2 && pos.insufficientMaterial()) return 0;

    const inCheck = pos.inCheck();
    let best;
    let moves;

    if (inCheck) {
      moves = pos.generateMoves(false);
      // No stand-pat in check (AUD-01): a static score is not a legal move, so
      // it cannot produce a beta cutoff. -INF lets the first *searched*
      // evasion set the real bound; a node where every evasion is bad cannot
      // be declared good just because the checked position scores well.
      best = -INF;
    } else {
      const stand = this.ev.evaluate(pos, 0);
      if (stand >= beta) return stand;
      if (stand > alpha) alpha = stand;
      best = stand;
      moves = pos.generateMoves(true);
      // Stalemate at the horizon, at any qdepth (AUD-03). A quiet position
      // without captures is not evidence of a legal move, and a static score
      // would report a won game as drawn (or the reverse). The probe runs only
      // when no capture was generated, so the common tactical path pays nothing.
      if (moves.length === 0 && this.qStalemate &&
          !this.hasLegalMove(pos)) return 0;
    }

    // The cap. Not in check, `best` already carries the stand-pat value. In
    // check it is -INF: returning it fabricates a loss, and returning a static
    // score of an unresolved check is the AUD-02 defect. Resolve one legal
    // evasion statically instead.
    if (qdepth > 8) return inCheck ? this.staticCheckEvasion(pos, moves, ply) : best;

    const us = pos.turn;
    const them = opposite(us);
    this.order.prevMove = 0;
    this.order.prev2Move = 0;
    const orderedCount = this.order.scoreMoves(pos, moves, ply, 0, 0, {});
    const buf = this.order.buffers[ply];
    let legal = 0;

    for (let i = 0; i < orderedCount; i++) {
      const m = buf[i];
      const flags = MOVE_FLAGS(m);
      if (!inCheck) {
        if (!(flags & FLAG_CAPTURE) && !(flags & FLAG_PROMO)) continue;
        // bad captures are skipped in qsearch; promos still searched
        const seeCfg = this.params.search.see;
        const seePrune = seeCfg ? seeCfg.qsearchPrune !== false : true;
        if (seePrune && (flags & (FLAG_CAPTURE | FLAG_EP)) && !(flags & FLAG_PROMO) && seeSign(pos, m) < 0) continue;
        // delta pruning: even winning the victim cannot lift alpha. Skip near mate windows: a capture that
        // delivers mate must not be pruned because its material delta understates the true score.
        const victim = pos.board[MOVE_TO(m)];
        const victimValue = (flags & FLAG_EP) ? MATERIAL[PAWN] : (victim ? MATERIAL[pieceType(victim)] : 0);
        if (alpha < MATE_THRESHOLD && best + victimValue + 200 < alpha && !(flags & FLAG_PROMO)) continue;
        // SEE-lite (v3.0.9 experiment): a capture that gives a more valuable piece for a cheaper one on a
        // defended square loses material; skip it. Cheap, one attack test, no swap list.
        if (this.qSee && !(flags & FLAG_PROMO) && !(flags & FLAG_EP) && victim) {
          const att = MATERIAL[pieceType(pos.board[MOVE_FROM(m)])];
          if (att > victimValue + this.qSee.slack && pieceType(pos.board[MOVE_FROM(m)]) !== KING &&
              pos.isAttacked(MOVE_TO(m), them)) continue;
        }
      }
      pos.pushRep();
      const undo = pos.makeMove(m);
      if (pos.isAttacked(pos.kingSq[us], them)) {
        pos.unmakeMove(undo);
        pos.popRep();
        continue;
      }
      legal++;
      this.nodes++;
      const score = -this.quiescence(pos, -beta, -alpha, ply + 1, qdepth + 1);
      pos.unmakeMove(undo);
      pos.popRep();
      if (this.stop) return best;
      if (score > best) {
        best = score;
        if (score > alpha) alpha = score;
        if (alpha >= beta) break;
      }
    }

    // Quiet checks at the first horizon level (audit A1). A captures-only
    // qsearch cannot see a sacrifice whose first move is a silent check, i.e.
    // the classic attacking horizon blind spot. Bounded on purpose: one qply,
    // at most maxChecks moves, never while already in check, and still subject
    // to legality, alpha/beta and the qdepth cap. `noqchecks` restores the old
    // behaviour so the change can be A/B'd instead of believed.
    const qc = this.params.search.qsearch;
    if (qc && qc.checks && !inCheck && qdepth === 0 && alpha < beta) {
      const checks = [];
      // Cheap geometric prefilter: only moves touching a ray or a knight jump
      // from the enemy king can be a direct check, and only moves that vacate
      // one of those squares can be a discovered check. Everything else is
      // skipped before make/unmake. The full legality test remains below.
      const targets = CHECK_TARGETS[pos.kingSq[them]];
      for (const m of pos.generateMoves(false)) {
        const flags = MOVE_FLAGS(m);
        if (flags & (FLAG_CAPTURE | FLAG_EP | FLAG_PROMO)) continue;
        const from = MOVE_FROM(m), to = MOVE_TO(m);
        // AUD-311-09: castling moves the rook; a discovered rook check can occur
        // even when the king's from/to squares are not in CHECK_TARGETS.
        if (!targets[from] && !targets[to] && !(flags & FLAG_CASTLE)) continue;
        const undo = pos.makeMove(m);
        const givesCheck = pos.isAttacked(pos.kingSq[them], us);
        pos.unmakeMove(undo);
        if (givesCheck) checks.push(m);
      }
      const checkCount = Math.min(qc.maxChecks,
        checks.length ? (this.order.prevMove = 0, this.order.prev2Move = 0, this.order.scoreMoves(pos, checks, ply, 0, 0, {})) : 0);
      const checkBuf = this.order.buffers[ply];
      for (let i = 0; i < checkCount; i++) {
        const m = checkBuf[i];
        pos.pushRep();
        const undo = pos.makeMove(m);
        if (pos.isAttacked(pos.kingSq[us], them)) {
          pos.unmakeMove(undo);
          pos.popRep();
          continue;
        }
        legal++;
        this.nodes++;
        const score = -this.quiescence(pos, -beta, -alpha, ply + 1, qdepth + 1);
        pos.unmakeMove(undo);
        pos.popRep();
        if (this.stop) return best;
        if (score > best) {
          best = score;
          if (score > alpha) alpha = score;
          if (alpha >= beta) break;
        }
      }
    }
    if (legal === 0 && inCheck) return -MATE + ply;
    return best;
  }
}

/** SUBIT-CPU v0.2 §3.2: why an iterative computation stopped. Only TARGET_REACHED and STABILITY are claims about the result. */
export function terminationKind(reason, stopped, hasResult) {
  if (!hasResult) return 'INCOMPLETE';
  if (reason === 'mate found') return 'TARGET_REACHED';
  if (reason && reason.startsWith('low value of more computation')) return 'STABILITY';
  if (stopped || reason === 'hard cap' || reason === 'next iteration cannot finish') return 'RESOURCE_LIMIT';
  return 'ITERATION_LIMIT';
}

/** Search budget from complexity and uncertainty (doc 05 §17.1). */
export function searchBudget({ complexity = 0.5, uncertainty = 0.3, timeRemaining = 1 }) {
  // Both inputs must *increase* effort. The old formula put uncertainty in a
  // divisor (`clock / budget`), so an uncertain position received less time.
  const c = Math.min(1, Math.max(0, complexity));
  const u = Math.min(1, Math.max(0, uncertainty));
  return Math.max(1, Math.round(1 + c * 2 + u * 3)) * Math.max(1, timeRemaining);
}
