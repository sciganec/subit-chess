# SUBIT-CHESS — SUBIT-TRIT Integration Specification

**Document:** SUBIT-CHESS-SUBIT-TRIT  
**Version:** 0.1.0  
**Status:** DRAFT · ARCHITECTURE / TELEMETRY PROPOSAL  
**Date:** 29 December 2026  
**Target engine:** SUBIT-CHESS v3.0.20  
**Depends on:** SUBIT-TRIT v0.2.0  
**Principle:** DO NOT COLLAPSE — CONTEXTUALIZE

---

## 0. Purpose

This document defines a conservative integration of SUBIT-TRIT into SUBIT-CHESS.

The objective is to make the engine's morphological changes explicit as dynamic, path-bearing transitions. The first implementation is an observational and analytical layer. It must not change legal chess, evaluation scores, move ordering, alpha-beta pruning, transposition-table identity, or playing strength by implication.

The central object is not merely a pair of chess positions. It is:

1. a real chess transition, identified by the position before the move, the legal move, and the position after it;
2. a pair of endpoint morphological states derived from the engine's context;
3. the set of SUBIT-TRIT two-round trajectories that connect those morphological endpoints.

The route set is retained because endpoint equality does not determine a unique trajectory.

## 1. Normative relationship to SUBIT-64 and SUBIT-TRIT

### 1.1 Canonical systems remain unchanged

Canonical SUBIT-64 remains the product:

`WHO × WHERE × WHEN`

with its canonical alphabets and bit assignments. SUBIT-TRIT v0.2.0 remains the dynamic ordered pair of canonical SUBIT-64 endpoints, encoded by six initial-state bits and six ordered transition trits.

This document does not redefine either system.

### 1.2 The existing chess morphology is a different labelled product

In SUBIT-CHESS v3.0.20, `src/engine/context.mjs` defines:

```text
C_CHESS = I × Z × Φ
I = {QUIET, DEFENCE, ATTACK, PRESSURE}
Z = {GLOBAL, QUEENSIDE, KING, CENTER}
Φ = {OPENING, MIDDLEGAME, ENDGAME, TRANSITION}

|C_CHESS| = 4 × 4 × 4 = 64
```

The context engine also maintains continuous marginal activation profiles `w[4]`, `z[4]`, and `p[4]`. Its `key()` method selects the maximum-activation category on each axis; ties are resolved by the first index because the implementation updates the winner only on a strict greater-than comparison.

The chess labels are not semantically identical to canonical WHO, WHERE, and WHEN. Equal cardinality does not establish semantic identity.

Therefore this specification introduces a strictly local adapter state:

```text
C64 = C_CHESS
```

**C64 is a chess-specific 64-state morphology. It is not a replacement, reinterpretation, or canonical encoding of SUBIT-64.** No claim is made that QUIET means THEY, CENTER means NORTH, or OPENING means SPRING.

A future semantic bridge to canonical SUBIT-64 would require a separately reviewed mapping specification. It is not part of v0.1.0.

### 1.3 Historical specification discrepancy

The existing `docs/spec/SUBIT-CHESS-SPEC.md` describes an earlier 48-cell coarsened model and an older engine lineage. The current v3.0.20 source and README describe the implemented context as 4×4×4 = 64. This integration document follows the current source implementation and does not silently rewrite or erase the historical document. The documentation baseline should be reconciled in a separate, explicit specification-maintenance change.

## 2. C64 endpoint encoding

### 2.1 Stable category indices

The adapter uses the category order already defined in `context.mjs`:

```text
I:
  0 = QUIET
  1 = DEFENCE
  2 = ATTACK
  3 = PRESSURE

Z:
  0 = GLOBAL
  1 = QUEENSIDE
  2 = KING
  3 = CENTER

Φ:
  0 = OPENING
  1 = MIDDLEGAME
  2 = ENDGAME
  3 = TRANSITION
```

The index order is an implementation-level serialization contract. Changing it is a format-breaking change and requires a version increment plus migration tests.

### 2.2 Six-bit adapter word

Each axis index is encoded as an ordinary unsigned two-bit slot:

```text
0 = 00
1 = 01
2 = 10
3 = 11

C64(A) = I[2 bits] || Z[2 bits] || Φ[2 bits]
code6  = 16*i + 4*z + φ
```

The six bits encode the three chess category indices in I, Z, Φ order. They are **not** the canonical SUBIT-64 WHO/WHERE/WHEN bit assignments and are not Belnap evidence pairs.

Example:

```text
I=ATTACK(2), Z=CENTER(3), Φ=ENDGAME(2)
C64 = 10 11 10
code6 = 101110
```

### 2.3 Discrete endpoint versus activation profile

The six-bit C64 code is a discrete endpoint label derived from the three argmax categories. It does not preserve the complete continuous context profile.

Where analysis requires the information discarded by argmax, the record SHOULD additionally retain the twelve marginal activations:

```text
activation = { I:[4], Z:[4], Φ:[4] }
```

These values remain measurements in [0,1], not probabilities; they need not sum to one. They are supplementary evidence and do not alter the C64 endpoint code.

## 3. Reusing the SUBIT-TRIT transition cycle

### 3.1 Local cycle adapter

SUBIT-TRIT v0.2.0 defines the auxiliary cycle index:

```text
ι(T)=0, ι(B)=1, ι(F)=2, ι(N)=3
T → B → F → N → T
```

For C64-TRIT only, the existing category index is mapped to this cycle position:

```text
category index 0 → T
category index 1 → B
category index 2 → F
category index 3 → N
```

This is a deterministic cyclic adapter. The letters T, B, F, N are used as the four local cycle labels defined by SUBIT-TRIT; they do not assert that a chess category is true, false, both, or neither as an evidential proposition.

In particular:
- the Belnap truth and knowledge orders are not used to compute transitions;
- the engine's packed Belnap constants in `belnap.mjs` are not cycle indices;
- the SUBIT-TRIT cycle is an additional transition convention, not a theorem of Belnap-Dunn logic.

### 3.2 Primitive trits

Each local transition operator belongs to:

```text
D = {−, 0, +}
```

with the v0.2.0 orientation:

```text
+ : one forward step T → B → F → N → T
0 : identity
− : one reverse step T → N → F → B → T
```

The operator `0` is identity and must never be confused with the local state `N`.

### 3.3 Two-round path

A C64-TRIT configuration has the same structural shape as SUBIT-TRIT v0.2.0:

```text
X = (A ; T₁ ; T₂)

A  ∈ C64
T₁ ∈ D³
T₂ ∈ D³

M = Δ(A,T₁)
B = Δ(M,T₂)

A --T₁--> M --T₂--> B
```

The three coordinates are I, Z, Φ. Both transition vectors are synchronous across those coordinates.

The final C64 endpoint is derived; it is not an additional field in the minimal representation.

## 4. The chess-move boundary: observed transition versus abstract route

This distinction is normative.

A real chess move is:

```text
P_before --legal move m--> P_after
```

Its morphology endpoints are:

```text
A = C64(computeContext(P_before))
B = C64(computeContext(P_after))
```

The C64-TRIT path is an abstract two-round path from A to B:

```text
A --T₁--> M --T₂--> B
```

Unless an independently observed chess position has exactly the morphology M, **M is a latent morphological intermediate, not a chess position**. It must not be assigned a FEN, treated as a legal board state, or described as a move that occurred.

The real chess move m is retained as provenance attached to the endpoint transition. The abstract path candidates explain possible two-round encodings between the endpoint labels; they do not claim to reconstruct the physical or causal sequence inside one chess move.

A separate future mode may encode an observed sequence of two consecutive chess plies as A→M→B. That mode must validate each observed local transition against D={−,0,+}; it cannot assume every observed one-ply category change is representable by one primitive trit.

## 5. Route multiplicity and candidate preservation

### 5.1 All valid paths are retained

For each observed endpoint pair (A,B), the adapter MUST enumerate every ordered pair (T₁,T₂) satisfying:

```text
Δ(Δ(A,T₁),T₂) = B
```

It MUST NOT silently select one route and discard the others.

For a fixed endpoint pair, let k be the number of coordinates whose endpoint category differs. As in SUBIT-TRIT v0.2.0:

```text
N(A,B) = 3^(3−k) × 2^k

k=0 → 27 routes
k=1 → 18 routes
k=2 → 12 routes
k=3 →  8 routes
```

Thus an endpoint pair has between 8 and 27 valid two-round route candidates.

### 5.2 Candidate paths are not observations

The route set is a mathematically complete set of encodings under the selected cycle convention. It is not evidence that every candidate route actually occurred.

The record MUST distinguish:
- `observed`: the chess move and the two endpoint C64 states;
- `derived_candidates`: the complete set of two-round C64-TRIT paths connecting those endpoints;
- `selected_hypothesis`: an optional route selected by a separately specified inference method.

In v0.1.0, `selected_hypothesis` is null. A deterministic first-route choice for storage convenience is prohibited because it would turn enumeration order into false historical evidence.

### 5.3 Route identity

Two route candidates are distinct if either ordered transition vector differs, even when their endpoints match:

```text
(T₁,T₂) ≠ (T'₁,T'₂)
```

The net displacement determines the final endpoint, but it does not determine the intermediate route. Implementations MUST preserve the ordered pair.

## 6. Suggested record format

The following is a logical schema, not a mandate to store JSON verbatim:

```json
{
  "schema": "subit-chess-trit/0.1",
  "engine": "subit-chess/3.0.20",
  "source": {
    "fen_before": "...",
    "move_uci": "e2e4",
    "fen_after": "...",
    "position_key_before": "...",
    "position_key_after": "..."
  },
  "morphology": {
    "adapter": "C64",
    "axis_order": ["I", "Z", "PHI"],
    "before": {
      "indices": [0, 0, 0],
      "labels": ["QUIET", "GLOBAL", "OPENING"],
      "code6": "000000"
    },
    "after": {
      "indices": [2, 3, 1],
      "labels": ["ATTACK", "CENTER", "MIDDLEGAME"],
      "code6": "101101"
    }
  },
  "activation_before": {
    "I": [0, 0, 0, 0],
    "Z": [0, 0, 0, 0],
    "PHI": [0, 0, 0, 0]
  },
  "activation_after": {
    "I": [0, 0, 0, 0],
    "Z": [0, 0, 0, 0],
    "PHI": [0, 0, 0, 0]
  },
  "trajectory": {
    "semantics": "derived_candidates_not_observed_history",
    "rounds": 2,
    "candidate_count": 0,
    "candidates": [
      {
        "T1": ["0", "+", "−"],
        "T2": ["+", "0", "0"],
        "intermediate_indices": [0, 1, 3]
      }
    ],
    "selected_hypothesis": null
  }
}
```

The zero activation arrays and placeholder strings above illustrate field shape only; production records MUST contain measured values and valid position identifiers. Implementations may use compact binary or typed-array storage, provided the semantics and provenance are preserved.

For a search candidate that has not been played, the source record MUST say `candidate_move` rather than `observed`, and its after-position must be computed by applying the legal move to a reversible search position. It must not be mixed with actual game history.

## 7. Integration boundary in SUBIT-CHESS v3.0.20

### 7.1 Existing modules

The current implementation provides the following integration points:

- `src/engine/context.mjs`: computes the continuous context profile and the discrete `key()` endpoint;
- `src/engine/percept.mjs`: supplies position facts used by context computation;
- `src/engine/core.mjs`: owns legal chess state and make/unmake;
- `src/engine/index.mjs`: owns the Engine facade, position lifecycle, and game history;
- `src/engine/belnap.mjs`: implements Belnap evidence operations and the Ω trace classifier.

The C64-TRIT adapter SHOULD be a pure module with no mutation of Position and no dependency from the chess rules core into Belnap logic.

### 7.2 First implementation stage: telemetry only

The first implementation MUST be observational:

1. Compute C64 before a real move using the existing context pipeline.
2. Apply the legal move through the existing core.
3. Compute C64 after the move.
4. Enumerate all two-round route candidates between the two C64 endpoints.
5. Store the record with move and position provenance.
6. Expose summaries to analysis/debug output without changing engine decisions.

It MUST NOT, in this stage:
- modify evaluation or SVF components;
- change alpha-beta, quiescence, pruning, reductions, or extensions;
- change move ordering or root move selection;
- alter transposition-table keys or bounds;
- alter FEN, repetition, fifty/seventy-five move, or terminal rules;
- use a Belnap truth/knowledge operation as a transition operator;
- claim Elo improvement.

### 7.3 Search-tree policy

Do not enumerate route candidates at every internal alpha-beta node in v0.1.0. The first implementation records played moves and, optionally, root candidate moves for explanation. Full search-tree telemetry is a separate performance experiment.

The existing README explicitly records that structural and context move-ordering bonuses are zeroed after an ablation gate. C64-TRIT MUST NOT reintroduce context ordering indirectly. Any later search use requires a new, isolated ablation.

## 8. Invariants

An implementation conforms to this specification only if:

- **C64-01 — Cardinality:** all 64 triples of category indices are representable.
- **C64-02 — Axis order:** encoding is always I, Z, Φ.
- **C64-03 — Stable labels:** category index-to-label mappings match Section 2.1.
- **C64-04 — Argmax compatibility:** discrete endpoints match `ContextProfile.key()`, including its first-index tie rule.
- **C64-05 — Profile separation:** the 64-vector activation field is not confused with the single discrete C64 endpoint.
- **TRIT-01 — Local cycle:** all 12 local state/operator transitions match SUBIT-TRIT v0.2.0.
- **TRIT-02 — Endpoint correctness:** every enumerated route reaches the requested B.
- **TRIT-03 — Completeness:** candidate count matches 3^(3−k)×2^k for every endpoint pair.
- **TRIT-04 — Route distinction:** different ordered route pairs remain distinct.
- **TRIT-05 — Latent intermediate:** M is never represented as a real FEN unless independently observed as a chess position.
- **LOGIC-01 — Belnap separation:** truth/knowledge operations are not used as cycle arithmetic.
- **CHESS-01 — Rule isolation:** enabling telemetry does not change legal moves, perft, FEN, repetition, or terminal outcomes.
- **SEARCH-01 — Decision isolation:** enabling telemetry alone does not change the selected move, score, nodes, or search bounds in deterministic fixed-depth tests.
- **PROV-01 — Provenance:** observed game moves and hypothetical candidate moves remain distinguishable.

## 9. Verification plan

The adapter should be introduced with independent tests before any search integration.

### 9.1 Pure mathematical tests

1. Enumerate 64 C64 states and verify unique six-bit encodings.
2. Verify all three axis index-to-label mappings.
3. Verify tie handling against `ContextProfile.key()`.
4. Verify the local T/B/F/N cycle and inverse operations.
5. Enumerate all 46,656 abstract C64-TRIT configurations.
6. For all 4,096 ordered C64 endpoint pairs, enumerate route candidates and verify the multiplicity formula.
7. Verify that distinct routes with equal endpoints remain distinct.
8. Verify that the final endpoint is independent of route order while the intermediate state may differ.

### 9.2 Engine non-regression tests

With telemetry disabled and enabled, run the same deterministic positions and compare:
- legal move lists;
- perft counts;
- FEN before and after make/unmake;
- repetition and draw state;
- fixed-depth search move, score, nodes, and principal variation.

Any difference is a failure for the telemetry-only stage.

### 9.3 Strength evaluation gate

Only after correctness and non-regression pass may a separate experiment test whether C64-TRIT-derived features improve decision quality.

That experiment must:
- state one concrete feature hypothesis before running;
- compare baseline against one isolated treatment;
- use the repository's paired, colour-balanced match harness;
- use independent game/position samples and a predeclared stopping rule;
- report W-D-L, score confidence interval, nodes, time, and failure/tactical categories;
- preserve the baseline and revert the feature if the result is inconclusive or negative.

A successful serialization test is not evidence of stronger chess.

## 10. Versioning

- SUBIT-TRIT v0.2.0 remains the normative source for the canonical six-bit/six-trit dynamic-pair structure.
- SUBIT-CHESS C64-TRIT v0.1.0 is an adapter specification over the engine's own 64-cell morphology.
- Changing axis order, category order, index mapping, cycle orientation, route semantics, or provenance rules requires a versioned change.
- A future canonical WHO/WHERE/WHEN bridge must be a separate specification and must not silently reinterpret existing C64 records.

## 11. Open questions

1. Should the engine eventually retain the full activation profile in every move record, or only at root decisions and morphology changes?
2. Should route candidates be stored explicitly, or regenerated from endpoints and a versioned cycle definition?
3. Which route invariant, if any, has predictive value for chess decisions beyond the endpoint and existing SVF/context features?
4. Should a future observed-two-ply mode be added alongside the latent-route mode?
5. What explicit semantic mapping, if any, can connect chess morphology to canonical WHO/WHERE/WHEN without metaphorical substitution?

These questions remain open. No answer is assumed by this draft.

---

## Core statement

```text
SUBIT-CHESS position:
    real chess board + legal state

C64:
    chess-specific 64-state morphology
    I × Z × Φ
    not canonical SUBIT-64

C64-TRIT:
    observed chess move + C64 endpoints
    + complete set of two-round route candidates

The intermediate state is latent unless independently observed.
Distinct routes are preserved.
The search algorithm remains unchanged in the telemetry stage.
```

**END — SUBIT-CHESS SUBIT-TRIT INTEGRATION SPECIFICATION v0.1.0**
