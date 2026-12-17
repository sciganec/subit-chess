/**
 * Built-in opening book: a small repertoire of mainstream lines (SAN), compiled at first use into
 * position -> { move: weight } through the engine's own move generator. No external data.
 *
 * A line is a position-independent move list from the start position; every prefix of it becomes
 * a book position, and the weight of a move is the number of lines that play it there, so moves
 * shared by many lines are chosen more often. Identity of a position is board + side to move +
 * castling rights (+ en passant only when a capture is legal), so transpositions between lines are found.
 *
 * Quality control: every move of the first version was searched (depth 6, re-checked at depth 8); lines are cut
 * before any move that the engine's own search rates more than 60 cp below its best move at depth 8 (23 of 672
 * moves; five lines vanished, e.g. the Alapin and the Caro-Kann). So the book is the engine's opinion, not theory.
 *
 * The book is advice, never authority: it only proposes a move that the core confirms is legal,
 * it is off unless asked for (UCI OwnBook / Engine.bookMove), and it stops after `maxPly`.
 */
import { Position, moveToSan, moveToUci, MOVE_FLAGS, FLAG_EP } from './core.mjs';

export const BOOK_LINES = [
  'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3',
  'e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4',
  'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Nxe4',
  'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6 O-O O-O Re1 a6',
  'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5',
  'e4 e5 Nf3 Nc6 Bc4 Nf6 d3 Be7 O-O O-O Re1 d6 c3 a6',
  'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6 Nxc6 bxc6 e5 Qe7 Qe2 Nd5 c4 Ba6',
  'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Bc5 Be3 Qf6 c3 Nge7 Bc4 Ne5',
  'e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4 d4 d5 Bd3 Nc6 O-O Be7 c4 Nb4',
  'e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4 d4 d5 Bd3 Bd6 O-O O-O c4 c6',
  'e4 e5 Nf3 d6 d4 Nf6 Nc3 Nbd7 Bc4 Be7 O-O O-O Qe2 c6',
  'e4 e5 Nf3 Nc6 Nc3 Nf6 Bb5 Bb4 O-O O-O d3 d6 Bg5 Bxc3 bxc3 Qe7 Re1 Nd8',
  'e4 e5 Nf3 Nc6 Nc3 Nf6 d4 exd4 Nxd4 Bb4 Nxc6 bxc6 Bd3 d5 exd5 cxd5',
  'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3 e5 Nb3 Be6 f3 Be7',
  'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Bg5 e6',
  'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5 Ndb5 d6 Bg5 a6 Na3 b5 Nd5 Be7',
  'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3',
  'e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nc6 Nc3 Qc7 Be3 a6 Qd2 Nf6 O-O-O Bb4',
  'e4 c5 Nf3 e6 d4 cxd4 Nxd4',
  'e4 c5 Nc3 Nc6 g3 g6 Bg2 Bg7 d3 d6 Be3 e6 Qd2 Nge7',
  'e4 c5 Nf3 Nc6 Bb5 g6 Bxc6 dxc6 d3 Bg7 h3 Qd6 Nbd2 Nf6',
  'e4 e6 d4 d5 Nc3 Bb4 e5 c5 a3 Bxc3+ bxc3 Ne7 Qg4 Qc7 Qxg7 Rg8 Qxh7 cxd4',
  'e4 e6 d4 d5 Nc3 Nf6 Bg5 Be7 e5 Nfd7 Bxe7 Qxe7',
  'e4 e6 d4 d5 Nd2 Nf6 e5 Nfd7 Bd3 c5 c3 Nc6 Ne2 cxd4 cxd4 f6',
  'e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3 Qb6 a3 Nh6 b4 cxd4',
  'e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6 Nf3',
  'e4 d6 d4 Nf6 Nc3 g6 Nf3 Bg7 Be2 O-O O-O c6',
  'e4 Nf6 e5 Nd5 d4 d6 Nf3 Bg4 Be2 e6 O-O Be7 c4 Nb6',
  'd4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3 Nbd7 Rc1 c6 Bd3 dxc4 Bxc4 Nd5',
  'd4 d5 c4 e6 Nc3 Nf6 cxd5 exd5 Bg5',
  'd4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4 a4 Bf5 e3 e6 Bxc4 Bb4 O-O Nbd7',
  'd4 d5 c4 c6 Nf3 Nf6 Nc3 e6 e3 Nbd7 Bd3 dxc4 Bxc4 b5 Bd3 a6 e4 c5',
  'd4 d5 c4 dxc4 Nf3 Nf6 e3 e6 Bxc4 c5 O-O a6',
  'd4 Nf6 c4 e6 Nc3 Bb4 e3 O-O Bd3 d5 Nf3 c5 O-O Nc6 a3 Bxc3 bxc3 dxc4 Bxc4 Qc7',
  'd4 Nf6 c4 e6 Nc3 Bb4 Qc2 O-O a3 Bxc3+ Qxc3 b6 Bg5 Bb7 e3 d6 f3 Nbd7',
  'd4 Nf6 c4 e6 Nf3 b6 g3 Ba6 b3 Bb4+ Bd2 Be7 Bg2 c6 Bc3 d5 Ne5 Nfd7',
  'd4 Nf6 c4 e6 g3 d5 Bg2 Be7 Nf3 O-O O-O dxc4 Qc2 a6 Qxc4 b5 Qc2 Bb7',
  'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5 O-O Nc6 d5 Ne7 Ne1 Nd7 Be3 f5',
  'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6',
  'd4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5 e4 Nxc3 bxc3 Bg7 Nf3 c5 Be3 Qa5 Qd2 O-O Rc1 Rd8',
  'd4 Nf6 c4 c5 d5 e6 Nc3 exd5 cxd5 d6 e4 g6 Nf3 Bg7 Be2 O-O O-O Re8',
  'd4 d5 Bf4 Nf6 e3 e6 Nf3 c5 c3 Nc6 Nbd2 Bd6 Bg3 O-O Bd3 b6',
  'd4 Nf6 Bg5 Ne4 Bf4 c5 f3 Qa5+ c3 Nf6 dxc5',
  'c4 e5 Nc3 Nf6 Nf3 Nc6 g3 d5 cxd5 Nxd5 Bg2',
  'c4 c5 Nf3 Nf6 Nc3 Nc6 g3 d5 cxd5 Nxd5 Bg2 Nc7 O-O e5 d3 Be7',
  'c4 Nf6 Nc3 e6 e4 d5 e5 d4 exf6 dxc3',
  'Nf3 d5 g3 Nf6 Bg2 e6 O-O Be7 d3 O-O Nbd2 c5 e4 Nc6',
  'Nf3 Nf6 c4 g6 Nc3 Bg7 e4 d6 d4 O-O Be2 e5 O-O Nc6 d5 Ne7',
  'Nf3 d5 d4 Nf6 c4 e6 Nc3 Be7 Bf4 O-O e3 c5 dxc5 Bxc5',
];

const MAX_PLY = 24;

/** Look up a move by SAN in the legal moves of `pos` (check/mate marks and !? are ignored). */
export function moveFromSan(pos, san) {
  const want = san.replace(/[+#!?]/g, '');
  for (const m of pos.legalMoves()) if (moveToSan(pos, m).replace(/[+#!?]/g, '') === want) return m;
  return 0;
}

// Board, side to move, castling rights, and the en passant square only when a capture there is legal:
// the engine's hash carries the square after every double push, which would split transpositions
// (1.Nf3 d5 2.d4 and 1.d4 d5 2.Nf3 are the same position for book purposes only in the second form).
function keyOf(p) {
  const f = p.fen().split(' ');
  const ep = p.legalMoves().some((m) => MOVE_FLAGS(m) & FLAG_EP) ? f[3] : '-';
  return `${f[0]} ${f[1]} ${f[2]} ${ep}`;
}

/** Compile lines into Map<key, Map<uci, {move, weight}>>. Throws on an illegal or unknown move. */
export function buildBook(lines = BOOK_LINES) {
  const book = new Map();
  lines.forEach((line, n) => {
    const pos = Position.start();
    line.split(/\s+/).forEach((san, i) => {
      const m = moveFromSan(pos, san);
      if (!m) throw new Error(`book line ${n + 1}, ply ${i + 1}: illegal or ambiguous move "${san}" in "${line}"`);
      const k = keyOf(pos);
      let slot = book.get(k); if (!slot) { slot = new Map(); book.set(k, slot); }
      const uci = moveToUci(m);
      const e = slot.get(uci);
      if (e) e.weight++; else slot.set(uci, { uci, weight: 1 });
      pos.makeMove(m);
    });
  });
  return book;
}

export const bookKey = keyOf;

let BOOK = null;
export function openingBook() { return BOOK || (BOOK = buildBook()); }

/**
 * Pick a book move for `pos`, or null. `rnd` is a function returning [0,1) (inject a seeded one for tests);
 * `maxPlyFromStart` caps how deep into the game the book is consulted (pos.ply counts from the loaded FEN,
 * so this only bounds the game length through the position's fullmove number).
 */
export function bookMove(pos, rnd = Math.random, { maxFullmove = MAX_PLY / 2 } = {}) {
  if (pos.fullmove > maxFullmove) return null;
  const slot = openingBook().get(keyOf(pos));
  if (!slot) return null;
  const legal = pos.legalMoves();
  const options = [];
  let total = 0;
  for (const e of slot.values()) {
    const m = legal.find((x) => moveToUci(x) === e.uci);
    if (m) { options.push({ move: m, uci: e.uci, weight: e.weight }); total += e.weight; }
  }
  if (!options.length) return null;
  let r = rnd() * total;
  for (const o of options) { r -= o.weight; if (r < 0) return o; }
  return options[options.length - 1];
}

export function bookStats() {
  const b = openingBook();
  let moves = 0; for (const s of b.values()) moves += s.size;
  return { lines: BOOK_LINES.length, positions: b.size, moves };
}
