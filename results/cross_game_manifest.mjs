/**
 * Cross-Game Intelligence — provenance manifest generator (research-only).
 *
 * Read-only research artifact. Does not import search/driver code, does not
 * change engine defaults, and does not claim strength. Produces a non-binding
 * JSON manifest for Step 1 of the research roadmap.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { DEFAULT_PARAMS } from '../src/engine/evaluate.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outPath = path.join(root, 'results', 'cross_game_manifest.json');

function sha256File(rel) {
  const abs = path.join(root, rel);
  const buf = fs.readFileSync(abs);
  return crypto.createHash('sha256').update(buf).digest('hex').toUpperCase();
}

function sha256Text(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex').toUpperCase();
}

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function git(args) {
  try {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

const HEAD = git(['rev-parse', 'HEAD']) || process.env.GIT_COMMIT || null;
const TAG = git(['describe', '--tags', '--exact-match', 'HEAD']) || null;
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const openings = path.join(root, 'bench', 'fens', 'openings.epd');
const openingText = fs.readFileSync(openings, 'utf8');
const openingLines = openingText.split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith('#')).length;
const openingActual = sha256File('bench/fens/openings.epd');
const checksumText = fs.readFileSync(path.join(root, 'bench', 'fens', 'CHECKSUMS'), 'utf8');
const checksumMatch = checksumText.match(/^\s*([0-9a-fA-F]{64})\s+openings\.epd\s*$/m);
const openingExpectedInChecksums = checksumMatch ? checksumMatch[1].toUpperCase() : null;
const openingChecksumsMatch = openingExpectedInChecksums === openingActual;
const lastOpeningCommit = git(['log', '-1', '--format=%H', '--', 'bench/fens/openings.epd']);
const lastChecksumsCommit = git(['log', '-1', '--format=%H', '--', 'bench/fens/CHECKSUMS']);

const manifest = {
  schemaVersion: 1,
  kind: 'cross_game_manifest',
  generatedAtUtc: new Date().toISOString(),
  nonBinding: true,
  noEngineBehaviorChange: true,
  noStrengthClaim: true,
  notCertification: true,
  scope: {
    gameType: 'standard-chess-only',
    intent: 'read-only-research',
    onlineLearning: false,
    crossVariantTransfer: false,
    ttCrossRootReuse: false,
    wiredIntoShippedSearch: false
  },
  provenance: {
    gitCommit: HEAD,
    gitTag: TAG,
    packageVersion: version,
    nodeVersion: process.version,
    platform: process.platform,
    arch: process.arch
  },
  researchConfig: {
    'research.crossGame.enabled': false,
    'research.crossGame.wireToSearch': false,
    'research.crossGame.onlineUpdate': false
  },
  corpus: {
    'bench/fens/openings.epd': {
      sha256: openingActual,
      expectedInChecksums: openingExpectedInChecksums,
      checksumsMatch: openingChecksumsMatch,
      nonCommentLines: openingLines,
      lastContentCommit: lastOpeningCommit,
      checksumsFileLastCommit: lastChecksumsCommit,
      driftNote: openingChecksumsMatch ? null : 'CHECKSUMS entry predates the 48-position expansion of openings.epd; treated as a Gate 1 provenance gap, not modified here.'
    },
    'bench/fens/CHECKSUMS': {
      sha256: sha256File('bench/fens/CHECKSUMS')
    }
  },
  parameters: {
    source: 'src/engine/evaluate.mjs',
    sourceSha256: sha256File('src/engine/evaluate.mjs'),
    canonicalDefaultParamsSha256: sha256Text(canonical(DEFAULT_PARAMS))
  },
  engineSourceHashes: {
    'src/engine/index.mjs': sha256File('src/engine/index.mjs'),
    'src/engine/core.mjs': sha256File('src/engine/core.mjs'),
    'src/engine/search.mjs': sha256File('src/engine/search.mjs'),
    'src/engine/evaluate.mjs': sha256File('src/engine/evaluate.mjs'),
    'src/engine/smp.mjs': sha256File('src/engine/smp.mjs')
  },
  baseline: {
    suite: 'npm run test:engine',
    result: 'PASS',
    recordedIn: 'docs/VERIFICATION_SNAPSHOT_v3.0.17.md',
    note: 'Baseline copied from current factual snapshot; not re-run by this generator.'
  },
  adrGuardrails: ['0016', '0019', '0020', '0021', '0022', '0023'],
  excludedUserOwnedPaths: [
    'docs/theory/* deletions',
    'docs/theory/old/',
    'docs/theory/scfa/',
    'docs/theory/scl/',
    'ver/SUBIT_CHESS_v3.0.17/'
  ],
  nonClaims: [
    'Not a release certification.',
    'Not a canonical SUBIT-∞ conformance claim.',
    'No Elo gain or strength claim.',
    'No accepted external anchor.',
    'Not permission to change defaults or wire cross-game context into search.'
  ]
};

fs.writeFileSync(outPath, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`cross_game_manifest: wrote ${path.relative(root, outPath)}`);
console.log(`head=${HEAD || 'unknown'} version=${version} openingsSha256=${manifest.corpus['bench/fens/openings.epd'].sha256}`);
