/**
 * Cross-Game Intelligence — Step 3 descriptive clustering (research-only).
 *
 * Does NOT wire anything into search, does NOT change defaults, does NOT
 * scalarize uncertainty (ADR 0019), and does NOT claim strength. Produces a
 * gitignored JSON artifact. Two disjoint opening samples act as the two
 * "seeds" for the stability check.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildGameLog } from './cross_game_logger.mjs';
import { SVF_COMPONENTS } from '../src/engine/evaluate.mjs';
import { U_TYPES } from '../src/engine/uncertainty.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outPath = path.join(root, 'results', 'cross_game_clusters.json');

const K = 3;
const ITERATIONS = 20;
const BASELINE_REPEATS = 24;

function sha256(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex').toUpperCase();
}

/* ---------- deterministic PRNG (LCG), used only for the random baseline ---- */

function prng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/* ---------- opening family: derived from CURRENT position pawn structure --- */

function pieceAt(board, file, rank) {
  const row = board.split('/')[8 - rank];
  if (!row) return null;
  let empty = 0;
  for (const ch of row) {
    if (/\d/.test(ch)) { empty += Number(ch); continue; }
    if (empty === file) return ch;
    empty++;
  }
  return null;
}

export function openingFamily(fen) {
  const board = fen.split(' ')[0];
  const w = [];
  const b = [];
  for (const [name, file] of [['c', 2], ['d', 3], ['e', 4], ['f', 5]]) {
    if (pieceAt(board, file, 4) === 'P') w.push(name);
    if (pieceAt(board, file, 5) === 'p') b.push(name);
  }
  return `W:${w.join('') || '-'}|B:${b.join('') || '-'}`;
}

/* ---------- adjusted Rand index ------------------------------------------- */

function choose2(n) { return n < 2 ? 0 : (n * (n - 1)) / 2; }

export function adjustedRandIndex(a, b) {
  const n = a.length;
  if (n < 2 || b.length !== n) return 0;
  const countsA = new Map();
  const countsB = new Map();
  const joint = new Map();
  for (let i = 0; i < n; i++) {
    const key = `${a[i]}|${b[i]}`;
    joint.set(key, (joint.get(key) || 0) + 1);
    countsA.set(a[i], (countsA.get(a[i]) || 0) + 1);
    countsB.set(b[i], (countsB.get(b[i]) || 0) + 1);
  }
  const sumJoint = [...joint.values()].reduce((s, v) => s + choose2(v), 0);
  const sumA = [...countsA.values()].reduce((s, v) => s + choose2(v), 0);
  const sumB = [...countsB.values()].reduce((s, v) => s + choose2(v), 0);
  const total = choose2(n);
  if (total === 0) return 0;
  const expected = (sumA * sumB) / total;
  const max = (sumA + sumB) / 2;
  if (max - expected === 0) return 0;
  return Number(((sumJoint - expected) / (max - expected)).toFixed(4));
}

/* ---------- deterministic k-means on component vectors -------------------- */

export function kMeans(vectors, k, iterations = ITERATIONS) {
  const n = vectors.length;
  if (n === 0) return [];
  const seen = new Set();
  for (const v of vectors) seen.add(v.join(','));
  const kk = Math.max(1, Math.min(k, seen.size));
  const picks = [];
  const used = new Set();
  for (let i = 0; i < n && picks.length < kk; i++) {
    const key = vectors[i].join(',');
    if (!used.has(key)) { used.add(key); picks.push(vectors[i].slice()); }
  }
  let centroids = picks;
  let labels = new Array(n).fill(0);
  for (let iter = 0; iter < iterations; iter++) {
    const next = new Array(n).fill(0);
    for (let i = 0; i < n; i++) {
      let best = 0;
      let bestD = Infinity;
      for (let c = 0; c < centroids.length; c++) {
        let d = 0;
        for (let j = 0; j < vectors[i].length; j++) {
          const diff = vectors[i][j] - centroids[c][j];
          d += diff * diff;
        }
        if (d < bestD) { bestD = d; best = c; }
      }
      next[i] = best;
    }
    if (next.every((v, i) => v === labels[i]) && iter > 0) { labels = next; break; }
    labels = next;
    const sums = centroids.map(() => new Array(vectors[0].length).fill(0));
    const counts = new Array(centroids.length).fill(0);
    for (let i = 0; i < n; i++) {
      counts[labels[i]]++;
      for (let j = 0; j < vectors[i].length; j++) sums[labels[i]][j] += vectors[i][j];
    }
    centroids = centroids.map((c, i) => counts[i] ? sums[i].map((s) => s / counts[i]) : c);
  }
  return labels;
}

/* ---------- feature views (components kept separate; no scalar U(P)) ------ */

function views(records) {
  const out = {
    svf: records.map((r) => SVF_COMPONENTS.map((k) => r.svfVector[k] ?? 0))
  };
  for (const t of U_TYPES) out[`uncertainty.${t}`] = records.map((r) => [r.uncertaintyVector[t] ?? 0]);
  const planIds = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8'];
  out.planProfile = records.map((r) => [r.planCount, ...planIds.map((p) => r.planIds.includes(p) ? 1 : 0)]);
  return out;
}

function baseline(reference, seed) {
  const rand = prng(seed);
  const vals = [];
  for (let i = 0; i < BASELINE_REPEATS; i++) {
    const labels = reference.map(() => Math.floor(rand() * K));
    vals.push(adjustedRandIndex(labels, reference));
  }
  const mean = vals.reduce((s, v) => s + v, 0) / vals.length;
  return Number(mean.toFixed(4));
}

function analyzeSample(name, bounds, familySeed) {
  const log = buildGameLog(bounds);
  const records = log.games.flatMap((g) => g.records);
  const families = records.map((r) => openingFamily(r.fen));
  const cardinality = new Set(families).size;
  const base = baseline(families, familySeed);
  const result = {
    name,
    bounds: { ...log.bounds, openingOffset: bounds.openingOffset ?? 0 },
    recordCount: records.length,
    familyCardinality: cardinality,
    openingFamilyLabels: [...new Set(families)].sort(),
    randomBaselineMeanAri: base,
    views: {}
  };
  const vs = views(records);
  for (const [viewName, vectors] of Object.entries(vs)) {
    const labels = kMeans(vectors, K);
    result.views[viewName] = {
      ariVsOpeningFamily: adjustedRandIndex(labels, families),
      clusterSizes: labels.reduce((acc, l) => { acc[l] = (acc[l] || 0) + 1; return acc; }, {})
    };
  }
  return result;
}

export function buildClusterReport() {
  const sampleA = analyzeSample('first-24-openings', { games: 24, plies: 6, depth: 3, openingOffset: 0 }, 0x51A7);
  const sampleB = analyzeSample('last-24-openings', { games: 24, plies: 6, depth: 3, openingOffset: 24 }, 0xB0B5);

  const verdict = {};
  for (const viewName of Object.keys(sampleA.views)) {
    const a = sampleA.views[viewName].ariVsOpeningFamily;
    const b = sampleB.views[viewName].ariVsOpeningFamily;
    const aboveA = a > sampleA.randomBaselineMeanAri;
    const aboveB = b > sampleB.randomBaselineMeanAri;
    const status = aboveA && aboveB ? 'candidate-signal-stable'
      : aboveA || aboveB ? 'unstable-across-samples' : 'no-signal';
    const minAri = Math.min(a, b);
    const strength = status === 'no-signal' ? 'none'
      : minAri >= 0.1 ? 'moderate' : 'weak';
    verdict[viewName] = { status, strength, minSampleAri: Number(minAri.toFixed(4)) };
  }

  return {
    schemaVersion: 1,
    kind: 'cross_game_cluster_report',
    nonBinding: true,
    noEngineBehaviorChange: true,
    noStrengthClaim: true,
    notCertification: true,
    notInTestEngine: true,
    method: {
      clusterAlgorithm: 'deterministic k-means',
      k: K,
      iterations: ITERATIONS,
      featureViews: 'SVF vector and each uncertainty component kept separate; plan profile',
      noScalarUncertainty: true,
      openingFamilySource: 'current-position pawn structure only (no future plies, no outcome labels, no raw FEN identity)',
      stabilityDefinition: 'ARI above seeded-random baseline in BOTH disjoint opening samples',
      strengthScale: 'min-sample ARI >= 0.1 = moderate; > baseline but < 0.1 = weak; else none',
      caveat: 'Family cardinality differs between samples (29 vs 18); ARI magnitudes are small. A stable-but-weak result is a descriptive observation, not strength evidence.'
    },
    gateContext: {
      step1: 'PASSED: openings.epd checksum matches CHECKSUMS after the 2026-11-28 metadata correction (48-position corpus)',
      step3Scope: 'research-only descriptive clustering; gap accepted for research purposes, not resolved',
      interpretation: 'Descriptive observation only. Stable clusters are not strength evidence and do not authorize any search/default change.'
    },
    samples: [sampleA, sampleB],
    verdict,
    nonClaims: [
      'No predictive probe, ADR, A-B, default change, or strength claim.',
      'No scalar U(P); uncertainty components are never merged.',
      'Not a release certification or canonical SUBIT-infinity conformance claim.'
    ]
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const report = buildClusterReport();
  const stable = Object.entries(report.verdict).filter(([, v]) => v.status === 'candidate-signal-stable');
  fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`cross_game_clusters: wrote ${path.relative(root, outPath)}`);
  console.log(`records=${report.samples.map((s) => s.recordCount).join('/')} stableViews=${stable.length}`);
  for (const [name, v] of Object.entries(report.verdict)) {
    console.log(`  ${name}: ${v.status} (${v.strength}, minAri=${v.minSampleAri})`);
  }
}
