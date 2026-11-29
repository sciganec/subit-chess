/**
 * Cross-Game Intelligence Step 4 — predictive-probe guardrails.
 * Standalone research-only test: NOT wired into test:engine.
 */
import { buildProbeReport } from '../results/cross_game_probe.mjs';
import { buildGameLog } from '../results/cross_game_logger.mjs';
import { U_TYPES } from '../src/engine/uncertainty.mjs';

let fails = 0;
function check(name, cond, extra = '') {
  const ok = !!cond;
  if (!ok) fails++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`);
}

const report = buildProbeReport();

check('schema/kind', report.schemaVersion === 1 && report.kind === 'cross_game_probe_report');
check('factual flags', report.nonBinding === true && report.noEngineBehaviorChange === true &&
  report.noStrengthClaim === true && report.notCertification === true && report.notInTestEngine === true);
check('no scalar uncertainty declared', report.method.noScalarUncertainty === true);
check('target is same-FEN depth flip', /SAME FEN/.test(report.method.target));
check('leakage controls recorded', report.method.leakageControls.length === 4 &&
  report.method.leakageControls.some((s) => /no game outcome/.test(s)) &&
  report.method.leakageControls.some((s) => /no future-ply/.test(s)) &&
  report.method.leakageControls.some((s) => /strict no-cycle/.test(s)));
check('no outcome/future feature names', !report.method.featureNames.some((n) =>
  /outcome|future|terminal|result|score/.test(n)),
  `${report.method.featureNames.length} features`);
check('all uncertainty components separate', U_TYPES.every((t) =>
  report.method.featureNames.includes(`uncertainty.${t}`)));
check('no scalar U in features', !report.method.featureNames.includes('uncertainty'));
check('two no-cycle directions', report.splits.length === 2 &&
  /first-24-train__last-24-validate/.test(report.splits[0].name) &&
  /last-24-train__first-24-validate/.test(report.splits[1].name));
check('Step 1 gate recorded as passed', report.gateContext.step1.startsWith('PASSED'));
check('no authorization language', /No ADR, A-B, default change/.test(report.gateContext.authorization));

let splitOk = true;
for (const s of report.splits) {
  for (const key of ['train', 'validation']) {
    const m = s[key];
    if (!Number.isFinite(m.auc) || !Number.isFinite(m.accuracy) || !Number.isFinite(m.flipRate)) splitOk = false;
    if (m.auc < 0 || m.auc > 1 || m.accuracy < 0 || m.accuracy > 1) splitOk = false;
    if (!(m.flipRate > 0 && m.flipRate < 1)) splitOk = false;
  }
  if (!(s.validation.majorityBaselineAccuracy >= 0 && s.validation.seededRandomAuc >= 0)) splitOk = false;
}
check('metrics bounded and finite', splitOk);
check('conservative verdict', ['out-of-sample-signal-both-directions',
  'signal-in-one-direction-only', 'no-out-of-sample-signal'].includes(report.verdict), report.verdict);

const again = buildProbeReport();
check('report deterministically rebuilt', JSON.stringify(report) === JSON.stringify(again));

const defaultLog = buildGameLog({ games: 2, plies: 6, depth: 3 });
check('Step 2 default log unchanged by flip opt-in',
  JSON.stringify(defaultLog.bounds) === JSON.stringify({ games: 2, plies: 6, depth: 3 }) &&
  defaultLog.games.every((g) => g.records.every((r) => !Object.hasOwn(r, 'flipTarget'))));

const flipLog = buildGameLog({ games: 1, plies: 2, depth: 2, withFlipTarget: true });
check('flip target is binary when opted in', flipLog.games.every((g) =>
  g.records.every((r) => r.flipTarget === 0 || r.flipTarget === 1)));

console.log(fails ? `\n${fails} FAILED` : '\nCROSS_GAME PROBE OK');
process.exit(fails ? 1 : 0);
