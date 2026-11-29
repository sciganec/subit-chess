/**
 * Cross-Game Intelligence — read-only per-game logger (Step 2).
 *
 * Research-only. Does not import driver/UI code, does not change engine
 * defaults, and does not wire cross-game context into search. The log is
 * deterministic (no timestamp) so the same bounds reproduce the same bytes.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Engine } from '../src/engine/index.mjs';
import { DEFAULT_PARAMS, SVF_COMPONENTS } from '../src/engine/evaluate.mjs';
import { U_TYPES } from '../src/engine/uncertainty.mjs';
import { moveToUci } from '../src/engine/core.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const openingsPath = path.join(root, 'bench', 'fens', 'openings.epd');
const outPath = path.join(root, 'results', 'cross_game_games.json');

function sha256(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex').toUpperCase();
}

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function readOpenings() {
  return fs.readFileSync(openingsPath, 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    // EPD lines carry `id "...";` operations after the six FEN fields.
    .map((l) => l.split(/\s+/).slice(0, 6).join(' '));
}

function numEnv(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

/**
 * Build a deterministic read-only game log. No engine module is modified.
 * @param {{games?:number, plies?:number, depth?:number}} bounds
 */
export function buildGameLog(bounds = {}) {
  const games = Math.max(1, Math.floor(bounds.games ?? numEnv('CROSS_GAME_GAMES', 2)));
  const plies = Math.max(1, Math.floor(bounds.plies ?? numEnv('CROSS_GAME_PLIES', 8)));
  const depth = Math.max(1, Math.floor(bounds.depth ?? numEnv('CROSS_GAME_DEPTH', 3)));
  const offset = Math.max(0, Math.floor(bounds.openingOffset ?? numEnv('CROSS_GAME_OPENING_OFFSET', 0)));
  const withFlipTarget = bounds.withFlipTarget === true;
  const openings = readOpenings();
  const engine = new Engine(DEFAULT_PARAMS, { usePlans: true, planOrdering: false });
  const log = {
    schemaVersion: 1,
    kind: 'cross_game_game_log',
    nonBinding: true,
    noEngineBehaviorChange: true,
    noStrengthClaim: true,
    notCertification: true,
    bounds: {
      games, plies, depth,
      ...(offset ? { openingOffset: offset } : {}),
      ...(withFlipTarget ? { withFlipTarget: true } : {})
    },
    config: {
      usePlans: engine.opts.usePlans,
      planOrdering: engine.opts.planOrdering,
      ttMaxAge: engine.params.search.ttMaxAge,
      evalMode: engine.opts.evalMode,
      'research.crossGame.enabled': false,
      'research.crossGame.wireToSearch': false,
      'research.crossGame.onlineUpdate': false
    },
    parameters: {
      canonicalDefaultParamsSha256: sha256(canonical(DEFAULT_PARAMS)),
      svfComponents: SVF_COMPONENTS,
      uncertaintyTypes: U_TYPES
    },
    games: []
  };

  for (let g = 0; g < games; g++) {
    const openingIndex = (g + offset) % openings.length;
    const openingFen = openings[openingIndex];
    const gameId = `cg-${String(g + 1).padStart(3, '0')}`;
    engine.setFEN(openingFen);
    const records = [];

    for (let ply = 0; ply < plies; ply++) {
      const fen = engine.pos.fen();
      const analysis = engine.analyze();
      const r = engine.search({ depth });
      const legalMoves = engine.pos.legalMoves();
      const legal = legalMoves.includes(r.move);
      const status = engine.pos.status();
      const profile = r.uncertaintyProfile || { vector: [], driver: null };

      // Leakage-free target: does extra thinking at the SAME position flip the
      // chosen move? Both searches use only the current FEN - no future plies,
      // no terminal outcome. Opt-in only; default logs are unchanged.
      let flipTarget = null;
      if (withFlipTarget) {
        const deeper = engine.search({ depth: depth + 1 });
        flipTarget = moveToUci(deeper.move) !== moveToUci(r.move) ? 1 : 0;
      }

      records.push({
        gameId,
        ply,
        fen,
        fenHash: sha256(fen),
        positionKey: engine.pos.key,
        legalCount: legalMoves.length,
        bestMove: moveToUci(r.move),
        legal,
        score: Number.isFinite(r.score) ? r.score : null,
        scoreFinite: Number.isFinite(r.score),
        depth: r.depth,
        nodes: r.nodes,
        completed: r.completed,
        flag: r.flag,
        pv: r.pv.slice(0, 12),
        svfVector: analysis.vector,
        uncertaintyVector: Object.fromEntries(U_TYPES.map((k, i) => [k, profile.vector[i] ?? null])),
        uncertaintyDriver: profile.driver ?? null,
        planCount: analysis.plans.length,
        planIds: analysis.plans.map((p) => p.id),
        ttGeneration: engine.tt.generation,
        repetitionState: {
          count: engine.pos.repetitionCount(),
          isRepetition: engine.pos.isRepetition()
        },
        drawState: status && status.over && status.result === 'draw' ? status.reason : null,
        terminalState: status ? { result: status.result, reason: status.reason } : null,
        outcomeKnown: false,
        ...(withFlipTarget ? { flipTarget } : {})
      });

      if (status && status.over) break;
      const played = engine.play(r.uci);
      if (!played) break;
    }

    log.games.push({
      gameId,
      seed: 0xC0FFEE + g,
      openingIndex,
      openingFen,
      openingFenHash: sha256(openingFen),
      records
    });
  }

  return log;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const log = buildGameLog();
  fs.writeFileSync(outPath, `${JSON.stringify(log, null, 2)}\n`);
  const recordCount = log.games.reduce((n, g) => n + g.records.length, 0);
  console.log(`cross_game_logger: wrote ${path.relative(root, outPath)}`);
  console.log(`games=${log.games.length} records=${recordCount} bounds=${JSON.stringify(log.bounds)}`);
}
