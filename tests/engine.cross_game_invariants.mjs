/**
 * Cross-Game Intelligence Step 2 — read-only invariant checks (research-only).
 *
 * Standalone: NOT wired into test:engine. Builds a deterministic in-memory log
 * via results/cross_game_logger.mjs and checks ADR 0016/0019/0020/0022/0023
 * guardrails. No engine source or default behavior is modified.
 */
import { buildGameLog } from '../results/cross_game_logger.mjs';
import { DEFAULT_PARAMS, SVF_COMPONENTS } from '../src/engine/evaluate.mjs';
import { U_TYPES } from '../src/engine/uncertainty.mjs';

let fails = 0;
function check(name, cond, extra = '') {
  const ok = !!cond;
  if (!ok) fails++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`);
}

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function sha256(text) {
  // Node crypto is imported lazily to keep the test module simple.
  return globalThis.__crypto.createHash('sha256').update(text, 'utf8').digest('hex').toUpperCase();
}

globalThis.__crypto = await import('node:crypto');

const bounds = { games: 2, plies: 6, depth: 3 };
const log = buildGameLog(bounds);

check('schema/kind', log.schemaVersion === 1 && log.kind === 'cross_game_game_log');
check('factual flags', log.nonBinding === true && log.noEngineBehaviorChange === true &&
  log.noStrengthClaim === true && log.notCertification === true);
check('game count', log.games.length === bounds.games, `got=${log.games.length}`);
check('bounds carried', JSON.stringify(log.bounds) === JSON.stringify(bounds));

check('research flags default off', log.config['research.crossGame.enabled'] === false &&
  log.config['research.crossGame.wireToSearch'] === false &&
  log.config['research.crossGame.onlineUpdate'] === false);
check('ADR 0023: planOrdering stays false', log.config.planOrdering === false);
check('ADR 0022: ttMaxAge stays 0', log.config.ttMaxAge === 0);
check('component registries', JSON.stringify(log.parameters.svfComponents) === JSON.stringify(SVF_COMPONENTS) &&
  JSON.stringify(log.parameters.uncertaintyTypes) === JSON.stringify(U_TYPES));
check('default params hash', log.parameters.canonicalDefaultParamsSha256 === sha256(canonical(DEFAULT_PARAMS)),
  log.parameters.canonicalDefaultParamsSha256);

const allowedTerminal = new Set(['checkmate', 'stalemate', 'seventy-five-move rule',
  'fivefold repetition', 'insufficient material']);
let records = 0;
let legalOk = true;
let finiteOk = true;
let flagOk = true;
let svfOk = true;
let uncOk = true;
let noScalarOk = true;
let ttOk = true;
let repOk = true;
let drawOk = true;
let terminalOk = true;
let planOk = true;

for (const game of log.games) {
  let prevGen = -1;
  check(`${game.gameId}: records present`, game.records.length > 0, `records=${game.records.length}`);
  check(`${game.gameId}: opening hash`, typeof game.openingFenHash === 'string' && game.openingFenHash.length === 64);
  for (const rec of game.records) {
    records++;
    if (!rec.legal || !rec.bestMove || rec.bestMove.length < 4) legalOk = false;
    if (!rec.scoreFinite || typeof rec.score !== 'number') finiteOk = false;
    if (![0, 1, 2].includes(rec.flag)) flagOk = false;
    if (Object.keys(rec.svfVector || {}).join(',') !== SVF_COMPONENTS.join(',') ||
        !Object.values(rec.svfVector || {}).every((v) => Number.isFinite(v))) svfOk = false;
    const uv = rec.uncertaintyVector || {};
    if (Object.keys(uv).join(',') !== U_TYPES.join(',') ||
        !Object.values(uv).every((v) => Number.isFinite(v) && v >= 0 && v <= 1)) uncOk = false;
    if (Object.prototype.hasOwnProperty.call(rec, 'uncertainty')) noScalarOk = false;
    if (!(rec.ttGeneration > prevGen)) ttOk = false;
    prevGen = rec.ttGeneration;
    if (!(rec.repetitionState?.count >= 1) || typeof rec.repetitionState?.isRepetition !== 'boolean') repOk = false;
    if (rec.drawState === 'threefold repetition' || rec.drawState === 'fifty-move rule') drawOk = false;
    if (rec.terminalState && !allowedTerminal.has(rec.terminalState.reason)) terminalOk = false;
    if (!Array.isArray(rec.planIds) || !rec.planIds.every((id) => typeof id === 'string')) planOk = false;
  }
}

check('records exist', records > 0, `records=${records}`);
check('every best move legal', legalOk);
check('every score finite', finiteOk);
check('SEARCH-INV-002 flag in {0,1,2}', flagOk);
check('SVF vector has all components', svfOk);
check('ADR 0019: uncertainty is an 8-component vector', uncOk);
check('ADR 0019: no scalar uncertainty field', noScalarOk);
check('ADR 0022: TT generation advances per search', ttOk);
check('ADR 0016: repetition state sane', repOk);
check('ADR 0020: claimable draws not terminal', drawOk);
check('terminal reasons from rule authority', terminalOk);
check('plans are id-only hypotheses', planOk);

const again = buildGameLog(bounds);
check('deterministic rebuild', JSON.stringify(log) === JSON.stringify(again));
check('no timestamp in log', !Object.prototype.hasOwnProperty.call(log, 'generatedAtUtc'));

console.log(fails ? `\n${fails} FAILED` : '\nCROSS_GAME INVARIANTS OK');
process.exit(fails ? 1 : 0);
