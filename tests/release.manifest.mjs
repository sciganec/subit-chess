/**
 * Gate 1 — standalone release-manifest guardrails.
 * Not wired into test:engine/test. No build, tag, push, or release.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { buildReleaseManifest } from '../release/release_manifest.mjs';
import { U_TYPES } from '../src/engine/uncertainty.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let fails = 0;
function check(name, cond, extra = '') {
  const ok = !!cond;
  if (!ok) fails++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`);
}

function sha256(rel) {
  return crypto.createHash('sha256').update(fs.readFileSync(path.join(root, rel))).digest('hex').toUpperCase();
}

const fixedDate = '2026-11-29T00:00:00.000Z';
const manifest = buildReleaseManifest({ buildDateUtc: fixedDate });

check('schema/kind', manifest.schemaVersion === 1 && manifest.kind === 'release_manifest');
check('version matches package.json', manifest.packageVersion === JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version);
check('factual flags', manifest.notCertification === true && manifest.noStrengthClaim === true &&
  manifest.externalAnchorAccepted === false);
check('generator scope flags', manifest.scope.generatorChangesArtifact === false &&
  manifest.scope.generatorRunsBuild === false && manifest.scope.generatorTagsOrPushes === false &&
  manifest.scope.generatorCertifiesRelease === false);
check('no Elo claim note', manifest.notes.some((s) => /No Elo gain claim/.test(s)) &&
  manifest.notes.some((s) => /not human Elo/.test(s)));

const expectedArtifact = `src/subit_chess_v${manifest.packageVersion}.html`;
check('artifact path', manifest.artifact.path === expectedArtifact);
check('artifact sha256', manifest.artifact.sha256 === sha256(expectedArtifact));
check('index copy comparison is real', typeof manifest.indexCopyMatchesArtifact === 'boolean' &&
  manifest.indexCopyMatchesArtifact === (sha256('index.html') === sha256(expectedArtifact)));
check('build command recorded', manifest.buildCommand === 'npm run build');
check('node/platform recorded', typeof manifest.nodeVersion === 'string' &&
  typeof manifest.platform === 'string' && typeof manifest.arch === 'string');
check('commit recorded', typeof manifest.gitCommit === 'string' && manifest.gitCommit.length === 40,
  manifest.gitCommit ?? 'none');

check('fen suites include openings', manifest.fenSuites.some((s) => s.path === 'bench/fens/openings.epd'));
check('fen suite hashes match CHECKSUMS', manifest.fenSuites.every((s) => s.checksumsMatch));
check('all fen sha256 are 64 hex', manifest.fenSuites.every((s) => /^[0-9A-F]{64}$/.test(s.sha256)));
check('parameter hash is 64 hex', /^[0-9A-F]{64}$/.test(manifest.parameters.canonicalSha256));
check('ADR 0022 ttMaxAge stays 0', manifest.parameters.defaults.ttMaxAge === 0);
check('passedKing default stays 0', manifest.parameters.defaults.passedKing === 0);
check('king attack defaults stay 0', manifest.parameters.defaults.kingZone === 0 &&
  manifest.parameters.defaults.kingAttack === 0);
check('uncertainty stays vector-valued', manifest.parameters.defaults.scalarUncertainty === false &&
  JSON.stringify(manifest.parameters.defaults.uncertaintyComponents) === JSON.stringify(U_TYPES) &&
  U_TYPES.length === 8);

check('test commands declared', JSON.stringify(manifest.tests.commands) ===
  JSON.stringify(['npm run test:engine', 'npm run test:app']));
check('no false pass claim', Object.values(manifest.tests.results).every((r) => r.status === 'not-recorded-by-generator'));

const again = buildReleaseManifest({ buildDateUtc: fixedDate });
check('deterministic rebuild with fixed date', JSON.stringify(manifest) === JSON.stringify(again));

const before = sha256(expectedArtifact);
buildReleaseManifest({ buildDateUtc: fixedDate });
check('generator does not touch artifact', sha256(expectedArtifact) === before);

const gitignore = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');
check('generated JSON is gitignored', /^results\/\*\.json$/m.test(gitignore));

console.log(fails ? `\n${fails} FAILED` : '\nRELEASE MANIFEST OK');
process.exit(fails ? 1 : 0);
