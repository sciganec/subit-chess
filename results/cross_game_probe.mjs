/**
 * Cross-Game Intelligence — Step 4 read-only predictive probe (research-only).
 *
 * Strict no-cycle split: train on one disjoint opening sample, validate on the
 * other, then swap. Target is a SAME-position depth-flip label (depth d vs d+1
 * best move); no future plies, no game outcomes, no scalar U(P), no shipped
 * behavior change, no strength claim.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildGameLog } from './cross_game_logger.mjs';
import { SVF_COMPONENTS } from '../src/engine/evaluate.mjs';
import { U_TYPES } from '../src/engine/uncertainty.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outPath = path.join(root, 'results', 'cross_game_probe.json');

const EPOCHS = 240;
const LEARNING_RATE = 0.08;
const L2 = 1e-4;

function sha256(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex').toUpperCase();
}

function prng(seed) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

/* ---------------------- features (current position only) ------------------ */

const FEATURE_NAMES = [
  ...SVF_COMPONENTS.map((k) => `svf.${k}`),
  ...U_TYPES.map((k) => `uncertainty.${k}`),
  'plan.count',
  ...['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8'].map((p) => `plan.${p}`)
];

function rawFeatures(rec) {
  return [
    ...SVF_COMPONENTS.map((k) => rec.svfVector[k] ?? 0),
    ...U_TYPES.map((k) => rec.uncertaintyVector[k] ?? 0),
    rec.planCount,
    ...['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8'].map((p) => rec.planIds.includes(p) ? 1 : 0)
  ];
}

function normalize(train, test) {
  const d = train[0].length;
  const mean = new Array(d).fill(0);
  for (const row of train) for (let j = 0; j < d; j++) mean[j] += row[j] / train.length;
  const std = new Array(d).fill(0);
  for (const row of train) for (let j = 0; j < d; j++) std[j] += (row[j] - mean[j]) ** 2 / train.length;
  const scale = std.map((v) => Math.sqrt(v) < 1e-9 ? 1 : Math.sqrt(v));
  return {
    train: train.map((row) => row.map((v, j) => (v - mean[j]) / scale[j])),
    test: test.map((row) => row.map((v, j) => (v - mean[j]) / scale[j])),
    mean,
    scale
  };
}

/* ---------------------- deterministic logistic regression ----------------- */

function sigmoid(z) { return z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z)); }

function trainModel(rows, labels, d) {
  const w = new Array(d).fill(0);
  let b = 0;
  for (let epoch = 0; epoch < EPOCHS; epoch++) {
    const grad = new Array(d).fill(0);
    let gb = 0;
    for (let i = 0; i < rows.length; i++) {
      const p = sigmoid(b + rows[i].reduce((s, v, j) => s + v * w[j], 0));
      const err = p - labels[i];
      gb += err;
      for (let j = 0; j < d; j++) grad[j] += err * rows[i][j];
    }
    const n = rows.length;
    b -= LEARNING_RATE * (gb / n);
    for (let j = 0; j < d; j++) w[j] -= LEARNING_RATE * (grad[j] / n + L2 * w[j]);
  }
  return { w, b };
}

function score(row, model) {
  return sigmoid(model.b + row.reduce((s, v, j) => s + v * model.w[j], 0));
}

/* ---------------------- metrics ------------------------------------------- */

function auc(scores, labels) {
  const pos = []; const neg = [];
  for (let i = 0; i < labels.length; i++) (labels[i] === 1 ? pos : neg).push(scores[i]);
  if (!pos.length || !neg.length) return 0.5;
  const all = scores.map((s, i) => ({ s, i })).sort((a, b) => a.s - b.s);
  const ranks = new Array(all.length).fill(0);
  let k = 0;
  while (k < all.length) {
    let end = k;
    while (end + 1 < all.length && all[end + 1].s === all[k].s) end++;
    const avg = (k + end) / 2 + 1;
    for (let t = k; t <= end; t++) ranks[all[t].i] = avg;
    k = end + 1;
  }
  const rankSumPos = pos.reduce((s, value) => s + ranks[scores.indexOf(value)], 0);
  return Number((((rankSumPos - pos.length * (pos.length + 1) / 2) / (pos.length * neg.length))).toFixed(4));
}

function accuracy(scores, labels, threshold = 0.5) {
  if (!labels.length) return 0;
  const hit = labels.reduce((n, y, i) => n + ((scores[i] >= threshold ? 1 : 0) === y ? 1 : 0), 0);
  return Number((hit / labels.length).toFixed(4));
}

function evaluate(trainRecs, testRecs, seed) {
  const trainRaw = trainRecs.map(rawFeatures);
  const testRaw = testRecs.map(rawFeatures);
  const n = normalize(trainRaw, testRaw);
  const d = n.train[0].length;
  const model = trainModel(n.train, trainRecs.map((r) => r.flipTarget), d);
  const trainScores = n.train.map((row) => score(row, model));
  const testScores = n.test.map((row) => score(row, model));
  const yTrain = trainRecs.map((r) => r.flipTarget);
  const yTest = testRecs.map((r) => r.flipTarget);
  const majority = yTrain.reduce((a, v) => a + v, 0) >= yTrain.length / 2 ? 1 : 0;

  const rand = prng(seed);
  const randomScores = yTest.map(() => rand());

  return {
    train: {
      records: yTrain.length,
      positives: yTrain.reduce((a, v) => a + v, 0),
      flipRate: Number((yTrain.reduce((a, v) => a + v, 0) / yTrain.length).toFixed(4)),
      accuracy: accuracy(trainScores, yTrain),
      auc: auc(trainScores, yTrain)
    },
    validation: {
      records: yTest.length,
      positives: yTest.reduce((a, v) => a + v, 0),
      flipRate: Number((yTest.reduce((a, v) => a + v, 0) / yTest.length).toFixed(4)),
      accuracy: accuracy(testScores, yTest),
      auc: auc(testScores, yTest),
      majorityBaselineAccuracy: accuracy(yTest.map(() => majority), yTest),
      seededRandomAuc: auc(randomScores, yTest)
    },
    model: {
      epochs: EPOCHS,
      learningRate: LEARNING_RATE,
      l2: L2,
      parameters: d,
      weightsHash: sha256(JSON.stringify(model))
    }
  };
}

function sample(offset) {
  const log = buildGameLog({ games: 24, plies: 6, depth: 3, openingOffset: offset, withFlipTarget: true });
  const records = log.games.flatMap((g) => g.records);
  if (!records.every((r) => r.flipTarget === 0 || r.flipTarget === 1)) {
    throw new Error('missing or invalid flipTarget');
  }
  return { offset, bounds: log.bounds, records };
}

export function buildProbeReport() {
  const a = sample(0);
  const b = sample(24);
  const ab = evaluate(a.records, b.records, 0xA11CE);
  const ba = evaluate(b.records, a.records, 0xB0BA);

  const clearA = ab.validation.auc > ab.validation.seededRandomAuc + 0.05 &&
    ab.validation.accuracy > ab.validation.majorityBaselineAccuracy;
  const clearB = ba.validation.auc > ba.validation.seededRandomAuc + 0.05 &&
    ba.validation.accuracy > ba.validation.majorityBaselineAccuracy;

  return {
    schemaVersion: 1,
    kind: 'cross_game_probe_report',
    nonBinding: true,
    noEngineBehaviorChange: true,
    noStrengthClaim: true,
    notCertification: true,
    notInTestEngine: true,
    method: {
      target: 'flipTarget = 1 when best move at depth d+1 differs from depth d, both from the SAME FEN',
      leakageControls: [
        'no game outcome labels',
        'no future-ply features',
        'no raw FEN identity in features',
        'strict no-cycle: train on one disjoint opening sample, validate on the other, then swap'
      ],
      model: 'deterministic L2 logistic regression',
      featureNames: FEATURE_NAMES,
      noScalarUncertainty: true,
      interpretation: 'Read-only probe. AUC above baseline is a descriptive observation, not strength evidence.'
    },
    gateContext: {
      step1: 'PASSED: openings.epd checksum matches CHECKSUMS after the 2026-11-28 metadata correction (48-position corpus)',
      step3: 'PASSED with weak signal only; not strength evidence',
      authorization: 'No ADR, A-B, default change, or strength claim authorized by this probe.'
    },
    splits: [
      { name: 'first-24-train__last-24-validate', ...ab },
      { name: 'last-24-train__first-24-validate', ...ba }
    ],
    verdict: clearA && clearB ? 'out-of-sample-signal-both-directions'
      : clearA || clearB ? 'signal-in-one-direction-only' : 'no-out-of-sample-signal',
    nonClaims: [
      'No shipped move choice is changed.',
      'No scalar U(P); uncertainty components stay separate.',
      'No Elo or strength claim; no accepted external anchor.'
    ]
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const report = buildProbeReport();
  fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`cross_game_probe: wrote ${path.relative(root, outPath)}`);
  console.log(`verdict=${report.verdict}`);
  for (const s of report.splits) {
    console.log(`  ${s.name}: trainAUC=${s.train.auc} valAUC=${s.validation.auc} ` +
      `acc=${s.validation.accuracy} majority=${s.validation.majorityBaselineAccuracy} ` +
      `randomAUC=${s.validation.seededRandomAuc} flipRate=${s.validation.flipRate}`);
  }
}
