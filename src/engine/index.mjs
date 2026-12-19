/**
 * SUBIT-CHESS v3.0.0 — unified pipeline entry point
 *
 * Spec basis: docs/theory/31_UNIFIED_COMPUTATIONAL_ARCH PART I §1-9
 *
 *   validator → rule engine → canonical state → legal moves / analyser
 *             → structural graph → relational layer → dynamics
 *             → context → tactics → evaluation → potentiality
 *             → plans → causal → search → memory → meta-control
 *
 * The pipeline is explicit and inspectable: every stage is a real object on
 * `Engine`, and `analyze()` returns the state of every stage at once.
 */

import {
  Position, moveToUci, moveToSan, squareName,
  WHITE, BLACK, pieceType, MATERIAL
} from './core.mjs';
import { Percept } from './percept.mjs';
import { Structure, structuralDelta, criticalityVector } from './structure.mjs';
import { computeContext } from './context.mjs';
import { Evaluation, DEFAULT_PARAMS, SVF_COMPONENTS } from './evaluate.mjs';
import { Searcher, TranspositionTable, MoveOrder, MATE } from './search.mjs';
import { generatePlans, describePlans, pareto } from './plans.mjs';
import { allocateTime, updateBank } from './budget.mjs';
import { bookMove } from './book.mjs';
import { explainDecision } from './explain.mjs';
import { MetaController, complexityOf, uncertaintyOf, riskOf, RISK_NAME } from './meta.mjs';
import { computeProfile, buildCertificate, U_SYM, U_TYPES } from './uncertainty.mjs';
import { buildFieldDynamics } from './field.mjs';

export const VERSION = '3.0.19';

/* ------------------------------------------------------------------ *
 * Memory — a small, bounded game/analysis history (doc 05 §21)
 * ------------------------------------------------------------------ */

export class Memory {
  constructor(limit = 256) {
    this.limit = limit;
    this.entries = new Map();     // 53-bit key -> { depth, score, move, age }
    this.age = 0;
    this.hits = 0;
    this.misses = 0;
  }

  remember(pos, { depth, score, move }) {
    this.entries.set(pos.ttKey, { depth, score, move, age: ++this.age });
    if (this.entries.size > this.limit) {
      // drop the oldest quarter (deterministic)
      const drop = [];
      for (const [k, v] of this.entries) if (v.age < this.age - this.limit * 0.75) drop.push(k);
      for (const k of drop) this.entries.delete(k);
    }
  }

  lookup(pos) {
    const e = this.entries.get(pos.ttKey);
    if (e) { this.hits++; return e; }
    this.misses++;
    return null;
  }

  clear() { this.entries.clear(); this.age = 0; this.hits = 0; this.misses = 0; }

  summary() {
    const total = this.hits + this.misses;
    return `entries=${this.entries.size} hitRate=${total ? (this.hits / total * 100).toFixed(1) : '0.0'}%`;
  }
}

/* ------------------------------------------------------------------ *
 * Engine
 * ------------------------------------------------------------------ */

export class Engine {
  constructor(params = DEFAULT_PARAMS, opts = {}) {
    this.params = params;
    this.pos = new Position();
    this.opts = Object.assign({
      ttBits: 18,
      usePlans: true,
      rootStruct: null,       // v3.0.9 experiment: { margin, lambda, maxCand } structural re-selection among near-equal root moves
      adaptiveTime: true,   // v3.0.9 SEARCH-15: stable decisions stop early and bank time (measured +76 Elo, equal mean time)
      planOrdering: false,   // v3.0.9: plans are generated for display; using them to order moves cost 1.3-6x nodes
      useMeta: true,
      evalMode: params.search ? params.search.evalMode : 'fast'
    }, opts);

    this.tt = new TranspositionTable(this.opts.ttBits);
    this.order = new MoveOrder(params);
    this.evaluation = new Evaluation(params, {
      mode: this.opts.evalMode,
      structuralDepth: params.search ? params.search.structuralEvalDepth : 0
    });
    this.searcher = new Searcher(this.evaluation, params, { tt: this.tt, order: this.order });
    this.meta = new MetaController(params);
    this.memory = new Memory();

    this.percept = null;
    this.structure = null;
    this.context = null;
    this.plans = [];
    this.timeBank = 0;     // ms saved by earlier moves (SEARCH-15), reset with a new Engine
    this.lastAnalysis = null;
    this.lastSearch = null;   // { result, depth, risk } — the last completed search
    this.history = [];      // [{ fen, move, san, score, depth, nodes }]
    // position version for the decision certificate (doc 45 §20.2): every
    // setFEN/play() produces a new version, so a certificate can never be
    // mistaken for one that describes a different position
    this.version = 0;
  }

  /* ---------------- position ---------------- */

  setFEN(fen) {
    this.pos.setFEN(fen);
    this.version++;
    this.percept = new Percept(this.pos);
    this.structure = new Structure(this.pos, this.percept);
    this.context = computeContext(this.pos, this.percept, this.structure);
    this.plans = this.opts.usePlans
      ? generatePlans(this.pos, this.percept, this.structure, null)
      : [];
    return this;
  }

  get fen() { return this.pos.fen(); }

  /** Lazy SMP: use the pool's shared table and run its helpers during search (see smp.mjs). */
  attachPool(pool) {
    this.pool = pool;
    this.tt = pool.tt;
    this.searcher.tt = this.tt;
  }

  reset() {
    if (this.pool) { this.tt = this.pool.tt; this.tt.clear(); }
    else this.tt = new TranspositionTable(this.opts.ttBits);
    this.order = new MoveOrder(this.params);
    this.searcher = new Searcher(this.evaluation, this.params, { tt: this.tt, order: this.order });
    this.memory = new Memory();
    this.history = [];
    this.lastSearch = null;
    this.plans = [];
    this.setFEN(Position.start().fen());
    return this;
  }

  legalMoves() { return this.pos.legalMoves(); }

  /* ---------------- analysis ---------------- */

  /**
   * Root re-selection (doc 01 SVF, doc 05 §16; experiment). Among root moves whose search value is within
   * `margin` cp of the best, prefer the one whose resulting position has the higher structural value.
   * Only near-equal moves compete, so a tactical difference is never overridden.
   */
  rootStructReselect(result) {
    const { margin = 25, lambda = 0.25, maxCand = 4 } = this.opts.rootStruct;
    const pos = this.pos, d = Math.max(1, result.depth - 2);
    const scored = [];
    for (const m of pos.legalMoves()) {
      pos.pushRep();
      const u = pos.makeMove(m);
      const r = this.searcher.search(pos, { depth: d, timeMs: 0, nodes: 0 });
      const v = -r.score;
      let E = 0;
      if (m !== result.move && v >= result.score - margin - 20 || m === result.move) E = -this.evaluation.structural(pos).E;
      pos.unmakeMove(u); pos.popRep();
      scored.push({ m, v, E });
    }
    const bestV = Math.max(...scored.map((x) => x.v));
    const cands = scored.filter((x) => x.v >= bestV - margin).sort((a, b) => b.v - a.v).slice(0, maxCand);
    if (!cands.some((x) => x.m === result.move)) cands.push(scored.find((x) => x.m === result.move));
    let pick = cands[0], pv = -Infinity;
    for (const c of cands) { const val = c.v + lambda * c.E; if (val > pv) { pv = val; pick = c; } }
    this.lastRootStruct = { changed: pick.m !== result.move, cands: cands.length };
    if (pick.m !== result.move) { result.move = pick.m; result.pv = [pick.m]; }
  }

  /** D(P) = (a*, V, C, Evidence, Alternatives, Confidence) with typed claims and counterfactuals (SCMF §10, §14). */
  explain(opts = {}) { return explainDecision(this, opts); }

  /** Field Dynamics model: geometric attacks, net control potential, flux, grad/div/curl (FD-01..FD-14). */
  fieldDynamics() {
    return buildFieldDynamics(this.pos);
  }

  /** Full structural picture: SVF, context, relations, plans, criticality. */
  analyze() {
    if (!this.percept) this.setFEN(this.pos.fen());
    const ev = this.evaluation.structural(this.pos);
    const uncertainty = uncertaintyOf(ev, this.pos, this.percept, this.structure);
    const fd = this.fieldDynamics();
    // The panel is labelled Pareto, so it must show the Pareto set; the plans
    // dropped by the filter are reported next to the ones rejected earlier
    // (audit v3.0.6 §7.6)
    const allPlans = this.plans;
    const kept = pareto(allPlans);
    kept.rejected = (allPlans.rejected || []).concat(allPlans.filter((p) => !kept.includes(p)));
    kept.total = allPlans.total;
    const analysis = {
      fen: this.fen,
      turn: this.pos.turn === WHITE ? 'white' : 'black',
      eval: ev.E,
      white: ev.white,
      vector: Object.fromEntries(SVF_COMPONENTS.map((k, i) => [k, Number(ev.vector[i].toFixed(3))])),
      context: this.context.key(),
      tactical: Number(this.context.tactical.toFixed(3)),
      relations: this.structure.countsObject(),
      criticality: criticalityVector(this.structure)
        .slice(0, 8)
        .map((c) => ({ sq: squareName(c.sq), color: c.color === WHITE ? 'w' : 'b', q: Number(c.q.toFixed(3)) })),
      fields: {
        totalWhiteAttack: fd.summary.totalWhiteAttack,
        totalBlackAttack: fd.summary.totalBlackAttack,
        totalWhiteWeight: fd.summary.totalWhiteWeight,
        totalBlackWeight: fd.summary.totalBlackWeight,
        maxCurl: fd.summary.maxCurlMagnitude,
        maxDivergence: fd.summary.maxDivergenceMagnitude
      },
      legalMoves: this.pos.legalMoves().length,
      plans: kept,
      // Without a search there is no move-quality risk; report the position's
      // own uncertainty instead of the constant CRITICAL that riskOf(null, 0)
      // returns (audit v3.0.6 §8.1)
      risk: this.lastSearch ? this.lastSearch.risk : RISK_NAME[Math.min(4, Math.round(uncertainty * 4))],
      complexity: complexityOf(this.pos, this.percept, this.structure, this.context),
      uncertainty,
      uncertaintyProfile: this.uncertaintyProfile(null, {}, ev.uncertainty)
    };
    this.lastAnalysis = analysis;
    return analysis;
  }

  /** Depth the meta-controller considers appropriate (no search yet). */
  budget({ clockMs = 0, baseDepth = 8, maxDepth = 24 } = {}) {
    if (!this.percept) this.setFEN(this.pos.fen());
    const ev = this.evaluation.structural(this.pos);
    return this.meta.plan({
      pos: this.pos, percept: this.percept, structure: this.structure, ctx: this.context,
      evaluation: this.evaluation, clockMs, baseDepth, maxDepth
    });
  }

  /** Eight-component uncertainty profile of the current position (doc 37 §5-§6). */
  uncertaintyProfile(result = null, requested = {}, evUncertainty) {
    return computeProfile({
      result, requested, evUncertainty,
      pos: this.pos, percept: this.percept, structure: this.structure,
      ctx: this.context, plans: this.plans,
      evaluation: this.evaluation, evalMode: this.evaluation.opts.mode || 'fast'
    });
  }

  /* ---------------- search ---------------- */

  /**
   * Search the current position. `opts` may carry depth / timeMs / nodes; when
   * omitted the meta-controller picks a budget.
   */
  search(opts = {}) {
    if (!this.percept) this.setFEN(this.pos.fen());
    let plan = null;
    if (this.opts.useMeta && opts.depth === undefined && opts.timeMs === undefined && opts.nodes === undefined) {
      plan = this.meta.plan({
        pos: this.pos, percept: this.percept, structure: this.structure, ctx: this.context,
        evaluation: this.evaluation, clockMs: opts.clockMs || 0,
        baseDepth: opts.baseDepth || 8, maxDepth: opts.maxDepth || 24
      });
    }

    const timeMs = opts.timeMs !== undefined ? opts.timeMs
      : plan ? plan.timeMs : 0;
    // v3.0.9: a clock- or node-limited search is bounded by that limit, not by a
    // hidden depth-8 default (a 1 s move used to stop at depth 8 and idle)
    const depth = opts.depth !== undefined ? opts.depth
      : plan ? plan.depth
      : (opts.timeMs !== undefined || opts.nodes) ? 64 : 8;

    // only the meta-controller picks a tier; an explicit user choice (setEvalMode,
    // or the UI writing evaluation.opts.mode) must survive the next search
    if (plan) {
      this.evaluation.opts.mode = plan.evalMode;
      // The plan's tier depth was returned but never applied: the structural
      // fallback kept the constructor value. Keep both fields in sync (Gate 4).
      if (typeof plan.structuralEvalDepth === 'number') {
        this.evaluation.opts.structuralDepth = plan.structuralEvalDepth;
      }
    }

    // Gate 3 kill: structural ordering was deleted after the 200-game A/B
    // (47.5% ±6.2, CI spans 0.5, no positive CI). Plans remain descriptive.

    // SEARCH-15 (doc 40 §11-13): under a clock the budget is an allowance, not a
    // fixed slice. A stable, clear decision stops early and banks the time; an
    // unstable one may use up to a hard cap. `fixedTime` (UCI movetime) opts out.
    let budget = null;
    let hardMs = timeMs;
    if (this.opts.adaptiveTime && timeMs > 0 && !opts.fixedTime) {
      const a = allocateTime({ nominalMs: timeMs, bankMs: this.timeBank }, this.params.search.budgetOpts || undefined);
      budget = { softMs: a.softMs, hardMs: a.hardMs };
      hardMs = a.hardMs;
    }
    this.searcher.setLimits({ depth, timeMs: hardMs, nodes: opts.nodes || 0 });
    // Memory is not write-only: a remembered move and score for this position
    // seed the root ordering and the aspiration window (audit v3.0.6 P3.1)
    const remembered = this.memory.lookup(this.pos);
    // the searcher re-reads its limits from the options it is given, so the node
    // budget has to travel with them -- setLimits() alone is silently reset
    if (this.pool) this.pool.start(this.pos.fen(), hardMs, depth);
    let result;
    try {
      result = this.searcher.search(this.pos, {
        depth, timeMs: hardMs, nodes: opts.nodes || 0, budget,
        prevBest: remembered ? remembered.move : 0,
        prevScore: remembered ? remembered.score : 0
      });
    } finally {
      if (this.pool) this.pool.stop();
    }

    if (budget) this.timeBank = updateBank(this.timeBank, timeMs, result.timeMs);
    if (this.opts.rootStruct && result.move && result.completed && result.depth >= 3) this.rootStructReselect(result);
    const risk = riskOf(result, result.depth);
    this.memory.remember(this.pos, {
      depth: result.depth, score: result.score, move: result.move
    });
    if (plan) this.meta.record(plan, result);

    // uncertainty profile and decision certificate (doc 37 §6, doc 45 §16/§20.2).
    // The profile is reported *next to* the score, never folded into it
    // (UCT-INV-019); it describes what the search did not settle.
    const san = moveToSan(this.pos, result.move);
    const pvSan = this.pvToSan(result.pv);
    const legal = result.move !== 0 && this.pos.legalMoves().includes(result.move);
    const uncertainty = this.uncertaintyProfile(result, { depth });
    const certificate = buildCertificate({
      fen: this.fen, version: this.version, move: result.move, san, legal,
      legalCount: this.pos.legalMoves().length, depth: result.depth,
      completed: result.completed, nodes: result.nodes, pv: pvSan,
      score: result.score, profile: uncertainty,
      paramVersion: VERSION, algorithmVersion: VERSION
    });

    // the analysis panel reports the risk of the last search, not a constant:
    // riskOf(null, 0) is CRITICAL, so `analyze()` always said "critical"
    this.lastSearch = { result, depth, risk: RISK_NAME[risk] };

    return {
      move: result.move,
      uci: moveToUci(result.move),
      san,
      score: result.score,
      scoreSpread: result.scoreSpread,
      secondScore: result.secondScore,
      depth: result.depth,
      seldepth: result.seldepth,
      nodes: result.nodes,
      nps: result.nps,
      timeMs: result.timeMs,
      pv: result.pv.map(moveToUci),
      pvMoves: result.pv,
      pvSan,
      completed: result.completed, boundary: result.boundary,
      // bound flag of the iteration behind score/depth (SEARCH-INV-002);
      // 0 = exact, 1 = lower bound, 2 = upper bound
      flag: result.flag,
      risk: RISK_NAME[risk],
      plan: plan ? { depth: plan.depth, timeMs: plan.timeMs, complexity: plan.complexity, uncertainty: plan.uncertainty } : null,
      uncertaintyProfile: uncertainty,
      certificate,
      // sign follows the score: a negative mate score means we get mated
      mate: Math.abs(result.score) > MATE - 1000
        ? Math.sign(result.score) * Math.ceil((MATE - Math.abs(result.score)) / 2)
        : null
    };
  }

  /** SAN for every move of a PV — replayed along the line, not against the root. */
  pvToSan(pv) {
    const p = this.pos.clone();
    const out = [];
    for (const m of pv) {
      if (!p.legalMoves().includes(m)) break;
      out.push(moveToSan(p, m));
      p.makeMove(m);
    }
    return out;
  }

  /** Switch the evaluation tier (fast | structural | hybrid) and keep it. */
  setEvalMode(mode) {
    this.opts.evalMode = mode;
    this.evaluation.opts.mode = mode;
    return this;
  }

  bestMove(opts = {}) {
    const r = this.search(opts);
    return r.move;
  }

  /** Play a move given in UCI form; returns the SAN or null when illegal. */
  play(uci) {
    const target = typeof uci === 'number' ? uci : this.findMoveByUci(uci);
    if (!target || !this.pos.legalMoves().includes(target)) return null;
    const san = moveToSan(this.pos, target);
    const child = this.pos.clone();
    // record the position we are leaving before it changes: without this the
    // repetition stack of the game is empty and threefold can never be seen
    // (Engine.setFEN() rebuilds the position and clears `rep`)
    child.pushRep();
    child.makeMove(target);
    const parentStructure = this.structure;
    const rep = child.rep;
    const repHi = child.repHi;
    const repLimit = child.repLimit;
    this.pos = child;
    this.setFEN(this.fen);
    this.pos.rep = rep;
    this.pos.repHi = repHi;
    this.pos.repLimit = repLimit;
    const delta = parentStructure && this.structure
      ? structuralDelta(parentStructure, this.structure)
      : null;
    this.history.push({ fen: this.fen, uci: moveToUci(target), san, delta });
    return { san, uci: moveToUci(target), delta };
  }

  findMoveByUci(uci) {
    const s = String(uci).toLowerCase().replace(/[^a-h1-8qrbn]/g, '');
    if (s.length < 4) return null;
    for (const m of this.pos.legalMoves()) {
      if (moveToUci(m) === s) return m;
    }
    return null;
  }

  /** Material count on the board (for reports). */
  material() {
    const out = { white: 0, black: 0 };
    for (let sq = 0; sq < 128; sq++) {
      if (sq & 0x88) continue;
      const p = this.pos.board[sq];
      if (!p) continue;
      const t = pieceType(p);
      out[p >> 3 === WHITE ? 'white' : 'black'] += MATERIAL[t];
    }
    return out;
  }

  perft(depth) { return this.pos.perft(depth); }

  /* ---------------- self-play ---------------- */

  /** Play `plies` plies with both sides from the same engine. */
  selfPlay(plies = 40, opts = {}) {
    const line = [];
    const start = this.fen;
    let over = null;
    for (let i = 0; i < plies; i++) {
      // AUD-311-22: do not search/play from an already terminal position.
      const pre = this.pos.status();
      if (pre && pre.over) { over = pre; break; }
      const r = this.search(opts);
      line.push(r.uci);
      const played = this.play(r.uci);
      if (!played) { over = { reason: 'illegal move from search' }; break; }
      const st = this.pos.status();
      if (st && st.over) { over = st; break; }
    }
    // Handle terminal start position with plies==0 or immediate terminal.
    if (!over) {
      const st = this.pos.status();
      if (st && st.over) over = st;
    }
    return { start, line, over, fen: this.fen };
  }
}

/* ------------------------------------------------------------------ *
 * CLI
 * ------------------------------------------------------------------ */

function parseFenList(text) {
  return text.split('\n')
    .map((l) => l.trim().split(';')[0].trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));
}

async function runUci() {
  const { Worker } = await import('node:worker_threads');
  // stdin is read on a worker thread so that `stop`/`quit` can interrupt a running (synchronous) search
  const stopFlag = new Int32Array(new SharedArrayBuffer(4));
  let stopsSeen = 0;   // stop/quit commands the main thread has already handled
  // (no import.meta here: this file is concatenated into the browser bundle, where it is a classic script)
  const { pathToFileURL } = await import('node:url');
  const nodePath = await import('node:path');
  const reader = new Worker(pathToFileURL(nodePath.join(nodePath.dirname(nodePath.resolve(process.argv[1])), 'uci_stdin.mjs')), { workerData: { stopBuffer: stopFlag.buffer } });
  const engine = new Engine();
  engine.searcher.stopFlag = stopFlag;
  engine.setFEN(Position.start().fen());   // `go` before any `position` searches the start position instead of an empty board
  let searching = false;
  let ownBook = false;   // opt-in: consult the built-in opening book before searching
  const send = (s) => process.stdout.write(String(s) + '\n');

  const handle = (line) => {
    const t = String(line || '').trim();
    if (!t) return;
    if (t === 'uci') {
      send(`id name SUBIT-CHESS ${VERSION}`);
      send('id author SUBIT');
      send('option name Hash type spin default 6 min 1 max 256');
      send('option name OwnBook type check default false');
      send('option name TT.MaxAge type spin default 0 min 0 max 10');
      send('option name Threads type spin default 1 min 1 max 64');
      send('option name Eval.KPK type check default false');
      send('option name Eval.FDPressure type spin default 0 min 0 max 20');
      send('option name Eval.FDAttackWeight type spin default 0 min 0 max 20');
      send('option name Eval.FDPinDiscount type spin default 0 min 0 max 20');
      send('option name Eval.KingZone type spin default 0 min 0 max 50');
      send('option name Eval.KingAttack type spin default 0 min 0 max 50');
      send('option name Eval.PassedKing type spin default 0 min 0 max 30');
      send('option name NMP.Reduction type spin default 3 min 1 max 6');
      send('option name NMP.MaxReduction type spin default 4 min 1 max 6');
      send('option name NMP.MinDepth type spin default 2 min 1 max 8');
      send('option name QSearch.MaxChecks type spin default 4 min 0 max 16');
      send('option name Aspiration.Window type spin default 15 min 10 max 200');
      send('option name Futility.Margin type spin default 120 min 0 max 400');
      send('option name Futility.MaxDepth type spin default 2 min 1 max 3');
      send('option name LMR.Reduction type spin default 1 min 1 max 4');
      send('option name LMR.MaxReduction type spin default 1 min 1 max 4');
      send('option name RFP.Enabled type check default true');
      send('option name RFP.Margin type spin default 120 min 20 max 200');
      send('option name RFP.MaxDepth type spin default 3 min 1 max 6');
      send('option name LMP.Enabled type check default false');
      send('option name LMP.MaxDepth type spin default 3 min 1 max 6');
      send('option name LMP.Base type spin default 3 min 1 max 20');
      send('uciok');
      return;
    }
    if (t === 'isready') { send('readyok'); return; }
    if (t === 'ucinewgame') { engine.reset(); return; }
    if (t === 'quit') {
      process.exit(0);
    }
    if (t === 'stop') { stopsSeen++; return; }
    if (t.startsWith('setoption')) {
      const nameM = t.match(/\bname\s+(.+?)\s+value\s+(.*)$/i) || t.match(/\bname\s+(.+)$/i);
      if (nameM) {
        const name = nameM[1].trim().toLowerCase();
        const value = (nameM[2] || '').trim().toLowerCase();
        const on = value === 'true' || value === '1' || value === 'on';
        const off = value === 'false' || value === '0' || value === 'off';
        if (name === 'lmr' || name === 'lmr.enabled') { if (on||off) engine.params.search.lmr.enabled = on; }
        else if (name === 'lmr.maxreduction') { const n = Number(value); if (Number.isFinite(n)) engine.params.search.lmr.maxReduction = n; }
        else if (name === 'lmr.extrareduction') { const n = Number(value); if (Number.isFinite(n)) engine.params.search.lmr.extraReduction = n; }
        else if (name === 'nullmove' || name === 'nullmove.enabled' || name === 'nmp') { if (on||off) engine.params.search.nullMove.enabled = on; }
        else if (name === 'see' || name === 'see.enabled') { if (on||off) engine.params.search.see.enabled = on; }
        else if (name === 'see.qsearchprune') { if (on||off) engine.params.search.see.qsearchPrune = on; }
        else if (name === 'tt.maxage') { const n = Number(value); if (Number.isFinite(n)) { const age = Math.max(0, Math.min(10, n|0)); engine.params.search.ttMaxAge = age; engine.searcher.tt.maxAge = age; } }
        else if (name === 'lmr.reduction') { const n = Number(value); if (Number.isFinite(n)) engine.params.search.lmr.reduction = Math.max(1, Math.min(4, n|0)); }
        else if (name === 'nmp.reduction' || name === 'nullmove.reduction') { const n = Number(value); if (Number.isFinite(n)) engine.params.search.nullMove.reduction = Math.max(1, Math.min(6, n|0)); }
        else if (name === 'nmp.maxreduction' || name === 'nullmove.maxreduction') { const n = Number(value); if (Number.isFinite(n)) engine.params.search.nullMove.maxReduction = Math.max(1, Math.min(6, n|0)); }
        else if (name === 'nmp.mindepth' || name === 'nullmove.mindepth') { const n = Number(value); if (Number.isFinite(n)) engine.params.search.nullMove.minDepth = Math.max(1, Math.min(8, n|0)); }
        else if (name === 'qsearch.maxchecks' || name === 'search.qsearch.maxchecks') { const n = Number(value); if (Number.isFinite(n)) engine.params.search.qsearch.maxChecks = Math.max(0, Math.min(16, n|0)); }
        else if (name === 'aspiration.window' || name === 'search.aspiration.window') { const n = Number(value); if (Number.isFinite(n)) engine.params.search.aspiration.window = Math.max(10, Math.min(200, n|0)); }
        else if (name === 'futility.margin' || name === 'search.futility.margin') { const n = Number(value); if (Number.isFinite(n)) engine.params.search.futility.margin = Math.max(0, Math.min(400, n|0)); }
        else if (name === 'futility.maxdepth' || name === 'search.futility.maxdepth') { const n = Number(value); if (Number.isFinite(n)) engine.params.search.futility.maxDepth = Math.max(1, Math.min(3, n|0)); }
        else if (name === 'rfp' || name === 'rfp.enabled') { if (on||off) engine.params.search.rfp.enabled = on; }
        else if (name === 'rfp.margin') { const n = Number(value); if (Number.isFinite(n)) engine.params.search.rfp.margin = Math.max(20, Math.min(200, n|0)); }
        else if (name === 'rfp.maxdepth') { const n = Number(value); if (Number.isFinite(n)) engine.params.search.rfp.maxDepth = Math.max(1, Math.min(6, n|0)); }
        else if (name === 'lmp' || name === 'lmp.enabled') { if (on||off) engine.params.search.lmp.enabled = on; }
        else if (name === 'lmp.maxdepth') { const n = Number(value); if (Number.isFinite(n)) engine.params.search.lmp.maxDepth = Math.max(1, Math.min(6, n|0)); }
        else if (name === 'lmp.base') { const n = Number(value); if (Number.isFinite(n)) engine.params.search.lmp.base = Math.max(1, Math.min(20, n|0)); }
        else if (name === 'eval.kpk' || name === 'kpk') engine.params.eval.kpk = String(value).toLowerCase() === 'true';
        else if (name === 'ownbook') ownBook = String(value).toLowerCase() === 'true';
        else if (name === 'eval.fdpressure' || name === 'fdpressure') { const n = Number(value); if (Number.isFinite(n)) engine.params.eval.fdPressure = Math.max(0, Math.min(20, n)); }
        else if (name === 'eval.fdattackweight' || name === 'fdattackweight') { const n = Number(value); if (Number.isFinite(n)) engine.params.eval.fdAttackWeight = Math.max(0, Math.min(20, n)); }
        else if (name === 'eval.fdpindiscount' || name === 'fdpindiscount') { const n = Number(value); if (Number.isFinite(n)) engine.params.eval.fdPinDiscount = Math.max(0, Math.min(20, n)); }
        else if (name === 'eval.kingzone' || name === 'kingzone') { const n = Number(value); if (Number.isFinite(n)) engine.params.eval.kingZone = Math.max(0, Math.min(50, n)); }
        else if (name === 'eval.kingattack' || name === 'kingattack') { const n = Number(value); if (Number.isFinite(n)) engine.params.eval.kingAttack = Math.max(0, Math.min(50, n)); }
        else if (name === 'eval.passedking' || name === 'passedking') { const n = Number(value); if (Number.isFinite(n)) engine.params.eval.passedKing = Math.max(0, Math.min(30, n)); }
        else if (name === 'threads') {
          const n = Math.max(1, Math.min(64, Number(value) | 0 || 1));
          if (engine.pool) { engine.pool.close(); engine.pool = null; engine.reset(); }
          if (n > 1) import('./smp.mjs').then((m) => m.createPool(engine, n - 1));
        }
        else if (name === 'hash') { const mb = Number(value); if (Number.isFinite(mb) && mb >= 1) {
          // ~22 bytes per entry: 6 MB = 2^18 entries (the built-in default)
          const bits = Math.max(10, Math.min(23, Math.floor(Math.log2(Math.min(256, mb) * 1048576 / 22))));
          if (engine.pool) send('info string Hash ignored while Threads > 1 (shared table is fixed)');
          else if (bits !== engine.opts.ttBits) { engine.opts.ttBits = bits; engine.reset(); }
        } }
      }
      return;
    }
    if (t.startsWith('position')) {
      const rest = t.slice(8).trim();
      let fen = Position.start().fen();
      let movesIdx = rest.indexOf(' moves ');
      const posPart = movesIdx >= 0 ? rest.slice(0, movesIdx).trim() : rest;
      const movesPart = movesIdx >= 0 ? rest.slice(movesIdx + 7).trim() : '';
      if (posPart.startsWith('startpos')) fen = Position.start().fen();
      else if (posPart.startsWith('fen ')) fen = posPart.slice(4).trim();
      // an invalid FEN must not kill the process (it used to throw out of the line handler);
      // the previous position stays in place and the GUI is told why
      try { engine.setFEN(fen); } catch (e) { send(`info string invalid position ignored: ${String(e.message || e).slice(0, 160)}`); return; }
      if (movesPart) {
        for (const u of movesPart.split(/\s+/).filter(Boolean)) {
          let ok = false;
          try { ok = !!engine.play(u); } catch { ok = false; }
          if (!ok) { send(`info string illegal move ${u} ignored, rest of the move list dropped`); break; }
        }
      }
      return;
    }
    if (t.startsWith('go')) {
      if (searching) return;
      const parts = t.split(/\s+/);
      const opts = {};
      let wtime, btime, winc = 0, binc = 0, movestogo;
      for (let i = 1; i < parts.length; i++) {
        const k = parts[i];
        const v = parts[i + 1];
        if (k === 'depth') { opts.depth = Number(v); i++; }
        else if (k === 'movetime') { opts.timeMs = Number(v); i++; }
        else if (k === 'nodes') { opts.nodes = Number(v); i++; }
        else if (k === 'infinite') { opts.infinite = true; }
        else if (k === 'wtime') { wtime = Number(v); i++; }
        else if (k === 'btime') { btime = Number(v); i++; }
        else if (k === 'winc') { winc = Number(v); i++; }
        else if (k === 'binc') { binc = Number(v); i++; }
        else if (k === 'movestogo') { movestogo = Number(v); i++; }
      }
      // sanitise numbers from the wire: NaN, negatives and absurd depths used to reach the search unchecked
      if (!Number.isFinite(opts.depth) || opts.depth < 1) delete opts.depth; else opts.depth = Math.min(64, Math.floor(opts.depth));
      if (!Number.isFinite(opts.timeMs) || opts.timeMs < 1) delete opts.timeMs;
      if (!Number.isFinite(opts.nodes) || opts.nodes < 1) delete opts.nodes;
      if (opts.infinite) {
        // `go infinite`: search to the depth cap; a `stop` (read on the stdin thread) ends it with the best move so far
        delete opts.infinite;
        if (!opts.depth && !opts.timeMs && !opts.nodes) { opts.depth = 64; opts.fixedTime = true; }
      }
      if (!opts.depth && !opts.timeMs && !opts.nodes) {
        const turn = engine.pos.turn; // WHITE=0, BLACK=1
        const rem = turn === 0 ? wtime : btime;
        const inc = turn === 0 ? winc : binc;
        if (Number.isFinite(rem)) {
          const mtg = Number.isFinite(movestogo) && movestogo > 0 ? movestogo : 30;
          opts.timeMs = Math.max(50, Math.min(rem * 0.9, Math.floor(rem / mtg + inc * 0.8)));
        } else {
          opts.timeMs = 1000;
        }
      }
      if (ownBook) {
        const bm = bookMove(engine.pos);
        if (bm) { send(`info string book ${bm.uci} weight ${bm.weight}`); send(`bestmove ${bm.uci}`); return; }
      }
      searching = true;
      if (Atomics.load(stopFlag, 0) > stopsSeen) { opts.depth = 1; delete opts.timeMs; delete opts.nodes; }   // a stop is already pending: a one-ply search still gives a real move and score
      engine.searcher.stopFlag = Atomics.load(stopFlag, 0) > stopsSeen ? null : stopFlag;
      // (reset() builds a new searcher, so the flag is armed here, not once at start-up)
      engine.searcher.stopId = stopsSeen + 1;   // a stop already read beyond the ones handled ends this search at once
      try {
        const r = engine.search(opts);
        const best = (r.move && r.uci && r.uci !== 'a8a8') ? r.uci : '0000';
        const score = Number.isFinite(r.score) ? Math.round(r.score) : 0;
        const pv = Array.isArray(r.pv) && r.pv.length ? r.pv.join(' ') : best;
        send(`info depth ${r.depth || 1} score cp ${score} nodes ${r.nodes || 0} pv ${pv}`);
        send(`bestmove ${best}`);
      } catch (e) {
        send('bestmove 0000');
      } finally {
        searching = false;
      }
      return;
    }
  };

  await new Promise((resolve) => {
    reader.once('exit', resolve);

    reader.on('message', (line) => {
      if (line === null) {
        try { reader.postMessage('shutdown'); } catch {}
        setTimeout(() => { try { reader.terminate(); } catch {} }, 100).unref?.();
      } else {
        handle(line);
      }
    });
  });
  process.exit(0);
}

export function main(argv = process.argv.slice(2)) {
  const cmd = (argv[0] || 'help').toLowerCase();
  const args = argv.slice(1);
  const out = [];

  switch (cmd) {
    case 'version':
      out.push(`SUBIT-CHESS ${VERSION} (engine core)`);
      break;

    case 'perft': {
      const fen = args[0] || Position.start().fen();
      const depth = Number(args[1] || 4);
      const e = new Engine();
      e.setFEN(fen);
      for (let d = 1; d <= depth; d++) {
        const t0 = Date.now();
        const n = e.perft(d);
        out.push(`d${d}: ${n}  [${Date.now() - t0}ms]`);
      }
      break;
    }

    case 'eval': {
      const e = new Engine();
      e.setFEN(args[0] || Position.start().fen());
      const ev = e.evaluation.structural(e.pos);
      out.push(`E=${ev.E.toFixed(3)}  (white ${ev.white.toFixed(3)})  context=${e.context.key()}`);
      for (let i = 0; i < SVF_COMPONENTS.length; i++) {
        out.push(`  ${SVF_COMPONENTS[i]} = ${ev.vector[i].toFixed(3)}`);
      }
      break;
    }

    case 'analyze': {
      const e = new Engine();
      e.setFEN(args[0] || Position.start().fen());
      const a = e.analyze();
      out.push(`FEN     ${a.fen}`);
      out.push(`eval    ${a.eval.toFixed(3)}   context ${a.context}   tactical ${a.tactical}`);
      out.push(`legal   ${a.legalMoves} moves   complexity ${a.complexity.toFixed(3)}   uncertainty ${a.uncertainty.toFixed(3)}`);
      out.push(`U(P)    ${U_TYPES.map((k) => `${U_SYM[k]}=${a.uncertaintyProfile.vector[U_TYPES.indexOf(k)]}`).join(' ')}  driver ${U_SYM[a.uncertaintyProfile.driver]}`);
      out.push(`SVF     ${SVF_COMPONENTS.map((k) => `${k}=${a.vector[k]}`).join(' ')}`);
      out.push(`fields  W_atk=${a.fields.totalWhiteAttack} B_atk=${a.fields.totalBlackAttack} maxCurl=${a.fields.maxCurl.toFixed(2)} maxDiv=${a.fields.maxDivergence.toFixed(2)}`);
      out.push(`relations ${Object.entries(a.relations).map(([k, v]) => `${k}:${v}`).join(' ')}`);
      out.push(`criticality ${a.criticality.map((c) => `${c.sq}${c.color}:${c.q}`).join(' ')}`);
      out.push('plans:');
      out.push(describePlans(a.plans) || '  (none)');
      out.push(`pareto: ${pareto(a.plans).length} of ${a.plans.length}`);
      break;
    }

    case 'search': {
      const fen = args[0] || Position.start().fen();
      const e = new Engine();
      e.setFEN(fen);
      const opts = {};
      if (/^\d+$/.test(args[1] || '')) opts.depth = Number(args[1]);
      else if (args[1] && /^\d+m?$/.test(args[1])) opts.timeMs = parseInt(args[1], 10);
      if (args[2]) opts.nodes = Number(args[2]);
      const r = e.search(opts);
      out.push(`best ${r.uci} (${r.san})  score ${r.score}  depth ${r.depth}/${r.seldepth}  risk ${r.risk}`);
      out.push(`nodes ${r.nodes}  ${r.nps} nps  ${r.timeMs}ms  tt ${e.tt.hits} hits`);
      out.push(`pv  ${r.pvSan.join(' ')}`);
      out.push(`U(P) ${U_TYPES.map((k) => `${U_SYM[k]}=${r.uncertaintyProfile.vector[U_TYPES.indexOf(k)]}`).join(' ')}  driver ${U_SYM[r.uncertaintyProfile.driver]} (${r.uncertaintyProfile.driverValue})`);
      out.push(`cert [${r.certificate.validation_status}] v${r.certificate.position_version} ${r.certificate.legal_validation.legal_moves} legal`);
      if (r.plan) out.push(`plan depth=${r.plan.depth} time=${r.plan.timeMs}ms complexity=${r.plan.complexity.toFixed(3)} uncertainty=${r.plan.uncertainty.toFixed(3)}`);
      out.push(`plans: ${e.plans.length}  ${describePlans(e.plans).split('\n').length - 1} lines`);
      break;
    }

    case 'bench': {
      const e = new Engine();
      const depths = [6, 7, 8];
      const start = Position.start().fen();
      e.setFEN(start);
      let totalNodes = 0;
      const t0 = Date.now();
      for (const d of depths) {
        const r = e.search({ depth: d });
        totalNodes += r.nodes;
        out.push(`startpos d${d}: nodes=${r.nodes} score=${r.score} best=${r.uci}`);
      }
      const dt = Date.now() - t0;
      out.push(`total nodes ${totalNodes} in ${dt}ms -> ${Math.round(totalNodes * 1000 / Math.max(1, dt))} nps`);
      break;
    }

    case 'selfplay': {
      const e = new Engine();
      e.setFEN(args[0] || Position.start().fen());
      const plies = Number(args[1] || 20);
      const depth = Number(args[2] || 5);
      const t0 = Date.now();
      const g = e.selfPlay(plies, { depth });
      out.push(`start ${g.start}`);
      out.push(`line  ${g.line.join(' ')}`);
      out.push(`end   ${g.fen}`);
      out.push(`status ${g.over ? (g.over.reason || g.over.result) : 'ongoing'}  in ${Date.now() - t0}ms`);
      break;
    }

    case 'uci':
      return runUci();

    case 'help':
    default:
      out.push(`SUBIT-CHESS ${VERSION}`);
      out.push('usage: node src/engine/index.mjs <command> [args]');
      out.push('  version');
      out.push('  perft <fen> <depth>');
      out.push('  eval <fen>');
      out.push('  analyze <fen>');
      out.push('  search <fen> [depth|timems] [nodes]');
      out.push('  bench');
      out.push('  selfplay <fen> [plies] [depth]');
      out.push('  uci');
      break;
  }

  console.log(out.join('\n'));
  return out;
}

// CLI entry: only when this module is the process entry point. In the browser
// bundle `process` does not exist and the UI drives the engine instead.
const isCli = typeof process !== 'undefined' && Array.isArray(process.argv) &&
  typeof process.argv[1] === 'string' && /index\.mjs$/.test(process.argv[1]);
if (isCli) main();

