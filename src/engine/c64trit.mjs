/**
 * C64-TRIT telemetry adapter (docs/spec/SUBIT-CHESS-SUBIT-TRIT-v0.1.md).
 *
 * Pure, observational layer over the chess morphology I x Z x Phi from
 * context.mjs. It does not mutate Position, does not feed evaluation,
 * ordering, pruning or TT identity, and makes no Elo claim (spec §7.2).
 * C64 is a chess-specific 64-state morphology, NOT canonical SUBIT-64 (§1.2).
 * Route candidates are derived encodings between observed endpoints,
 * never observed history (§5.2); the intermediate M is latent (§4).
 */
import { I, Z, PH } from './context.mjs';

export const AXES = [I, Z, PH];
export const TRITS = ['-', '0', '+'];
const DELTA = { '-': 3, '0': 0, '+': 1 }; // Z4 displacement (spec §3.2)

/** Argmax with first-index tie rule, matching ContextProfile.key() (C64-04). */
function top(arr) {
  let best = 0;
  for (let i = 1; i < arr.length; i++) if (arr[i] > arr[best]) best = i;
  return best;
}

/** Discrete C64 endpoint from a ContextProfile: indices, labels, code6. */
export function c64FromProfile(profile) {
  const indices = [top(profile.w), top(profile.z), top(profile.p)];
  return c64FromIndices(indices);
}

export function c64FromIndices(indices) {
  const [i, z, p] = indices;
  const code = 16 * i + 4 * z + p;
  return {
    indices: [i, z, p],
    labels: [I[i], Z[z], PH[p]],
    code6: code.toString(2).padStart(6, '0'),
    code,
  };
}

/** Apply one synchronous transition round T (array of 3 trits) to indices. */
export function applyRound(indices, t) {
  return indices.map((q, axis) => (q + DELTA[t[axis]]) % 4);
}

/**
 * Every ordered two-round route (T1,T2) connecting endpoint A to B (§5.1).
 * Complete enumeration; no route is selected (selected_hypothesis stays null).
 */
export function routeCandidates(aIndices, bIndices) {
  const out = [];
  for (const t1 of allTriples()) {
    const m = applyRound(aIndices, t1);
    for (const t2 of allTriples()) {
      const b = applyRound(m, t2);
      if (b[0] === bIndices[0] && b[1] === bIndices[1] && b[2] === bIndices[2]) {
        out.push({ T1: t1, T2: t2, intermediate_indices: m });
      }
    }
  }
  return out;
}

function allTriples() {
  const out = [];
  for (const a of TRITS) for (const b of TRITS) for (const c of TRITS) out.push([a, b, c]);
  return out;
}

/** Expected candidate count 3^(3-k) * 2^k, k = changed coordinates (§5.1). */
export function expectedRouteCount(aIndices, bIndices) {
  let k = 0;
  for (let axis = 0; axis < 3; axis++) if (aIndices[axis] !== bIndices[axis]) k++;
  return 3 ** (3 - k) * 2 ** k;
}

/**
 * Telemetry record for one observed move (§6). `before`/`after` are
 * ContextProfiles; activations are retained as supplementary evidence (§2.3).
 */
export function telemetryRecord({ fenBefore, moveUci, fenAfter, before, after, candidateMove = false }) {
  const a = c64FromProfile(before);
  const b = c64FromProfile(after);
  const candidates = routeCandidates(a.indices, b.indices);
  return {
    schema: 'subit-chess-trit/0.1',
    source: {
      fen_before: fenBefore,
      ...(candidateMove ? { candidate_move: moveUci } : { move_uci: moveUci }),
      fen_after: fenAfter,
    },
    morphology: {
      adapter: 'C64',
      axis_order: ['I', 'Z', 'PHI'],
      before: { indices: a.indices, labels: a.labels, code6: a.code6 },
      after: { indices: b.indices, labels: b.labels, code6: b.code6 },
    },
    activation_before: { I: [...before.w], Z: [...before.z], PHI: [...before.p] },
    activation_after: { I: [...after.w], Z: [...after.z], PHI: [...after.p] },
    trajectory: {
      semantics: 'derived_candidates_not_observed_history',
      rounds: 2,
      candidate_count: candidates.length,
      candidates,
      selected_hypothesis: null,
    },
  };
}
