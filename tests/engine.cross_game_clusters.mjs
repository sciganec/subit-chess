/**
 * Cross-Game Intelligence Step 3 — descriptive clustering guardrails.
 *
 * Standalone research-only test: NOT wired into test:engine. Validates the
 * generated Step 3 report without changing engine behavior or defaults.
 */
import { buildClusterReport, openingFamily, adjustedRandIndex, kMeans } from '../results/cross_game_clusters.mjs';
import { buildGameLog } from '../results/cross_game_logger.mjs';
import { U_TYPES } from '../src/engine/uncertainty.mjs';

let fails = 0;
function check(name, cond, extra = '') {
  const ok = !!cond;
  if (!ok) fails++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`);
}

const report = buildClusterReport();

check('schema/kind', report.schemaVersion === 1 && report.kind === 'cross_game_cluster_report');
check('factual flags', report.nonBinding === true && report.noEngineBehaviorChange === true &&
  report.noStrengthClaim === true && report.notCertification === true && report.notInTestEngine === true);
check('no scalar uncertainty declared', report.method.noScalarUncertainty === true);
check('two disjoint samples', report.samples.length === 2, `n=${report.samples.length}`);
check('sample record counts', report.samples.every((s) => s.recordCount === 144),
  report.samples.map((s) => s.recordCount).join('/'));
check('sample bounds present', report.samples[0].bounds.openingOffset === 0 &&
  report.samples[1].bounds.openingOffset === 24);
check('Step 1 gate recorded as passed', report.gateContext.step1.startsWith('PASSED'));
check('no strength authorization', /not strength evidence/.test(report.gateContext.interpretation));

const forbidden = ['outcome', 'future', 'score', 'terminal', 'result', 'elo'];
const reportText = JSON.stringify(report);
check('no outcome/future/score leakage keys', !forbidden.some((k) => Object.prototype.hasOwnProperty.call(report, k)));
check('family label has no raw FEN/outcome', report.samples.every((s) =>
  s.openingFamilyLabels.every((l) => /^W:[cdef-]*\|B:[cdef-]*$/.test(l))));

const fen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1';
check('family derived deterministically from current FEN', openingFamily(fen) === openingFamily(fen),
  openingFamily(fen));
check('family is structural, not identity', !openingFamily(fen).includes('/') && !openingFamily(fen).includes('KQkq'));

const viewCount = Object.keys(report.samples[0].views).length;
check('SVF + 8 uncertainty components + plan profile views', viewCount === 10, `views=${viewCount}`);
check('all U_TYPES have a separate view', U_TYPES.every((t) =>
  Object.hasOwn(report.samples[0].views, `uncertainty.${t}`) &&
  Object.hasOwn(report.samples[1].views, `uncertainty.${t}`)));

let verdictOk = true;
let noScalarView = true;
for (const [name, v] of Object.entries(report.verdict)) {
  if (!['candidate-signal-stable', 'unstable-across-samples', 'no-signal'].includes(v.status)) verdictOk = false;
  if (!['none', 'weak', 'moderate'].includes(v.strength)) verdictOk = false;
  if (typeof v.minSampleAri !== 'number') verdictOk = false;
  if (Object.hasOwn(v, 'scalarU')) noScalarView = false;
}
check('verdict shape', verdictOk);
check('no scalar U produced per uncertainty view', noScalarView);

check('ARI identical labels = 1', adjustedRandIndex(['a', 'a', 'b', 'b'], ['a', 'a', 'b', 'b']) === 1);
check('ARI no false signal on singletons', adjustedRandIndex(['a'], ['b']) === 0);
check('kMeans is deterministic', JSON.stringify(kMeans([[0], [0], [1], [1]], 2)) ===
  JSON.stringify(kMeans([[0], [0], [1], [1]], 2)));

const again = buildClusterReport();
check('report deterministically rebuilt', JSON.stringify(report) === JSON.stringify(again));

const loggerDefaults = buildGameLog({ games: 2, plies: 6, depth: 3 });
check('Step 2 logger default bounds unchanged', JSON.stringify(loggerDefaults.bounds) ===
  JSON.stringify({ games: 2, plies: 6, depth: 3 }));

console.log(fails ? `\n${fails} FAILED` : '\nCROSS_GAME CLUSTERS OK');
process.exit(fails ? 1 : 0);
