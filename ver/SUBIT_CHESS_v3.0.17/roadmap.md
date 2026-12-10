# Roadmap: підняття Elo в SUBIT-CHESS (evidence-first)

## 0) Принципи / обмеження

- **Жодного Elo/strength claim** без accepted external anchor. `UCI_Elo` ≠ людський Elo.
- **Один кандидат = один ізольований патч = один A/B**. Default-off/default-preserving, поки немає CI-cleared доказу.
- **Gate перед зміною дефолту**: perft CORE OK, `npm run test:engine` PASS, gauntlet 12/12, strict no-cycle A/B; для поведінкових змін — додатковий тактичний/regression набір.
- **ADR-binding**: TT.MaxAge default 0 (ADR 0022), no scalar U(P) (0019), no structural/context ordering (0023), draws/repetition semantics (0016/0020), worker/fallback (0021).
- **Поточний блокер**: 48g d4 strict no-cycle дає CI ~±70..115 Elo — недостатньо для виявлення типових +10..30 Elo.

## Phase 0 — Measurement Power (P0, обов’язково)

| Елемент | Ціль | Gate / критерій | Kill/Stop |
|---|---|---|---|
| A/B потужність | Зробити реальні +20..30 Elo видимими | Для перспективного кандидата: 200-500 ігор, той самий протокол, фіксований opening seed/set; підтверджувальний повторний seed | Якщо дисперсія/час нерелевантні для dev циклу — залишити fixed-depth лише як smoke, не для рішень |
| Протокол | Відтворюваність | strict no-cycle, opening IDs, git HEAD, engine options, TC/depth, seed, artifact JSON | Будь-який run без метаданих — invalid |
| Confirmatory policy | Менше false positives | Сигнал 48g/96g → confirmatory 200+; змінювати default лише якщо CI нижче 0? ні, **CI > 0** і підтверджено повтором/anchor-політикою | Один позитивний малий run не змінює default |
| Baseline | Стабільна точка | Зафіксувати baseline main: bench, gauntlet, tactics, 200g self-play sanity | Baseline drift без пояснення |

**Deliverable:** скрипт/документований протокол “small candidate → smoke 48g → confirm 200g → default decision”.

## Phase 1 — High ROI, низький/середній ризик (P1)

### 1.1 Підтвердження найсильного існуючого сигналу
- **Кандидат:** `see.qsearchPruneMinDepth=1` (і окремо комбінований minDepth1+margin100) — найсильніший lean у CHANGELOG, але CI через 0.
- **Дія:** confirmatory 200-400g, той самий d4 strict no-cycle, потім повторний seed. 
- **Gate:** CI clears 0 у двох незалежних прогонах або pre-registered criterion; без цього default `0`.
- **Kill:** confirmatory CI перекриває 0/негативний lean.

### 1.2 Eval: King safety / attack (default-off)
- **Кандидати:** `eval.kingZone/kingAttack` (параметри вже є, default 0), attacker weights, safe checks, queenless scaling.
- **Чому:** HCE часто отримує найбільший приріст від king safety/threats.
- **Gate:** perft/bench/gauntlet/tactics unchanged or improved where expected; A/B confirmatory. 
- **Kill:** тактичні регресії, негативний confirmatory.

### 1.3 Eval: Threats-lite / passed-pawn detail
- **Кандидати:** `passedProtected`, `passedKing` (вже є, default 0, раніше neutral/inconclusive на strength line — пере-A/B на main з потужністю), rook on 7th, attacked-by-pawn penalties.
- **Gate:** ізольовано по одному терму; no search behavior change except eval.
- **Kill:** шум/негатив на confirmatory.

### 1.4 Move ordering / history
- **Кандидати:** capture history; 1-ply countermove/continuation history (окрема таблиця, обережна вага); history bonus/malus формула.
- **Чому:** більше cutoffs, менше wasted nodes; класичний Stockfish/Fishtest напрям.
- **Gate:** default-off, node-count diagnostic, A/B confirmatory. 
- **Kill:** регресія на tactics або confirmatory негатив.

## Phase 2 — Середній/високий ризик, потенційно більший ефект (P2)

| Кандидат | Очікування | Ризик | Gate |
|---|---|---|---|
| SEE quiet pruning in main search | Менше bad quiets | Тактичні провали | default-off, depth-dependent threshold, mate/tactics suite, confirmatory A/B |
| ProbCut (default-off) | Швидші cutoffs | Пропуск тактики | Ізольована реалізація, вузькі умови, confirmatory |
| Singular extensions | Сильний selective search | Вибух/нестабільність | Дуже обережно, default-off, великі confirmatory |
| LMR table/log tuning (`lmrLog` уже є) | Кращі reductions | Регресії | Порівняти з поточним LMR; confirmatory |
| Eval cache / pawn hash | NPS/глибина, indirect Elo on time | Складність/баги | Bit-identical eval results, perf + fixed-time A/B |
| Time management | Реальна гра | Інший режим тесту | Movetime/clock matches, не fixed-depth only |

## Phase 3 — Великі треки (окремі рішення/ресурси)

| Трек | Потенціал | Вартість | Передумова |
|---|---|---|---|
| **SMP/Lazy SMP** | Середній/великий на час | Висока (JS workers, TT sharing, nondeterminism) | Стабільний single-thread baseline, детермінізм |
| **NNUE** | Найбільший потенціал | Дуже висока (дані, training, inference, формат, вага) | Окремий design doc, legal/data pipeline, benchmark harness |
| **External anchor/match infrastructure** | Дозволяє strength claims | Середня | Погоджений протокол, опонент, логування |

## Backlog (тільки після P0/P1 evidence)

- Passed pawn extensions / recapture extensions (обережно).
- TT replacement/aging експерименти — **тільки A/B, default 0 лишається за ADR 0022**.
- Threat-aware pruning/extension.
- Tuning ваг eval (Texel-like/data-driven) — потребує dataset і стабільного eval API.

## Не робити зараз

- Не змінювати дефолти на основі 48g/96g inconclusive CI.
- Не зливати `origin/v3.0.16` wholesale.
- Не додавати structural/context ordering (ADR 0023).
- Не робити Elo claim без accepted external anchor.

## Пропонований порядок виконання (найближчі 5 кроків)

1. **Confirmatory 200g+** для `see.qsearchPruneMinDepth=1` (окремо від margin combo).  
2. **Додати/узгодити потужний A/B протокол** у docs/bench (smoke/confirm tiers).  
3. **King safety default-off кандидат** (`kingZone/kingAttack`), ізольовано.  
4. **Capture history** default-off кандидат.  
5. **Threats-lite** (attacked by pawn / rook on 7th / hanging) — один терм за раз.  

**Definition of success:** не “багато патчів”, а один CI-cleared, підтверджений, default-ready кандидат без регресій; або чесний kill з записом у `CHANGELOG`.