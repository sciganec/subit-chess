/**
 * Gate 1 — standalone release-manifest generator.
 *
 * Reads the shipped HTML, FEN suites, package metadata and canonical engine
 * defaults, then writes a machine-readable manifest under results/ (gitignored).
 * It does not build, tag, push, release, or change engine behavior. It also
 * does not certify the release or claim Elo/strength.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { DEFAULT_PARAMS } from '../src/engine/evaluate.mjs';
import { U_TYPES } from '../src/engine/uncertainty.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkgPath = path.join(root, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
const artifactRel = `src/subit_chess_v${pkg.version}.html`;
const outRel = `results/release-manifest.v${pkg.version}.json`;
const outPath = path.join(root, outRel);

const TEST_COMMANDS = ['npm run test:engine', 'npm run test:app'];

function sha256File(rel) {
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) throw new Error(`missing release input: ${rel}`);
  return crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex').toUpperCase();
}

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function sha256Text(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex').toUpperCase();
}

function git(args) {
  try {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

function readFenSuites() {
  const checksumPath = path.join(root, 'bench', 'fens', 'CHECKSUMS');
  const lines = fs.readFileSync(checksumPath, 'utf8').split(/\r?\n/);
  const found = [];
  for (const line of lines) {
    const m = line.match(/^\s*([0-9a-fA-F]{64})\s+(\S+\.epd)\s*$/);
    if (!m) continue;
    const rel = `bench/fens/${m[2]}`;
    const actual = sha256File(rel);
    const expected = m[1].toUpperCase();
    found.push({
      path: rel,
      sha256: actual,
      checksumsSha256: expected,
      checksumsMatch: actual === expected
    });
  }
  if (!found.some((s) => s.path === 'bench/fens/openings.epd')) {
    throw new Error('CHECKSUMS has no openings.epd entry');
  }
  return found;
}

function readTestEvidence(evidencePath) {
  const statuses = {};
  for (const cmd of TEST_COMMANDS) {
    statuses[cmd] = { status: 'not-recorded-by-generator', evidencePath: null };
  }
  if (!evidencePath) return statuses;
  const abs = path.isAbsolute(evidencePath) ? evidencePath : path.join(root, evidencePath);
  if (!fs.existsSync(abs)) {
    for (const cmd of TEST_COMMANDS) statuses[cmd].evidencePath = evidencePath;
    return statuses;
  }
  let data;
  try {
    data = JSON.parse(fs.readFileSync(abs, 'utf8'));
  } catch {
    for (const cmd of TEST_COMMANDS) statuses[cmd].evidencePath = evidencePath;
    return statuses;
  }
  for (const cmd of TEST_COMMANDS) {
    const value = data[cmd] ?? data.tests?.[cmd];
    if (value && typeof value === 'object' && typeof value.status === 'string') {
      statuses[cmd] = { status: value.status, evidencePath };
    } else if (typeof value === 'string') {
      statuses[cmd] = { status: value, evidencePath };
    }
  }
  return statuses;
}

export function buildReleaseManifest(options = {}) {
  const buildDateUtc = options.buildDateUtc ?? process.env.RELEASE_MANIFEST_DATE ?? new Date().toISOString();
  const evidencePath = options.testEvidencePath ?? process.env.RELEASE_MANIFEST_TEST_EVIDENCE ?? null;
  const artifactSha256 = sha256File(artifactRel);
  const indexMatches = fs.existsSync(path.join(root, 'index.html')) &&
    sha256File('index.html') === artifactSha256;
  const canonicalParams = canonical(DEFAULT_PARAMS);
  const fenSuites = readFenSuites();

  return {
    schemaVersion: 1,
    kind: 'release_manifest',
    packageVersion: pkg.version,
    gitCommit: git(['rev-parse', 'HEAD']) ?? process.env.GIT_COMMIT ?? null,
    gitTag: git(['describe', '--tags', '--exact-match', 'HEAD']) ?? process.env.GIT_TAG ?? null,
    buildDateUtc,
    nodeVersion: process.version,
    platform: process.platform,
    arch: process.arch,
    buildCommand: 'npm run build',
    artifact: {
      path: artifactRel,
      sha256: artifactSha256
    },
    indexCopyMatchesArtifact: indexMatches,
    fenSuites,
    parameters: {
      source: 'src/engine/evaluate.mjs#DEFAULT_PARAMS',
      canonicalSha256: sha256Text(canonicalParams),
      defaults: {
        ttMaxAge: DEFAULT_PARAMS.search.ttMaxAge,
        passedKing: DEFAULT_PARAMS.eval.passedKing,
        kingZone: DEFAULT_PARAMS.eval.kingZone,
        kingAttack: DEFAULT_PARAMS.eval.kingAttack,
        uncertaintyComponents: [...U_TYPES],
        scalarUncertainty: false
      }
    },
    tests: {
      commands: [...TEST_COMMANDS],
      results: readTestEvidence(evidencePath)
    },
    scope: {
      generatorChangesArtifact: false,
      generatorRunsBuild: false,
      generatorTagsOrPushes: false,
      generatorCertifiesRelease: false
    },
    notCertification: true,
    noStrengthClaim: true,
    externalAnchorAccepted: false,
    notes: [
      'Not a release certification.',
      'No Elo gain claim without accepted external anchor.',
      'UCI_Elo is Stockfish limited-strength mode, not human Elo.',
      'Generated manifest is gitignored; no release behavior is wired in.'
    ]
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const manifest = buildReleaseManifest();
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`release_manifest: wrote ${outRel}`);
  console.log(`version=${manifest.packageVersion} commit=${manifest.gitCommit ?? 'none'}`);
  console.log(`artifact=${manifest.artifact.sha256} indexCopyMatchesArtifact=${manifest.indexCopyMatchesArtifact}`);
  console.log(`fenSuites=${manifest.fenSuites.length} checksumsMatch=${manifest.fenSuites.every((s) => s.checksumsMatch)}`);
  console.log('notCertification=true noStrengthClaim=true');
}
