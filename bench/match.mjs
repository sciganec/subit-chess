#!/usr/bin/env node
/**
 * Strength harness — controlled self-play between engine configurations
 * (doc 05 §25.1-25.2, doc 07 protocol).
 *
 *   node bench/match.mjs --a base --b nostruct --games 20 --depth 6 --seed 7
 *   node bench/match.mjs --suite bench/fens/openings.epd --a base --b base --games 40
 *   node bench/match.mjs --a base --b plain --sprt --nodes 25000 --elo0 0 --elo1 15
 *   node bench/match.mjs --list
 *
 * Deterministic: fixed depth, fixed node cap, or a fixed clock, plus a fixed
 * seed and alternating colours, so the same command reproduces the same score.
 * `--sprt` stops after a colour-balanced pair once the log-likelihood ratio
 * accepts or rejects the Elo window (Cute Chess trinomial SPRT, α = β = 0.05).
 * Report = W-D-L, score, 95% CI and the mean nodes, plus a per-opening
 * breakdown so a single position cannot decide the result.
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { Engine } from '../src/engine/index.mjs';
import { cloneParams, DEFAULT_PARAMS } from '../src/engine/evaluate.mjs';
import { WHITE } from '../src/engine/core.mjs';

/* ------------------------------------------------------------------ *
 * Configurations (ablations, doc 05 §25.2)
 * ------------------------------------------------------------------ */

export const CONFIGS = {
  // reference: shipped defaults
  base: { label: 'base (shipped defaults)', params: {}, opts: {} },

  // futility depth ablation: 3 prunes far more (3x fewer nodes) but can hide a
  // mate behind a pruned quiet move; used to measure speed-vs-safety
  futil3: {
    label: 'futility at depth 3 (pre-3.0.1 speed)',
    params: { search: { futility: { maxDepth: 3 } } },
    opts: {}
  },

  // doc 05 §25.2 ablations
  nostruct: {
    label: 'A — no structural priority (no-op after Gate 3 kill)',
    params: { search: { ordering: { struct: 0 } } },
    opts: {}
  },
  noctx: {
    label: 'B — no context',
    params: { context: { enabled: false } },
    opts: {}
  },
  nores: {
    label: 'C — no resilience (w_R = 0)',
    params: { w: { R: 0 } },
    opts: {}
  },
  noplans: {
    label: 'D — no plans (no-op in search after Gate 3 kill)',
    params: {},
    opts: { usePlans: false }
  },
  nobudget: {
    label: 'E — no adaptive budget (fixed depth)',
    params: {},
    opts: { useMeta: false }
  },

  // floor: pure alpha-beta + fast eval, no SUBIT layers at all
  plain: {
    label: 'plain — alpha-beta, no meta (struct/context/plan ordering already removed)',
    params: { context: { enabled: false }, search: { ordering: { struct: 0 } } },
    opts: { usePlans: false, useMeta: false }
  },

  // fast-tier eval ablations (each term can be removed to price it)
  eval0: {
    label: 'eval0 — no fast-tier terms, hard mid/endgame switch',
    params: {
      eval: { taper: false, bishopPair: 0, doubled: 0, isolated: 0, passed: null, rookOpen: 0, rookSemiOpen: 0, kingShield: 0 }
    },
    opts: {}
  },
  notaper: {
    label: 'no taper — hard mid/endgame switch',
    params: { eval: { taper: false } },
    opts: {}
  },
  nopawns: {
    label: 'no pawn structure',
    params: { eval: { doubled: 0, isolated: 0, passed: null } },
    opts: {}
  },
  norooks: {
    label: 'no rook-file terms',
    params: { eval: { rookOpen: 0, rookSemiOpen: 0 } },
    opts: {}
  },
  noshield: {
    label: 'no king shield',
    params: { eval: { kingShield: 0 } },
    opts: {}
  },

  // horizon breadth: the audit A1 ablation (quiet checks in qsearch)
  noqchecks: {
    label: 'no quiet checks in qsearch (pre-audit horizon)',
    params: { search: { qsearch: { checks: false } } },
    opts: {}
  },

  // pruning ablations: how much of the nominal depth is real?
  nopruning: {
    label: 'no null-move / LMR / futility',
    params: { search: { nullMove: { enabled: false }, lmr: { enabled: false }, futility: { enabled: false } } },
    opts: {}
  },
  nonull: {
    label: 'no null-move pruning',
    params: { search: { nullMove: { enabled: false } } },
    opts: {}
  },
  nolmr: {
    label: 'no late-move reductions',
    params: { search: { lmr: { enabled: false } } },
    opts: {}
  },
  structext: {
    label: 'structural extension (SEARCH-14): pawn to 7th extends one ply',
    params: { search: { structExtension: { enabled: true } } }, opts: {}
  },
  structeval: {
    label: 'structural SVF-9 evaluation tier at every leaf (OPEN-001 test: do the nine components beat the fast tier?)',
    params: {}, opts: { evalMode: 'structural' }
  },
  structfit: {
    label: 'structural tier with weights fitted to own depth-2 search (bench/fit_svf.mjs)',
    // read lazily: results/*.json is not tracked, and importing this module must not fail on a fresh clone
    get params() { return { w: JSON.parse(readFileSync(new URL('../results/svf_weights.json', import.meta.url), 'utf8')).w }; },
    opts: { evalMode: 'structural' }
  },
  rootstruct: {
    label: 'structural SVF re-selection among near-equal root moves (margin 25 cp, lambda 0.25)',
    params: {}, opts: { rootStruct: { margin: 25, lambda: 0.25, maxCand: 4 } }
  },
  rfp: { label: 'reverse futility (depth<=3, 120cp/ply)', params: { search: { rfp: { enabled: true } } }, opts: {} },
  qsee: { label: 'SEE-lite capture pruning in quiescence', params: { search: { qSee: { enabled: true } } }, opts: {} },
  evterms: { label: 'connected pawns + rook on 7th', params: { eval: { connected: 12, rook7: 20 } }, opts: {} },
  rook7: { label: 'rook on 7th only (20cp)', params: { eval: { rook7: 20 } }, opts: {} },
  lmr2: { label: 'LMR maxReduction 2', params: { search: { lmr: { maxReduction: 2, extraReduction: 1 } } }, opts: {} },
  fut2: { label: 'futility maxDepth 2', params: { search: { futility: { maxDepth: 2 } } }, opts: {} },
  nmmin2: { label: 'null move minDepth 2, reduction 3', params: { search: { nullMove: { minDepth: 2, reduction: 3, maxReduction: 4 } } }, opts: {} },
  old3015: { label: 'pre-v3.0.16 futility/null move', params: { search: { futility: { maxDepth: 1 }, nullMove: { minDepth: 3, reduction: 2, maxReduction: 3 } } }, opts: {} },
  basefixed: { label: 'current defaults, fixed time per move (no adaptive budget)', params: {}, opts: { adaptiveTime: false } },
  old3015fixed: { label: 'pre-v3.0.16 futility/null move, fixed time per move', params: { search: { futility: { maxDepth: 1 }, nullMove: { minDepth: 3, reduction: 2, maxReduction: 3 } } }, opts: { adaptiveTime: false } },
  rfpd5: { label: 'RFP maxDepth 5', params: { search: { rfp: { maxDepth: 5 } } }, opts: {} },
  asp15: { label: 'aspiration window 15', params: { search: { aspiration: { window: 15 } } }, opts: {} },
  futm160: { label: 'futility margin 160', params: { search: { futility: { margin: 160 } } }, opts: {} },
  old8bdc: { label: 'params of 8bdc3f4 (futility 1, null move 3/2/3, aspiration 25)', params: { search: { futility: { maxDepth: 1 }, nullMove: { minDepth: 3, reduction: 2, maxReduction: 3 }, aspiration: { window: 25 } }, eval: { outpost: 0 } }, opts: {} },
  qchk0: { label: 'qsearch quiet checks off', params: { search: { qsearch: { checks: false } } }, opts: {} },
  lmridx2: { label: 'LMR from the 3rd move (minMoveIndex 2)', params: { search: { lmr: { minMoveIndex: 2 } } }, opts: {} },
  lmrdepth2: { label: 'LMR from depth 2', params: { search: { lmr: { minDepth: 2 } } }, opts: {} },
  cmove: { label: 'countermove ordering', params: { search: { countermove: { enabled: true } } }, opts: {} },
  outp: { label: 'knight outpost 20', params: { eval: { outpost: 20 } }, opts: {} },
  kpk: { label: 'exact K+P vs K from the bitbase', params: { eval: { kpk: true } }, opts: {} },
  outp35: { label: 'knight outpost 35', params: { eval: { outpost: 35 } }, opts: {} },
  outp50: { label: 'knight outpost 50', params: { eval: { outpost: 50 } }, opts: {} },
  outpb: { label: 'bishop outpost 20', params: { eval: { outpostBishop: 20 } }, opts: {} },
  pprot: { label: 'protected passer 16', params: { eval: { passedProtected: 16 } }, opts: {} },
  pking: { label: 'king distance to passers 6', params: { eval: { passedKing: 6 } }, opts: {} },
  rfp80: { label: 'RFP margin 80', params: { search: { rfp: { margin: 80 } } }, opts: {} },
  rfp180: { label: 'RFP margin 180', params: { search: { rfp: { margin: 180 } } }, opts: {} },
  seeprune: { label: 'SEE pruning of losing captures (depth<=4, 100cp/ply)', params: { search: { seePrune: { enabled: true } } }, opts: {} },
  kingatk: { label: 'kingAttack 8 (main hook)', params: { eval: { kingAttack: 8 } }, opts: {} },
  nokof: { label: 'kingOpenFile off (main default is 12)', params: { eval: { kingOpenFile: 0 } }, opts: {} },
  omega: { label: 'Ω gate on the stop rule (cyclic/chaotic score trace is not stable)', params: { search: { budgetOpts: { omegaGate: true } } }, opts: {} },
  reserve: { label: 'larger tactical reserve: hard cap 4.5x nominal, 3x allowance, bank ceiling 10', params: { search: { budgetOpts: { hardCap: 4.5, hardFrac: 3.0, maxBank: 10 } } }, opts: {} },
  // v3.1 phase-1 candidates: each audit-v3.0.19 default-off hook switched on alone (first-guess weights, untuned)
  gravity: { label: 'history gravity update', params: { search: { historyGravity: { enabled: true, max: 16384 } } }, opts: {} },
  capthist: { label: 'capture history in move ordering', params: { search: { captureHist: { enabled: true, scale: 1 } } }, opts: {} },
  cont1: { label: '1-ply continuation history', params: { search: { contHist: { enabled: true, scale: 1 } } }, opts: {} },
  cont12: { label: '1+2-ply continuation history', params: { search: { contHist: { enabled: true, scale: 1 }, cont2Hist: { enabled: true, scale: 1 } } }, opts: {} },
  improving: { label: 'improving flag gates pruning/LMR', params: { search: { improving: { enabled: true } } }, opts: {} },
  probcut: { label: 'ProbCut (depth 5, margin 100)', params: { search: { probCut: { enabled: true, depth: 5, margin: 100, seeMargin: 0 } } }, opts: {} },
  singular: { label: 'singular extension', params: { search: { singular: { enabled: true, minDepth: 6, margin: 2, ext: 1, doubleMargin: 16, maxDepth: 32 } } }, opts: {} },
  kdtuned: { label: 'king-danger table, SPSA-tuned scale 0.5065 (5k nodes, 40 iters)', params: { eval: { kingDanger: { enabled: true, scale: 0.5065 } } }, opts: {} },
  kingdanger: { label: 'nonlinear king-danger table (scale 1)', params: { eval: { kingDanger: { enabled: true, scale: 1 } } }, opts: {} },
  hanging: { label: 'hanging-piece penalty 10', params: { eval: { hanging: 10 } }, opts: {} },
  pawnthreat: { label: 'pawn-threat penalty 15', params: { eval: { pawnThreat: 15 } }, opts: {} },
  nmp2: { label: 'null move R=2 (max 3)', params: { search: { nullMove: { reduction: 2, maxReduction: 3 } } }, opts: {} },
  nmpoff: { label: 'null move off', params: { search: { nullMove: { enabled: false } } }, opts: {} },
  nmpd4: { label: 'null move minDepth 4', params: { search: { nullMove: { minDepth: 4 } } }, opts: {} },
  soft45: { label: 'earlier soft stop: softFrac 0.45', params: { search: { budgetOpts: { softFrac: 0.45 } } }, opts: {} },
  soft80: { label: 'later soft stop: softFrac 0.8', params: { search: { budgetOpts: { softFrac: 0.8 } } }, opts: {} },
  stab3: { label: 'stricter stability: minStableIters 3', params: { search: { budgetOpts: { minStableIters: 3 } } }, opts: {} },
  smallres: { label: 'smaller reserve: hard cap 2x nominal, 1.5x allowance', params: { search: { budgetOpts: { hardCap: 2.0, hardFrac: 1.5 } } }, opts: {} },
  texel: { label: 'Texel-tuned weights from self-play (file in TEXEL_FILE)', params: process.env.TEXEL_FILE ? JSON.parse(readFileSync(process.env.TEXEL_FILE, 'utf8')) : {}, opts: {} },
  kzone1: { label: 'king-zone attack units, weight 1', params: { eval: { kingZone: 1 } }, opts: {} },
  kzone05: { label: 'king-zone attack units, weight 0.5', params: { eval: { kingZone: 0.5 } }, opts: {} },
  lmrlog: { label: 'log-table late move reductions', params: { search: { lmrLog: { enabled: true } } }, opts: {} },
  lmp: { label: 'late move pruning (depth<=3, 3+d^2)', params: { search: { lmp: { enabled: true } } }, opts: {} },
  iir: { label: 'internal iterative reduction (no TT move, depth>=4)', params: { search: { iir: { enabled: true } } }, opts: {} },
  malus: { label: 'history malus for quiet moves tried before a quiet cutoff', params: { search: { historyMalus: { enabled: true } } }, opts: {} },
  v311: {
    label: 'v3.0.11 search: no adaptive budget, no reverse futility (everything else equal)',
    params: { search: { rfp: { enabled: false } } },
    opts: { adaptiveTime: false }
  },
  adaptive: {
    label: 'adaptive time budget (SEARCH-15): stable decisions stop early and bank time',
    params: {},
    opts: { adaptiveTime: true }
  },

  planord: {
    label: 'plan-based move ordering ON (pre-3.0.9 default)',
    params: {},
    opts: { planOrdering: true }
  },

  nofut: {
    label: 'no futility pruning (null-move and LMR kept)',
    params: { search: { futility: { enabled: false } } },
    opts: {}
  },

  noasp: {
    label: 'no aspiration windows (full window every iteration)',
    params: { search: { aspiration: { window: 1000000, widen: 1000000, maxWiden: 8 } } },
    opts: {}
  }
};

export const CONFIG_NAMES = Object.keys(CONFIGS);

function resolveConfig(name) {
  // "name@depth" pins the depth for this side, so "base@6 vs base@4" measures
  // how much a ply is worth and lets two configs be compared at equal effort
  const at = String(name).lastIndexOf('@');
  if (at > 0) {
    const base = String(name).slice(0, at);
    const depth = parseInt(String(name).slice(at + 1), 10);
    const cfg = CONFIGS[base];
    if (!cfg) throw new Error(`unknown config "${base}" (known: ${CONFIG_NAMES.join(', ')})`);
    if (!Number.isFinite(depth)) throw new Error(`bad depth in "${name}"`);
    return { cfg, depth };
  }
  const cfg = CONFIGS[name];
  if (!cfg) throw new Error(`unknown config "${name}" (known: ${CONFIG_NAMES.join(', ')})`);
  return { cfg, depth: null };
}

/* ------------------------------------------------------------------ *
 * Openings
 * ------------------------------------------------------------------ */

/** Standard opening positions: quiet, legal, and playable from both sides. */
export const OPENINGS = [
  'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',              // start
  'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1',            // 1.e4
  'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq e6 0 2',          // 1.e4 e5
  'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2',         // 1.e4 e5 2.Nf3
  'r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 3',      // Ruy Lopez
  'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3',      // Italian
  'rnbqkb1r/pp1ppppp/5n2/2p5/2P5/5N2/PP1PPPPP/RNBQKB1R w KQkq - 2 3',      // English
  'rnbqkbnr/pp1ppppp/8/2p5/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2',        // Sicilian
  'rnbqkbnr/ppp1pppp/8/3p4/3P4/8/PPP1PPPP/RNBQKBNR w KQkq - 0 2',          // 1.d4 d5
  'rnbqkb1r/ppp1pppp/5n2/3p4/3P4/2N5/PPP1PPPP/R1BQKBNR w KQkq - 2 3',      // 1.d4 Nf6 2.Nc3 d5
  'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4',      // Italian, 4 moves
  'rnbqkb1r/pp2pppp/5n2/2pp4/3P4/2N5/PPP1PPPP/R1BQKBNR w KQkq - 0 4'       // QGD-like
];

/* ------------------------------------------------------------------ *
 * Match engine
 * ------------------------------------------------------------------ */

const RESULT_VALUE = { white: 1, draw: 0.5, black: 0 };

/** Deterministic Fisher-Yates: the same seed gives the same opening order. */
function shuffle(list, seed) {
  let s = (seed | 0) || 1;
  const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const t = list[i]; list[i] = list[j]; list[j] = t;
  }
  return list;
}

function loadSuite(path) {
  if (!path) return OPENINGS.slice();
  const text = readFileSync(path, 'utf8');
  const out = [];
  for (const raw of text.split('\n')) {
    const line = raw.split(';')[0].trim();
    if (!line || line.startsWith('#')) continue;
    // an .epd record is "fen ..." — take everything up to the first ' bm ' / ' c9 '
    const fen = line.replace(/\s+(bm|c9|id)\s.*$/i, '').trim();
    if (fen.split(' ').length >= 4) out.push(fen);
  }
  return out.length ? out : OPENINGS.slice();
}

function newEngine(cfg) {
  const params = cloneParams(DEFAULT_PARAMS);
  mergeInto(params, cfg.params);
  const engine = new Engine(params, Object.assign({ ttBits: 18 }, cfg.opts));
  return engine;
}

/**
 * Load a game position without losing its repetition history.
 *
 * `Engine.setFEN()` is right for opening a new position: it clears `rep`,
 * `repHi` and `repLimit`. A match, however, is one continuous game. Calling
 * bare `setFEN()` after every move (as the harness did) throws away the stack
 * that `Engine.play()` just carried forward under ADR 0016, so neither engine
 * can see threefold/fivefold and equal positions shuffle to the ply cap. This
 * helper is the harness-side fix: the FEN updates derived state, the copied
 * stack restores the game identity. The rule authority stays `status()`.
 */
export function adoptGamePosition(engine, fen, rep) {
  engine.setFEN(fen);
  if (rep) {
    engine.pos.rep = rep.rep.slice();
    engine.pos.repHi = rep.repHi.slice();
    engine.pos.repLimit = rep.repLimit;
  }
  return engine;
}

export function repetitionState(pos) {
  return { rep: pos.rep.slice(), repHi: pos.repHi.slice(), repLimit: pos.repLimit };
}

/** Deep merge of plain JSON config fragments into a params clone. */
function mergeInto(target, patch) {
  for (const [k, v] of Object.entries(patch || {})) {
    if (v && typeof v === 'object' && !Array.isArray(v) && target[k] && typeof target[k] === 'object') {
      mergeInto(target[k], v);
    } else {
      target[k] = v;
    }
  }
  return target;
}

/** Play one game; `aWhite` decides which config has the white pieces. */
function playGame(cfgA, cfgB, fen, { depthA, depthB, pinA = false, pinB = false, maxPlies, aWhite, timeMs = 0, nodes = 0 }) {
  const engines = {
    white: newEngine(aWhite ? cfgA : cfgB),
    black: newEngine(aWhite ? cfgB : cfgA)
  };
  adoptGamePosition(engines.white, fen, null);
  adoptGamePosition(engines.black, fen, null);

  let totalNodes = 0;
  let maxDepth = 0;
  const plies = [];
  const depthSeen = { white: 0, black: 0 };
  const ms = { white: 0, black: 0 }, mv = { white: 0, black: 0 };

  for (let ply = 0; ply < maxPlies; ply++) {
    const side = engines.white.pos.turn === WHITE ? 'white' : 'black';
    const engine = engines[side];
    const before = engine.fen;
    // The depth belongs to the CONFIG, not to the colour. In odd games A plays
    // Black, so keying this on `side` swapped the two depths and made a depth
    // A/B measure half its games with the labels reversed.
    const sideIsA = aWhite ? side === 'white' : side === 'black';
    const wantDepth = sideIsA ? depthA : depthB;
    // time-limited play: the engine gets a clock instead of a depth, which is how
    // the UI plays and the only fair way to compare two pruning settings
    // "name@N" under --time pins a depth cap next to the clock (measures the cap itself)
    const pinned = ((side === 'white') === aWhite) ? pinA : pinB;
    // A node cap replaces the depth limit unless the config itself pins one
    // (`base@5`). A clock can sit beside either cap.
    const want = {};
    if (nodes) want.nodes = nodes;
    if (timeMs) want.timeMs = timeMs;
    if (pinned || (!nodes && !timeMs)) want.depth = wantDepth;

    let res;
    try {
      res = engine.search(want);
    } catch (err) {
      return { error: `${side} search threw: ${err && err.message}`, plies, nodes: totalNodes, maxDepth };
    }
    if (res.depth > depthSeen[side]) depthSeen[side] = res.depth;
    totalNodes += res.nodes || 0;
    ms[side] += res.timeMs || 0; mv[side]++;
    if (res.depth > maxDepth) maxDepth = res.depth;

    if (!res.move) {
      const st = engine.pos.status();
      return { over: st || { over: true, result: 'draw', reason: 'no legal move' }, plies, nodes: totalNodes, maxDepth, depthSeen };
    }

    const played = engine.play(res.uci);
    if (!played) {
      return { error: `${side} produced an illegal move ${res.uci} from ${before}`, plies, nodes: totalNodes, maxDepth };
    }
    plies.push(played.san || res.uci);

    // Both instances must see the same position *and the same game history*
    // after every move. `play()` preserves the stack on the mover; carry it to
    // the observer too instead of calling bare setFEN() and losing it.
    const now = engine.fen;
    const rep = repetitionState(engine.pos);
    adoptGamePosition(engines.white, now, rep);
    adoptGamePosition(engines.black, now, rep);

    const st = engines.white.pos.status();
    if (st && st.over) return { over: st, plies, nodes: totalNodes, maxDepth, depthSeen, ms, mv };
  }
  return { over: { over: true, result: 'draw', reason: 'max plies' }, plies, nodes: totalNodes, maxDepth, depthSeen, ms, mv };
}


/* ------------------------------------------------------------------ *
 * Reporting
 * ------------------------------------------------------------------ */

function mean(xs) { return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0; }


function median(xs) {
  if (!xs.length) return 0;
  const s = xs.slice().sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}
function stdev(xs) {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) * (b - m), 0) / (xs.length - 1));
}


/** Statistics shared by the aggregate summary and the per-opening breakdown. */
function statsOf(games) {
  const scores = games.map((g) => g.score);
  const m = mean(scores);
  const se = scores.length > 1 ? stdev(scores) / Math.sqrt(scores.length) : 0;
  const ci95 = 1.96 * se;
  // A score interval is not an Elo interval: at p=0.5 a ±0.1 band is already
  // ±70 Elo. Publishing both stops a ±10 pp result being read as a strength win.
  const p = Math.min(0.99, Math.max(0.01, m));
  const eloCi95 = 400 / Math.LN10 * ci95 / (p * (1 - p));
  const wins = games.filter((g) => g.score === 1).length;
  const draws = games.filter((g) => g.score === 0.5).length;
  const losses = games.filter((g) => g.score === 0).length;
  return {
    n: games.length,
    score: m,
    ci95,
    eloCi95,
    wins, draws, losses,
    errors: games.filter((g) => g.error).length,
    avgNodes: mean(games.map((g) => g.nodes || 0)),
    avgPlies: mean(games.map((g) => g.plies ? g.plies.length : 0)),
    // length distribution: a run whose mean length is unknown cannot be compared
    // with the next one, and a cap-bound game measures repetition, not strength
    medianPlies: median(games.map((g) => (g.plies ? g.plies.length : 0))),
    maxPlies: games.reduce((a, g) => Math.max(a, g.plies ? g.plies.length : 0), 0),
    capped: games.filter((g) => g.over && g.over.reason === "max plies").length,
    reasons: games.reduce((acc, g) => {
      const r = (g.over && g.over.reason) || (g.error ? "error" : "unknown");
      acc[r] = (acc[r] || 0) + 1;
      return acc;
    }, {})
  };
}

function bayesEloFromRates(pWin, pLoss) {
  const bayesElo = 200 * Math.log10(pWin / pLoss * (1 - pLoss) / (1 - pWin));
  const drawElo = 200 * Math.log10((1 - pLoss) / pLoss * (1 - pWin) / pWin);
  return { bayesElo, drawElo };
}

function ratesFromBayesElo(bayesElo, drawElo) {
  const pWin = 1 / (1 + 10 ** ((drawElo - bayesElo) / 400));
  const pLoss = 1 / (1 + 10 ** ((drawElo + bayesElo) / 400));
  return { pWin, pLoss, pDraw: 1 - pWin - pLoss };
}

/**
 * Cute Chess trinomial SPRT. A Jeffreys prior (+1/2 on each outcome) keeps a
 * win streak or a draw streak inside the model, so a one-sided result can
 * still cross the bound. H1 means the Elo is at least elo1; H0 means it is
 * at most elo0.
 */
export function sprtStatus(wins, draws, losses, elo0 = 0, elo1 = 15, alpha = 0.05, beta = 0.05) {
  const n = wins + draws + losses;
  const la = Math.log(beta / (1 - alpha));
  const lb = Math.log((1 - beta) / alpha);
  if (n < 2 || !(elo1 > elo0)) return { llr: 0, la, lb, decision: 'CONTINUE', n, elo0, elo1 };
  const w = wins + 0.5, l = losses + 0.5, d = draws + 0.5;
  const count = w + l + d;
  const sample = bayesEloFromRates(w / count, l / count);
  const x = 10 ** (-sample.drawElo / 400);
  const scale = 4 * x / ((1 + x) * (1 + x));
  const p0 = ratesFromBayesElo(elo0 / scale, sample.drawElo);
  const p1 = ratesFromBayesElo(elo1 / scale, sample.drawElo);
  const llr = w * Math.log(p1.pWin / p0.pWin) + l * Math.log(p1.pLoss / p0.pLoss) + d * Math.log(p1.pDraw / p0.pDraw);
  const decision = llr >= lb ? 'H1' : llr <= la ? 'H0' : 'CONTINUE';
  return { llr, la, lb, decision, n, elo0, elo1 };
}

export function summarize(games, side) {
  // The harness header promises a per-opening breakdown. With 12 fixed starts
  // and n=20 one opening can decide the score; without this table that risk is
  // invisible in the report (Gate 1).
  const groups = new Map();
  for (const g of games) {
    const key = g.opener == null ? 0 : g.opener;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(g);
  }
  const byOpening = [...groups.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([opener, gs]) => Object.assign({ opener, fen: gs[0].fen }, statsOf(gs)));
  return Object.assign(statsOf(games), { byOpening, side });
}

/* ------------------------------------------------------------------ *
 * CLI
 * ------------------------------------------------------------------ */

function parseArgs(argv) {
  const out = { games: 20, gamesSet: false, depth: 5, seed: 1, maxPlies: 300, a: 'base', b: 'plain', suite: null, out: null, quiet: false, variety: false, time: 0, nodes: 0, sprt: false, workers: 1, elo0: 0, elo1: 15, alpha: 0.05, beta: 0.05 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const eq = a.indexOf('=');
    const key = eq > 0 ? a.slice(0, eq) : a;
    // a boolean flag must not swallow the next argument (--quiet --out x.js broke here)
    const next = argv[i + 1];
    const val = eq > 0 ? a.slice(eq + 1) : (next !== undefined && !next.startsWith("--") ? argv[++i] : true);
    switch (key) {
      case '--help': case '-h': out.help = true; break;
      case '--list': out.list = true; break;
      case '--a': out.a = val; break;
      case '--b': out.b = val; break;
      case '--workers': out.workers = Math.max(1, parseInt(val, 10) || 1); break;
      case '--games': out.games = parseInt(val, 10); out.gamesSet = true; break;
      case '--depth': out.depth = parseInt(val, 10); break;
      case '--seed': out.seed = parseInt(val, 10); break;
      case '--plies': out.maxPlies = parseInt(val, 10); break;
      case '--suite': out.suite = val; break;
      case '--out': out.out = val; break;
      case '--quiet': out.quiet = true; break;
      case '--variety': out.variety = true; break;
      case '--time': out.time = parseInt(val, 10); break;
      case '--nodes': out.nodes = parseInt(val, 10); break;
      case '--sprt': out.sprt = true; break;
      case '--elo0': out.elo0 = parseFloat(val); break;
      case '--elo1': out.elo1 = parseFloat(val); break;
      case '--alpha': out.alpha = parseFloat(val); break;
      case '--beta': out.beta = parseFloat(val); break;
      default: throw new Error(`unknown argument "${a}"`);
    }
  }
  if (out.sprt && !out.gamesSet) out.games = 1000;
  return out;
}

/** One game of the match by index (deterministic: the same opts and i always give the same game). */
export function makeGameRunner(opts) {
  // opts.cfgA / opts.cfgB: inline {params, opts} configs (used by bench/spsa.mjs); otherwise the named ones
  const a = opts.cfgA ? { cfg: opts.cfgA, depth: null } : resolveConfig(opts.a);
  const b = opts.cfgB ? { cfg: opts.cfgB, depth: null } : resolveConfig(opts.b);
  const depthA = a.depth === null ? opts.depth : a.depth;
  const depthB = b.depth === null ? opts.depth : b.depth;
  const suite = loadSuite(opts.suite);
  if (opts.variety) shuffle(suite, opts.seed);
  return (i) => {
    // Paired scheduling (ELO_ROADMAP Phase 0): games 2k and 2k+1 share one opening
    // with colours swapped, so the pair is the unit of independence and opening
    // bias cancels within the pair. A match of 2N games uses N distinct openings;
    // keep N <= suite.length or (position, colour) pairs repeat deterministically.
    const opener = Math.floor(i / 2) % suite.length;
    const fen = suite[opener];
    const aWhite = i % 2 === 0;                 // colour balance within the pair
    const r = playGame(a.cfg, b.cfg, fen, {
      depthA, depthB, pinA: a.depth !== null, pinB: b.depth !== null, maxPlies: opts.maxPlies, aWhite, timeMs: opts.time, nodes: opts.nodes || 0
    });
    const over = r.over || { result: 'draw' };
    // `over.result` is the winner by name; convert to A's score
    const score = r.error ? 0
      : (over.result === 'draw' || !over.result) ? 0.5
      : ((over.result === 'white') === aWhite ? 1 : 0);
    return Object.assign({}, r, { score, fen, aWhite, opener });
  };
}

/** Folds games in index order; shared by the sequential and the parallel driver so both stop at the same game. */
function makeAccumulator(opts) {
  const games = [];
  let wins = 0, draws = 0, losses = 0, sprt = null, stopped = false;
  const add = (g) => {
    const i = games.length;
    games.push(g);
    if (g.score === 1) wins++; else if (g.score === 0.5) draws++; else losses++;
    if (opts.sprt && (i % 2 === 1)) {
      sprt = sprtStatus(wins, draws, losses, opts.elo0 ?? 0, opts.elo1 ?? 15, opts.alpha ?? 0.05, opts.beta ?? 0.05);
      if ((i + 1) % 20 === 0) console.error(`  [sprt ${opts.a} vs ${opts.b}] ${i + 1} games ${wins}W ${draws}D ${losses}L  LLR ${sprt.llr.toFixed(2)} [${sprt.la.toFixed(2)}, ${sprt.lb.toFixed(2)}]`);
      if (sprt.decision !== 'CONTINUE') stopped = true;
    }
    return stopped;
  };
  const finish = () => {
    const summaryA = summarize(games, 'A');
    if (opts.sprt) {
      summaryA.sprt = sprt || sprtStatus(wins, draws, losses, opts.elo0 ?? 0, opts.elo1 ?? 15, opts.alpha ?? 0.05, opts.beta ?? 0.05);
    }
    // mean thinking time per move of each side: a time policy is only fairly compared
    // against a fixed budget if both spend the same on average (SEARCH-15)
    let msA = 0, mvA = 0, msB = 0, mvB = 0;
    for (const g of games) {
      if (!g.ms) continue;
      const a = g.aWhite ? 'white' : 'black', b = g.aWhite ? 'black' : 'white';
      msA += g.ms[a]; mvA += g.mv[a]; msB += g.ms[b]; mvB += g.mv[b];
    }
    summaryA.msPerMoveA = mvA ? msA / mvA : 0;
    summaryA.msPerMoveB = mvB ? msB / mvB : 0;
    return { configs: { a: opts.a, b: opts.b }, opts, games, summary: { a: summaryA } };
  };
  return { add, finish };
}

export function runMatch(opts) {
  const run = makeGameRunner(opts);
  const acc = makeAccumulator(opts);
  for (let i = 0; i < opts.games; i++) if (acc.add(run(i))) break;
  return acc.finish();
}

/**
 * Same result as runMatch, with games played by `workers` child processes (bench/match_worker.mjs).
 * Games are folded strictly in index order, so the W/D/L, the per-opening table and the SPRT stopping point are
 * identical to a sequential run; only the wall-clock changes. In-flight games past an SPRT stop are discarded.
 */
export async function runMatchParallel(opts, workers) {
  const { fork } = await import('node:child_process');
  const { fileURLToPath } = await import('node:url');
  const workerPath = fileURLToPath(new URL('./match_worker.mjs', import.meta.url));
  const acc = makeAccumulator(opts);
  const done = new Map();
  let nextIssue = 0, nextFold = 0, finished = false;
  const kids = [];
  return new Promise((resolve, reject) => {
    const stopAll = () => { finished = true; for (const k of kids) { try { k.kill(); } catch { /* gone */ } } };
    const pump = () => {
      while (!finished && done.has(nextFold)) {
        const g = done.get(nextFold); done.delete(nextFold); nextFold++;
        if (acc.add(g) || nextFold >= opts.games) { stopAll(); resolve(acc.finish()); return; }
      }
    };
    const issue = (k) => { if (!finished && nextIssue < opts.games) k.send({ i: nextIssue++ }); };
    for (let w = 0; w < Math.max(1, workers); w++) {
      const k = fork(workerPath, [], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
      kids.push(k);
      k.on('message', (m) => { if (m.error) { stopAll(); reject(new Error(m.error)); return; } done.set(m.i, m.game); pump(); issue(k); });
      k.on('error', (e) => { stopAll(); reject(e); });
      k.send({ init: opts });
      issue(k);
    }
  });
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(`Usage: node bench/match.mjs [options]
  --a <name>           engine/config A (default: base)
  --b <name>           engine/config B (default: plain)
  --list               list configs
  --games <n>          games (default: 20; SPRT default: 1000)
  --depth <n>          fixed depth
  --nodes <n>          fixed nodes/move
  --time <ms>          fixed time/move
  --seed <n>           RNG seed
  --plies <n>          max plies (default: 300)
  --suite <file>       openings EPD/FEN suite
  --variety            randomize opening pick
  --workers <n>        parallel workers (deterministic merge)
  --sprt               SPRT stop rule
  --elo0/--elo1        SPRT bounds (default: 0/15)
  --alpha/--beta       SPRT risks (default: 0.05/0.05)
  --out <file>         write JSON result
  --quiet              suppress per-game lines
  --help               show help`);
    return;
  }
  if (opts.list) {
    for (const [name, cfg] of Object.entries(CONFIGS)) console.log(`  ${name.padEnd(10)} ${cfg.label}`);
    return;
  }

  const result = opts.workers > 1 ? await runMatchParallel(opts, opts.workers) : runMatch(opts);
  const s = result.summary.a;
  const label = `${opts.a} vs ${opts.b}`;

  if (!opts.quiet) {
    for (const g of result.games) {
      const tag = g.error ? 'ERROR' : g.over && g.over.result === 'draw' ? 'draw ' : g.score === 1 ? 'A win' : 'B win';
      console.log(`  game ${String(result.games.indexOf(g)).padStart(2)} ${tag.padEnd(5)} ${String(g.over ? g.over.reason : '').padEnd(24)} ${g.plies.length}p ${g.nodes}n  ${g.fen.split(' ').slice(0, 2).join(' ')}`);
      if (g.error) console.log(`        ${g.error}`);
    }
  }

  console.log(`\n${label}`);
  const limit = opts.nodes ? `${opts.nodes} nodes/move` : opts.time ? `${opts.time}ms/move` : `depth ${opts.depth}`;
  const cap = opts.sprt ? `/${opts.games}` : '';
  console.log(`  games   ${s.n}${cap}  (${limit}, seed ${opts.seed}, max ${opts.maxPlies} plies)`);
  console.log(`  score   ${(s.score * 100).toFixed(1)}%  ±${(s.ci95 * 100).toFixed(1)}  (±${Math.round(s.eloCi95)} Elo)  (${s.wins}W ${s.draws}D ${s.losses}L)`);
  if (s.sprt) console.log(`  sprt    LLR=${s.sprt.llr.toFixed(2)} [${s.sprt.la.toFixed(2)}, ${s.sprt.lb.toFixed(2)}] (${s.sprt.elo0}..${s.sprt.elo1}) -> ${s.sprt.decision}`);
  console.log(`  errors  ${s.errors}`);
  console.log(`  nodes   ${Math.round(s.avgNodes)} per game`);
  if (s.msPerMoveA) console.log(`  time    A ${s.msPerMoveA.toFixed(1)} ms/move  B ${s.msPerMoveB.toFixed(1)} ms/move  (A/B ${(s.msPerMoveA / s.msPerMoveB).toFixed(3)})`);
  console.log(`  length  mean ${s.avgPlies.toFixed(0)}  median ${s.medianPlies}  max ${s.maxPlies}  capped ${s.capped}/${s.n}  (${Object.entries(s.reasons).map(([k, v]) => `${k}: ${v}`).join(", ")})`);
  if (s.byOpening.length > 1) {
    console.log('  by opening:');
    for (const b of s.byOpening) {
      console.log(`    #${String(b.opener).padStart(2)}  ${(b.score * 100).toFixed(0)}% ±${(b.ci95 * 100).toFixed(0)}  ${b.wins}W ${b.draws}D ${b.losses}L  ${b.avgPlies.toFixed(0)}p  cap ${b.capped}/${b.n}  ${b.fen.split(' ').slice(0, 2).join(' ')}`);
    }
  }

  if (opts.out) {
    mkdirSync(opts.out.includes('/') ? opts.out.slice(0, opts.out.lastIndexOf('/')) : '.', { recursive: true });
    writeFileSync(opts.out, JSON.stringify(result, null, 2));
    console.log(`  saved   ${opts.out}`);
  }
}

const invoked = typeof process !== 'undefined' && Array.isArray(process.argv) &&
  /match\.mjs$/.test(process.argv[1] || '');
if (invoked) main().catch((e) => { console.error(e); process.exit(1); });
