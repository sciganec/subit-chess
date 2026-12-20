# AGENT B — PERFORMANCE RESEARCH v1.0 (SUBIT-CHESS)

- **Репозиторій:** `sciganec/subit-chess`; **гілка:** `main`; **commit:** `d400a74372200c5227c5cf03c342c12f9709bca3`
- **Дата перевірки:** 2026-12-19. **Режим:** READ-ONLY, статичний аналіз. Рушій, тести, benchmark-и, матчі, SPRT і профілювання **не запускалися**.
- **Досліджені файли:** `src/engine/core.mjs`, `evaluate.mjs`, `search.mjs`, `smp.mjs`, `smp_worker.mjs`, `index.mjs` (фрагменти), `bench/match.mjs`, `bench/match_worker.mjs`, `docs/ROADMAP.md`, `docs/AUDIT_2026-12-17.md`, `CHANGELOG.md`, `package.json`.
- **Обмеження:** усі NPS-числа нижче — `SUPPORTED BY REPOSITORY EVIDENCE` (reported-not-verified): вони взяті з документів репозиторію, машина/умови не завжди вказані, незалежно не відтворювалися. Оцінки ефекту оптимізацій — `HYPOTHESIS`, якщо не зазначено інше.
- **LOCAL_NETWORK_ACCESS: NONE. CODE_CHANGES: NONE. EXPERIMENTS: NONE.**

## 0. Головний висновок

`CONFIRMED FROM REPOSITORY`: ціль «350k+ NPS» у досліджених документах репозиторію **не зафіксована** (пошук по `docs/ROADMAP.md`, `CHANGELOG.md`, `readme.md`); це зовнішній орієнтир завдання. Базова лінія при цьому **неоднозначна** (`CONFLICTED`/`UNKNOWN`):

| Reported NPS | Контекст | Джерело |
|---|---|---|
| ~180k | профіль depth 8, 8 позицій | `docs/AUDIT_2026-12-17.md:24` |
| ~174.6k `base` / ~173.0k `noqchecks` | Gate 6, одна позиція, 3 прогони | `docs/ROADMAP.md:312-313`, `CHANGELOG.md:475-476` |
| ~152k `base` / ~162k `noqchecks` | 2026-11-21, після A1 quiet checks | `docs/ROADMAP.md:420-422` |
| ≈290k | lazy-selection спроба, «either way» | `docs/ROADMAP.md:85`, `CHANGELOG.md:172` |

Отже потрібний коефіцієнт до 350k — від **1.21×** (від 290k) до **1.94×** (від 180k) або **2.30×** (від 152k). Без зафіксованого протоколу (позиції, глибина/вузли, машина, Node/V8, конфіг, warmup) твердження «досягнуто 350k» неперевірне. Перший крок — не оптимізація, а **заморожений NPS-протокол** (§7).

`HYPOTHESIS` (обґрунтована Amdahl-аналізом §3): жодна окрема мікрооптимізація і навіть bitboard-переписування лише attack-функцій не дають ~1.94×. Реалістичні шляхи: (а) пакет allocation-free + incremental eval + дешевший ordering, що разом покриває ≥60–73% часу; (б) WASM/native ядро (зміна архітектури, конфлікт із single-file HTML); (в) перегляд цілі після чесного baseline. Паралельний пошук (Lazy SMP) **не** піднімає single-thread NPS і не повинен зараховуватися в цю ціль.

## 1. Три різні показники (не змішувати)

1. **NPS improvement** — вузлів/сек за *того самого дерева* (ідентичні node counts на parity-наборі). Чиста швидкість коду.
2. **Search efficiency** — вузлів до тієї самої глибини/якості (EBF, TT hit/cutoff rate, ordering quality). Менше вузлів ≠ більше NPS; може навіть знижувати NPS (дорожчий вузол).
3. **Playing strength** — Elo за фіксованого часу (не фіксовані вузли: fixed-node приховує вартість eval/ordering — репозиторій сам це відзначає для `improving`, `CHANGELOG.md:49`).

Кожна пропозиція в §5 маркована, який саме показник вона рухає. Оптимізації, що піднімають NPS ціною слабшого пошуку, зібрані в §6 як **відхилені**.

## 2. Статичний аналіз компонентів

### 2.1 Представлення дошки та move generation — `CONFIRMED FROM REPOSITORY`
- 0x88 mailbox, `board = Int8Array(128)` (`src/engine/core.mjs:15,244`); piece lists `listSq/listCnt/listIdx` — **derived cache**, свідомо не incremental: `refreshPieces()` (`core.mjs:387-414`) сканує всі 128 клітин і перераховує `phaseMaterial` щоразу, коли `dirty`. Коментар `core.mjs:380-386` пояснює: incremental-версія була джерелом корупції списків, UCA-INV-019 вимагає точної рівності повному rebuild.
- `makeMove`/`unmakeMove` (`core.mjs:882-1051`) ставлять `dirty=true`; отже перший виклик `generateMoves` (`core.mjs:648-649`), `evaluateFast` (`evaluate.mjs:504`), `negamax` (`search.mjs:912`) чи `quiescence` (`search.mjs:1377`) після ходу платить O(128) rebuild. Це прихована вартість кожного вузла, якої немає в профілі окремим рядком (розмазана по викликачах) — `HYPOTHESIS` щодо частки, `CONFIRMED` щодо механізму.
- `generateMoves(capturesOnly)` (`core.mjs:648-725`): pseudo-legal, ітерація piece list, ray-walk для слайдерів, `out.push(encodeMove(...))` у **новий `[]` на кожен вузол**. Легальність — make/unmake + `isAttacked(kingSq)` у пошуку. Castling генерується з трьома `isAttacked` (`core.mjs:728-750`).
- `isAttacked` (`core.mjs:540-588`): ручні pawn/knight/king проби + ray-walk bishop/rook. Без bitboard-атак, без attack tables, крім дельт.
- Bitboard-ів у рушії немає; `BigInt` у `src/engine/` не використовується (grep). Zobrist — дві 32-бітні половини, 53-бітний ключ (`core.mjs:147-150,449`).

### 2.2 Make/unmake — `CONFIRMED`
`makeMove` (`core.mjs:882-987`) алокує **undo-об'єкт із 12 полями на кожен хід**, інкрементно XOR-ить Zobrist (capture, move, castle rook, castling rights, ep, turn), `epHashable` перевірка. `unmakeMove` (`core.mjs:996-1051`) повторно XOR-ить, хоча hash відновлюється з undo (`core.mjs:1045-1047`) — тобто частина XOR-роботи в unmake не потрібна для hash, лише для board. `pushRep/popRep` — `Array.push` на кожен пошуковий хід (`core.mjs:1134`, виклики в `search.mjs` повсюдно).

### 2.3 Evaluation — `CONFIRMED`
`evaluateFast` (`evaluate.mjs:477-743`): allocation-free за задумом (scratch-буфери, коментар `evaluate.mjs:466-475`), tapered material+PST одним flat lookup `flatMid/flatEnd[t*128+sq]`, mobility скануванням дошки (`knightMobility`/`sliderMobility`, `evaluate.mjs:759-816`) для N/B/R/Q, outpost-цикл, pawn structure через **pawn hash** 16384 записів з epoch-інвалідацією (`evaluate.mjs:291-386`, `cachedPawnStructure`), rook files, king shield/open file, king-zone лише за `kingZone||kingDanger` (default off, `evaluate.mjs:671-698`). **Incremental eval немає**: кожен leaf перераховує суму по всіх фігурах, pawn masks, phase. Eval cache (`Map`, `evaluate.mjs:1107-1168`) — opt-in, не в hot path за замовчуванням.
- Історичний факт репозиторію: leaf tier дав 472k→589k eval/s, +7.4% nodes/s, ідентичне дерево (`docs/ROADMAP.md:159`) — тобто eval-оптимізації вже знімали «легкі» відсотки.

### 2.4 Search / ordering / history — `CONFIRMED`
- `MoveOrder.scoreMoves` (`search.mjs:446-519`): per-ply `Int32Array` буфери, `Float64Array packed` + `view.sort()` (native typed-array sort), стабільність через slot. Але на **кожне взяття** — SEE (`seeSign`→`smallestAttacker`, `search.mjs:52-123`), на **кожен тихий хід** — `maxAttackedVictim` ray-scan (`search.mjs:126-...`, виклик `search.mjs:497`). Це дорогий ordering: він купує search efficiency ціною NPS.
- Конфіг читається через глибокі ланцюжки `this.params.search.X.enabled` у гарячих циклах (`scoreMoves`, `negamax` `search.mjs:935-1045`) — V8 inline cache це частково ховає, але форма об'єкта params має лишатися мономорфною.
- History: `history/cont/cont2/capHist` — `Int32Array` (`search.mjs:392-397`), оновлення O(1) (`addHistory` тощо, `search.mjs:535-588`); `ageHistory` — повні проходи по 4 масивах (~180k елементів) раз на пошук. `counter = new Map()` (`search.mjs:393`) оголошено, але countermove іде через `cm Int32Array` — кандидат на мертвий код (`HYPOTHESIS`, перевірити grep-ом перед видаленням).
- `checkStop()` (`search.mjs:644-651`) викликається на вході кожного `negamax`/`quiescence` і за наявності deadline робить `Date.now()` — на кожен вузол.
- Алокації на вузол: moves `[]`, undo `{}`, TT probe `{score,move,flag}` (`search.mjs:340-343`), `scoreMoves(..., {})` порожній ctx-об'єкт (`search.mjs:838,1124,1417,1490`), `tried=[]` лише за historyMalus, `checks=[]` у qsearch (`search.mjs:1480`). GC у профілі лише 1.7% (`docs/AUDIT_2026-12-17.md:24-25`) — алокації коштують не стільки GC, скільки запис/ініціалізацію і тиск на young generation; ефект зняття — `HYPOTHESIS` 2–6% сумарно, не 30%.

### 2.5 Transposition table — `CONFIRMED`
`TranspositionTable` (`search.mjs:268-383`): SoA typed arrays, default `bits=18` → 262 144 записи, ~22 B/запис (CHANGELOG, Hash option), ключ `Float64Array` (53 біти), індекс `(key % size)|0` — float modulo на кожен probe/store. `probe` алокує об'єкт результату; `probeInfo` так само. `maxAge=0` (ADR 0022): записи живуть лише поточну генерацію, `newGeneration()` на кожен root search (`search.mjs:699`) — TT не гріється між ходами партії, свідоме рішення коректності, але це **search efficiency**, не NPS. Заміна: depth-preferred + exact-preference (`search.mjs:360-377`). Shared-варіант на `SharedArrayBuffer`, key-last/key-twice проти torn entries (`search.mjs:270-273,342,371`).
- Більша TT (Hash до 256 MB, `index.mjs:515,594-595`) підніме hit rate на довгих пошуках, але на 25k nodes/move таблиця 262k і так не насичена — `HYPOTHESIS`: для матч-протоколу 25k ефект ≈0; міряти окремо на timed контролі.

### 2.6 JS/V8 — `CONFIRMED`/`HYPOTHESIS`
Сильні сторони вже використані: typed arrays скрізь у hot path, packed moves (int), packed sort keys, scratch-буфери, відсутність BigInt і класів-обгорток на вузол. Ризики: (а) поліморфізм `params` (різні конфіги матчів створюють різні форми — але один процес = один конфіг на сторону, тож у матчі мономорфно); (б) `Float64Array` ключі TT і float-арифметика score у `scoreMoves` (`Math.round(s)*256+slot`); (в) методи `Position`/`Searcher` на прототипах — нормально для V8. `HYPOTHESIS`: перехід на BigInt-bitboards у JS буде **повільнішим** за 0x88 (BigInt-операції не інлайняться в машинні інструкції); bitboard-шлях у JS вимагав би пари uint32 + magic-таблиць на Number, що є окремим дослідженням, а не «стандартним» переписуванням.

### 2.7 Паралельний пошук і worker-и — `CONFIRMED`
- **Lazy SMP** (`smp.mjs`, `smp_worker.mjs`): helper-и шукають той самий root у спільну TT (`SharedArrayBuffer`), рішення лише main thread; helper-и різняться стартовою глибиною. Це піднімає *ефективну* глибину/силу за час, але сумарний «NPS усіх потоків» — оманлива метрика (дублювання роботи); у ціль 350k single-thread не зараховувати.
- **Match workers** (`bench/match_worker.mjs`, `match.mjs:632-...`): child processes, детермінований merge за індексом гри; комунікація — одна гра на повідомлення, overhead мізерний відносно гри. Це throughput експериментів, не NPS рушія. Reported: 25k nodes ≈ 9 ігор/хв на 2 workers (`docs/ROADMAP.md:56`).

## 3. Amdahl-аналіз

Профіль репозиторію (depth 8, 8 позицій, ~180k nps, reported): `evaluateFast` 20.7%, `quiescence` 11.3%, `generateMoves` 11.0%, `scoreMoves` 10.7%, `isAttacked` 8.1%, `smallestAttacker` 5.7%, `makeMove` 5.3%, `maxAttackedVictim` 5.0%, GC 1.7% (`docs/AUDIT_2026-12-17.md:24`). Сума переліченого 79.5%; решта ~20.5% — negamax glue, TT, unmake, refreshPieces, checkStop тощо (`UNKNOWN` розподіл).

Прискорення при частці `f` і локальному прискоренні `s`: `1/((1-f)+f/s)`.

| Сценарій | f | s=1.5 | s=2 | s=3 | s=∞ |
|---|---|---|---|---|---|
| Лише attack-трійка (isAttacked+smallestAttacker+maxAttackedVictim) | 0.19 | 1.07× | 1.11× | 1.15× | 1.23× |
| Лише evaluateFast | 0.207 | 1.07× | 1.12× | 1.16× | 1.26× |
| Eval+movegen+scoreMoves | 0.424 | 1.16× | 1.27× | 1.39× | 1.74× |
| Усе перелічене в профілі | 0.795 | 1.36× | 1.66× | 2.13× | 4.88× |

Для 1.94× (180k→350k) треба: при s=2 покрити f=0.97 (неможливо), при s=3 — f=0.73, при s=5 — f=0.61, навіть при s=∞ — f=0.49. Репозиторій уже зробив цей висновок для bitboards: 3× на attack-трійці = 1.15×, нижче kill-порога 1.3×; ≥1.5× вимагає конверсії movegen+scoreMoves+qsearch+eval, тобто переписування core+eval+search (`docs/ROADMAP.md:512`). **Цей аудит підтверджує арифметику** (`CONFIRMED` як обчислення з reported профілю).

Висновок: 350k від ~180k — це не «оптимізація», а **переписування гарячого шляху з прискоренням ~3× на ~3/4 часу** або зміна платформи (WASM/native). Від ~290k (якщо та цифра відтворювана на цільовій машині) треба лише 1.21× — досяжно пакетом §5.1–5.4. Тому baseline-протокол вирішує все.

## 4. Що вже пробували (не повторювати без нових даних)

`SUPPORTED BY REPOSITORY EVIDENCE`: TT-move-before-movegen уже в коді (`search.mjs:1046-1114`, `docs/ROADMAP.md:510`); lazy incremental selection — без вимірюваного ефекту (~290k обома способами, `CHANGELOG.md:172`); hoisting конфігу в `scoreMoves` + повторне використання SEE verdict — у межах шуму, відкочено (`docs/AUDIT_2026-12-17.md:26-28`); staged movegen — негативний A/B −597 Elo, off (`CHANGELOG.md:187`); мікрооптимізації v3.0.15/v3.0.16 — parity-збережені, NPS «noisy, no claim» (`CHANGELOG.md:302`). ROADMAP gate: perf приймається лише за ≥5% виміряного прискорення, ідентичних вузлів/ходів, чистих тестів/fuzz (`docs/ROADMAP.md:32,88`).

## 5. Кандидати оптимізацій

Формат: ефект (`HYPOTHESIS`, діапазон) · складність · ризик регресії · вимірювання · benchmark · вплив на силу · архітектура. Усі NPS-кандидати вимагають **node-parity** (ідентичні ходи/вузли/score на parity-наборі), інакше це вже зміна пошуку і йде через Elo-протокол супровідного roadmap.

### 5.1 Allocation-free гарячий шлях (NPS)
`generateMoves` у per-ply `Int32Array` буфер (як уже зроблено для ordering), undo як SoA-стек на ply, TT probe без об'єкта (out-параметри/паковані поля Searcher), прибрати `{}` ctx, `checks` у scratch. Ефект: +2–6%. Складність: середня (торкається всіх викликачів). Ризик: низький за parity-gate. Вимірювання: parity + ≥5 alternating прогонів. Сила: нейтральна за побудовою. Архітектура: ні.

### 5.2 Усунення O(128) refreshPieces на вузол (NPS)
Incremental piece lists + phaseMaterial у make/unmake, або лінивий rebuild лише там, де список справді треба. Ефект: +3–10% (`HYPOTHESIS`; частка не виділена в профілі). Складність: середня-висока. Ризик: **високий історично** — саме корупція списків змусила обрати rebuild (`core.mjs:380-386`); вимагає differential fuzz (movegen_oracle, conformance, perft) і інваріанта incremental==rebuild у тестах. Сила: нейтральна за parity. Архітектура: ні, але чіпає інваріант UCA-INV-019 — рішення власника/ADR.

### 5.3 Incremental eval (NPS; найбільший одиночний важіль)
PST/material/phase/pawn-mask інкрементно в make/unmake; mobility — або маски атак, або lazy/approximate з окремим Elo-тестом (це вже зміна eval). Pawn hash уже є. Ефект: evaluateFast 20.7% → прискорення компонента 2–3× дає +12–16% загалом. Складність: висока (усі терміни, taper, дзеркальність). Ризик: середній; parity-тест eval на випадкових позиціях (incremental==full) обов'язковий. ROADMAP ставить це після bitboards за умови eval ≥15% (`docs/ROADMAP.md:87`) — за поточним профілем умова виконана вже зараз. Сила: нейтральна лише за точної рівності значень.

### 5.4 Дешевший ordering без зміни порядку (NPS) vs зміна порядку (efficiency+Elo)
(a) Кешування SEE verdict між scoreMoves і qsearch — **вже пробували, шум** (§4), не повторювати. (b) `maxAttackedVictim` лише для ходів, де history/killer не вирішили ранг, або табличний precompute атак пішака/коня — змінює порядок ⇒ не parity, потрібен screen+Elo. Ефект (b): +2–5% NPS, сила `UNKNOWN`. (c) Selection замість повного sort для перших k ходів — lazy selection уже дала ~0 (`CHANGELOG.md:172`); повтор лише з профілем, де sort виділено окремо (зараз sort всередині scoreMoves 10.7%, частка `UNKNOWN`).

### 5.5 TT мікрооптимізації (NPS дрібно; efficiency окремо)
Індекс через `hashLo & mask` замість float `%` (змінює колізії ⇒ node counts можуть злегка плисти, не строга parity; допустимо з фіксацією нового baseline), packed entry в одному `BigUint64Array` — ні (BigInt), натомість два `Uint32Array`. Ефект: +0–2% (`HYPOTHESIS`). Більша TT і `maxAge>0` — efficiency/сила, не NPS; `maxAge=1` уже відхилено A/B (`docs/ROADMAP.md` історія, ADR 0022). Не чіпати без окремого протоколу.

### 5.6 checkStop і конфіг (NPS дрібно)
`Date.now()` раз на 1024 вузли через лічильник (змінює лише момент зупинки за часом, не дерево за фіксованих вузлів); flatten гарячих прапорів params у поля Searcher при старті пошуку. Ефект: +0–3% сумарно (`HYPOTHESIS`). Ризик низький. Вимірювати лише alternating-прогонами, бо ефект на межі шуму — репозиторій уже відкочував таке (§4).

### 5.7 Bitboards (NPS, архітектура)
Лише за gate репозиторію: мікробенчмарк **цілого вузла** (movegen+make+attack) ≥1.5× на прототипі, kill <1.3× end-to-end (`docs/ROADMAP.md:86,512`). У JS — пари uint32/magic на Number, не BigInt (`HYPOTHESIS` §2.6). Складність: дуже висока (core+eval+search, повна fuzz-ревалідація). Ефект за Amdahl: attack-трійка сама дає ≤1.23× навіть за s=∞; ціль 1.94× вимагає конверсії ~73% часу при s=3. Сила: нейтральна лише за повної parity, що для переписування недосяжно довести без fuzz+perft+oracle.

### 5.8 WASM/native ядро (NPS, зміна архітектури)
Єдиний шлях, де 2–5× на гарячому шляху правдоподібні (`HYPOTHESIS`, зовнішній досвід, не дані репозиторію). Ціна: конфлікт із single-file offline HTML (`package.json` description), подвійна підтримка або генерація WASM з одного джерела, втрата читабельності/аудитованості JS. Рішення власника, не технічне. Якщо ціль 350k тверда і baseline ~180k — чесно назвати це ціною.

### 5.9 Паралелізм (не NPS)
Lazy SMP уже є; його внесок міряти як Elo/глибину за фіксований час при threads=1/2/4/8, не як сумарні NPS. Match workers — throughput експериментів (§2.7). Обидва не закривають ціль 350k single-thread.

## 6. Відхилені «оптимізації» (NPS ціною сили)

Не пропонуються і мають відхилятися на review: вимкнення/урізання qsearch quiet checks (A1 дав силу, `docs/ROADMAP.md` Gate 1), SEE у ordering/qsearch, mobility/eval-термінів, глибший futility/LMR/LMP заради вузлів, пропуск legality-перевірки, менша TT, `maxAge` ігри без A/B, staged movegen (вже −597 Elo), будь-яке «прискорення» через менше вузлів без Elo-підтвердження за фіксований час. Такі зміни можуть бути легітимними *пошуковими* експериментами, але їхній NPS-ефект не зараховується в ціль «без втрати сили».

## 7. Вимірювальний протокол (перед будь-якою роботою)

1. Заморозити: набір позицій (≥8, різні фази), depth або nodes, конфіг `base`, Node/V8 версія, машина, warmup, ≥5 alternating прогонів A/B/A/B, медіана і розкид; node-parity як gate (зразок уже є: parity-набір depth 7/8 у `docs/AUDIT_2026-12-17.md:14`, `CHANGELOG.md:302`).
2. Свіжий профіль на тій самій машині з виділенням refreshPieces, sort, TT probe/store, checkStop — поточний профіль не розкладає ~20.5% часу.
3. Прийняття: ≥5% медіанного прискорення (gate репозиторію), parity, тести+fuzz чисті; інакше revert, як уже робилося.
4. Окремо звітувати NPS / вузли-до-глибини / Elo-за-час; ніколи не одним числом.

## 8. Реалістична траєкторія до 350k

- Якщо baseline на цільовій машині ≈290k: 5.1+5.2+5.6 (+5.3 частково) правдоподібно дають потрібні 1.21× (`HYPOTHESIS`).
- Якщо baseline ≈180k: потрібен пакет 5.1+5.2+5.3+5.4b+5.5+5.6 із сумарним покриттям ≥60% часу при s≈3–5, або 5.7 за gate, або 5.8. Кожен крок окремо може не пройти 5%-gate — тоді ціль недосяжна в JS без зміни архітектури, і це треба зафіксувати, а не «дотискати» послабленням пошуку (§6).
- Пріоритет за ризик/ефект: протокол §7 → 5.1 → 5.6 → 5.2 (з fuzz) → 5.3 → рішення щодо 5.7/5.8 за виміряним залишком.

`PERFORMANCE_RESEARCH: COMPLETE` (статична частина; усі ефекти потребують вимірювання за §7)
