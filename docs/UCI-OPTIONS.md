# UCI options

Generated from the engine's own `uci` reply (`printf 'uci\nquit\n' | node src/engine/index.mjs uci`); regenerate it
when an option is added. Defaults are the shipped values: every option marked **opt-in** is off unless set.

| Option | Type | Default | Range | Notes |
|---|---|---|---|---|
| Hash | spin | 64 | 1–1024 | accepted but **has no effect** (transposition table size is fixed) |
| OwnBook | check | false |  | **opt-in** built-in opening book (src/engine/book.mjs), first 12 full moves, weighted random |
| TT.MaxAge | spin | 0 | 0–10 |  |
| Threads | spin | 1 | 1–64 | Lazy SMP helper threads |
| Eval.KPK | check | false |  | **opt-in** exact K+P vs K bitbase in the evaluation (src/engine/kpk.mjs) |
| Eval.FDPressure | spin | 0 | 0–20 |  |
| Eval.FDAttackWeight | spin | 0 | 0–20 |  |
| Eval.FDPinDiscount | spin | 0 | 0–20 |  |
| Eval.KingZone | spin | 0 | 0–50 |  |
| Eval.KingAttack | spin | 0 | 0–50 |  |
| Eval.PassedKing | spin | 0 | 0–30 |  |
| NMP.Reduction | spin | 3 | 1–6 |  |
| NMP.MaxReduction | spin | 4 | 1–6 |  |
| NMP.MinDepth | spin | 2 | 1–8 |  |
| QSearch.MaxChecks | spin | 4 | 0–16 |  |
| Aspiration.Window | spin | 15 | 10–200 |  |
| Futility.Margin | spin | 120 | 0–400 |  |
| Futility.MaxDepth | spin | 2 | 1–3 |  |
| LMR.Reduction | spin | 1 | 1–4 |  |
| LMR.MaxReduction | spin | 1 | 1–4 |  |
| RFP.Enabled | check | true |  |  |
| RFP.Margin | spin | 120 | 20–200 |  |
| RFP.MaxDepth | spin | 3 | 1–6 |  |
| LMP.Enabled | check | false |  | off by default (A/B only) |
| LMP.MaxDepth | spin | 3 | 1–6 |  |
| LMP.Base | spin | 3 | 1–20 |  |
