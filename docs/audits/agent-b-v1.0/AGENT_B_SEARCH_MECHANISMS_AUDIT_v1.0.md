# AGENT B — Аудит механізмів пошуку SUBIT-CHESS v1.0

- **Репозиторій:** `sciganec/subit-chess`; **дата перевірки:** 2026-12-19.
- **Основна гілка:** `main` = `d400a74372200c5227c5cf03c342c12f9709bca3`.
- **Робоча гілка з артефактами:** `origin/work/screen-capthist` = `c94b5727c05cac52a6de6d1b25d322027843934f` (2 коміти попереду `main`; рушійний код не відрізняється, лише docs/артефакти — `CONFIRMED FROM REPOSITORY`, diff гілок).
- **Режим:** READ-ONLY, статичне читання + арифметика. Рушій, тести, бенчмарки, матчі, SPRT **не запускалися**; локальна мережа не використовувалася.
- **Досліджені файли:** `src/engine/search.mjs`, `src/engine/evaluate.mjs`, `src/engine/core.mjs`, `src/engine/index.mjs`, `src/engine/percept.mjs`, `bench/match.mjs`, `bench/spsa.mjs`, `bench/sprt_queue.sh/.ps1`, `tests/engine.search_regressions.mjs`, `tests/bench.spsa.mjs`, `CHANGELOG.md`, `docs/ROADMAP.md`, `bench/results/phase1/MANIFEST.md` (гілка screen-capthist).
- **Обмеження:** наявність конфігурації/тесту не доводить виконання експерименту; детальний аудит доказів — у `AGENT_B_EXPERIMENT_EVIDENCE_AUDIT_v1.0.md`, тут результати наведено стисло.


> **Застереження щодо всіх «Результатів» у цьому документі (`CONFIRMED FROM REPOSITORY`, Deliverable 4):** Phase-1 скрини «300 партій» містять лише 72 унікальні партії (48-позиційний suite, `suite[i%48]`, колір за парністю `i`, детермінований fixed-node рушій — партії повторюються дослівно). Тому всі CI/LLR нижче, пораховані для n=300, завищують точність ~вдвічі; вердикти «H0» для improving/kdtuned на унікальних партіях не тримаються (LLR ≈ −0.82/−0.89, inconclusive), а null-результати gravity/capthist/cont1 ще менш інформативні, ніж заявлено. Числа нижче наведено як заявлені в репозиторії, з цим застереженням; перерахунок — у Deliverable 4.

## 0. Загальна картина

Усі 11 механізмів **вимкнені за замовчуванням** (`CONFIRMED FROM REPOSITORY`): дефолти в `src/engine/evaluate.mjs:84-86,93-94,110-116` (`DEFAULT_PARAMS`), а `bench/match.mjs:177-187` містить іменовані конфіги вмикання по одному (`gravity, capthist, cont1, cont12, improving, probcut, singular, kingdanger, kdtuned, hanging, pawnthreat`). Виняток: для **corrHist іменованого match-конфіга немає** і в SPRT-чергах (`bench/sprt_queue.sh:11`, `bench/sprt_queue.ps1:18`) його немає — механізм не можна увімкнути штатним шляхом бенчмарку (`CONFIRMED FROM REPOSITORY`).

Класифікація за типом впливу (`CONFIRMED FROM REPOSITORY`, за місцем у коді):

| Механізм | Тип | Змінює дерево? |
|---|---|---|
| historyGravity | оновлення history-таблиць | Ні прямо; опосередковано через порядок |
| captureHist | ordering (взяття) | Ні прямо |
| contHist / cont2Hist | ordering (тихі ходи) | Ні прямо |
| improving | гейт pruning/reduction | **Так** (RFP, futility, LMP, LMR) |
| corrHist (pawn correction) | корекція static eval | **Так** (через RFP/improving; див. §6 — фактично майже інертний) |
| probCut | pruning/cutoff | **Так** |
| singular extension | extension | **Так** |
| kingDanger / hanging / pawnThreat | eval-терми (fast tier) | **Так** опосередковано (оцінка листків → відсікання/вибір) |

Спільні факти інфраструктури (`CONFIRMED FROM REPOSITORY`):

- Ordering ваги: `ordering: {pv:1e6, tt:900000, tactic:800000, history:100000}` (`evaluate.mjs:133`); `HISTORY_MAX = 1<<20` (`search.mjs:214`) — знаменник нормалізації всіх history-бонусів у `MoveOrder.scoreMoves` (`search.mjs:446-515`).
- Таблиці: `history[2·128·128]`, `cont`, `cont2` того ж розміру, `capHist[2·7·128·7]` (`search.mjs:395-397`); `order.clear()` на початку кожного кореневого пошуку (`search.mjs:~700`, `Searcher.search`), тобто history не переживає один хід гри. `ageHistory()` (`search.mjs:589-596`) **ніде не викликається** (grep по `src/ bench/ tests/`) — мертвий код.
- Оновлення history відбуваються **лише при beta-cutoff** тихим ходом (бонус `+depth²`) у двох місцях: TT-first шлях (`search.mjs:1091-1100`) і основний цикл (`search.mjs:1258-1267`). Malus для раніше спробованих тихих ходів (`-depth²`) — лише якщо `historyMalus.enabled` (дефолт off, `evaluate.mjs:113`; match-конфіг `malus` існує, але в жодному screen-конфігу не ввімкнений). Отже у screen-конфігах усі history-значення **невід'ємні й монотонно зростають** у межах пошуку (`CONFIRMED FROM REPOSITORY`).
- Єдиний тест усіх 11 механізмів — перевірка default-off і незмінності результату на глибині 4 при явному вимкненні (`tests/engine.search_regressions.mjs:386-423`). **Жодного unit-тесту ввімкненої поведінки** жодного механізму немає (`CONFIRMED FROM REPOSITORY`, grep по `tests/`; `tests/bench.spsa.mjs:5-12` перевіряє лише plumbing парсера параметрів на іменах gravity/kingDanger).

---

## 1. historyGravity

- **Де:** `MoveOrder.addHistory` (`search.mjs:534-546`), а також `addContHistory` (`:548-561`) і `addCont2History` (`:563-576`) — тобто gravity застосовується **не лише до стандартної history, а й до continuation-оновлень** (`CONFIRMED FROM REPOSITORY`). `addCaptureHistory` (`:578-587`) gravity **не** використовує.
- **Формула:** `delta = ±depth²`; при ввімкненій gravity `cur ← clamp(cur + delta − cur·|delta|/max, −max, max)`, інакше `clamp(cur + delta, −2²⁰, 2²⁰)`.
- **Параметри:** дефолт `{enabled:false, max:16384}` (`evaluate.mjs:114`); match-конфіг `gravity` — ті самі значення з `enabled:true` (`bench/match.mjs:177`). SPSA-приклад у `bench/spsa.mjs:8` пропонує тюнити `max` у межах 2048–32768.
- **Критична неузгодженість масштабу ordering** (`CONFIRMED FROM REPOSITORY`, арифметика): бонус у `scoreMoves` ділиться на `HISTORY_MAX=2²⁰` (`search.mjs:486`), але gravity обмежує значення `max=16384=2¹⁴`. Максимальний history-бонус падає з `1.0·100000·0.6 = 60000` до `(16384/1048576)·60000 = 937.5`, тобто **у 64 рази**. Для cont/cont2 аналогічно: максимум 781.25 / 546.875 замість 50000 / 35000. Отже експеримент `gravity` тестує не лише «gravity-оновлення», а й різке послаблення ваги history в ordering відносно killer-ходів (90000/70000) і quiet-threat бонусів (до 80000+). Це конфаундер: ефект не можна приписувати самій gravity-формі (`SUPPORTED BY REPOSITORY EVIDENCE`).
- **Вплив:** лише ordering тихих ходів (і cont, якщо ввімкнений); pruning/reduction прямо не змінює. Але оскільки LMR/LMP залежать від індексу ходу, порядок опосередковано змінює дерево.
- **Залежності:** contHist/cont2Hist (спільний шлях оновлення); historyMalus (знак delta).
- **Результати:** screen 300 партій @25k nodes: 121W/48D/131L, 48.3%, ≈−12 Elo, 95% CI [−47,+25] — null/inconclusive (`CHANGELOG.md:45-46`; артефакти `gravity_s41/s42.json.gz` на screen-capthist, MANIFEST). Mate-suite: 117/120, 309355 вузлів проти 307852 base (`docs/ROADMAP.md:508`).
- **Ризики:** масштабний конфаундер вище; `max` одночасно керує і насиченням, і ефективною вагою в ordering — SPSA по `max` тюнитиме обидва ефекти разом (`HYPOTHESIS` щодо інтерпретації майбутнього тюнінгу).

## 2. captureHist (capthist)

- **Де:** ordering — `search.mjs:476-479`; оновлення — `addCaptureHistory` (`:578-587`), виклики при cutoff взяттям (`:1099-1100`, `:1266-1267`).
- **Індекс:** `((us·7 + attacker)·128 + to)·7 + captured` — сторона, фігура-агресор, клітина призначення, жертва. EP: жертва = PAWN.
- **Формула ordering:** `s += (capHist[idx]/2²⁰)·w.tactic·0.2·scale` = максимум `160000·scale` при насиченні. Базовий tactic-бонус взяття — 800000 + MVV-LVA (`:474`), погане взяття (SEE<0) — `160000 + seeScore·0.01` (`:473`). Отже capHist-бонус додається **і до поганих взяттів** і теоретично може підняти погане взяття до рівня хорошого (`CONFIRMED FROM REPOSITORY`); практично досягнення великих значень потребує багатьох cutoff одним індексом в одному пошуку (delta=depth², таблиця чиститься щопошуку), тож реальний діапазон значно менший (`HYPOTHESIS`, потребує інструментації — `NOT AVAILABLE — LOCAL ACCESS REQUIRED` для вимірювання розподілу).
- **Оновлення:** лише бонус `+depth²` при beta-cutoff взяттям (включно з promo-взяттями); **malus немає взагалі** — взяття, спробовані перед cutoff-ходом, не штрафуються (`CONFIRMED FROM REPOSITORY`). Gravity не застосовується, cap = ±2²⁰.
- **Параметри:** дефолт `{enabled:false, scale:1}` (`evaluate.mjs:112`); конфіг `capthist` scale=1 (`match.mjs:178`). Увага: `(scale || 1)` у коді — `scale:0` мовчки стає 1 (`search.mjs:478`), тобто вимкнути через scale=0 не можна.
- **Вплив:** ordering-only (взяття, включно з qsearch, бо `scoreMoves` викликається і там, `search.mjs:1417`; але `prevMove/prev2Move` у qsearch обнулені, capHist — ні).
- **Результати:** screen на screen-capthist: 124W/60D/116L, 51.3%, +9 Elo, CI [−26,+45], LLR 0.08 — inconclusive, не негативний (MANIFEST, `CHANGELOG` гілки). Серії розійшлися на 56 Elo (+37 / −19). Mate-suite: 117/120, 307872 вузли ≈ base.
- **Ризики:** відсутність malus → монотонне зростання і можливе «залипання» ранніх cutoff-взяттів; взаємодія з SEE-порядком поганих взяттів.

## 3. contHist (1-ply continuation history)

- **Де:** ordering — `search.mjs:487-490`; оновлення — `addContHistory` (`:548-561`), виклики `:1092,1096,1259,1263`.
- **Індекс:** `us·128·128 + MOVE_TO(prevMove)·128 + to` — **лише клітина призначення** попереднього ходу суперника і клітина призначення кандидата. Ні фігура попереднього ходу, ні фігура/`from` кандидата не враховуються (`CONFIRMED FROM REPOSITORY`) — значно грубіша модель, ніж класична continuation history (prev piece/to → piece/to). Колізії семантики: різні фігури, що йдуть на ту саму клітину після ходу суперника на ту саму клітину, ділять один лічильник.
- **Формула:** бонус `(cont/2²⁰)·w.history·0.5·scale` (макс. 50000·scale без gravity; 781 з gravity — див. §1). Додається **поверх** killer/history/threat-бонусів тихих ходів, не замість них (`:482-494`): killer-хід теж отримує cont-бонус.
- **Активація:** `contHist.enabled && prevMove` (`:458`); `prevMove = moveAt[ply−1]` (`:1031`), у qsearch обнулений (`:1415-1416`) — у qsearch не діє. На корені (ply=0) prevMove=0 — не діє.
- **Оновлення:** бонус при cutoff; malus лише з historyMalus. Gravity застосовується, якщо ввімкнена (§1).
- **Параметри:** дефолт `{enabled:false, scale:1}` (`evaluate.mjs:110`); конфіги `cont1` (лише cont) і `cont12` (cont+cont2) (`match.mjs:179-180`).
- **Результати:** `cont1` screen: 118W/66D/116L, 50.3%, +2 Elo, CI [−33,+37], LLR −0.25 — inconclusive (MANIFEST screen-capthist). Mate-suite cont1: 117/120, 307732 вузли.
- **Ризики:** грубий індекс; подвійний облік з history (той самий cutoff одночасно оновлює history і cont — кореляція сигналів).

## 4. cont2Hist (2-ply / follow-up history)

- **Де:** ordering — `search.mjs:491-494`; оновлення — `addCont2History` (`:563-576`).
- **Індекс:** `us·128·128 + MOVE_TO(prev2Move)·128 + to`, де `prev2Move = moveAt[ply−2]` — **власний** попередній хід тієї ж сторони. Та сама грубість індексу, що й cont (§3).
- **Формула:** `(cont2/2²⁰)·w.history·0.35·scale` (макс. 35000 без gravity, 547 з gravity).
- **Активація:** `cont2Hist.enabled && prev2Move` (`:459`); потребує ply≥2.
- **Ключова проблема експериментального дизайну** (`CONFIRMED FROM REPOSITORY`): конфіг `cont12` вмикає cont і cont2 **одночасно** (`match.mjs:180`), а окремого конфіга «лише cont2» **не існує**. Отже ефект cont2 ізольовано виміряти штатними конфігами неможливо; `cont12 − cont1` дає лише умовний внесок cont2 за наявності cont.
- **Результати:** mate-suite cont12: 116/120 (на один мат менше), 271583 вузли (−12% до base) (`ROADMAP.md:508`). Screen cont12 станом на screen-capthist «running» — результату в репозиторії немає (`UNKNOWN` / не опубліковано).
- **Ризики:** як §3, плюс конфаундинг у cont12; сумарний cont+cont2 бонус (до 85000) може переважати killer1 (90000) і history (60000).

## 5. improving

- **Де:** обчислення — `search.mjs:935-965` (`negamax`); застосування — RFP `:959`, futility `:1161`, LMP `:1171`, LMR `:1197` (log-гілка) і `:1203` (звичайна гілка). Це **єдиний** повний перелік застосувань (grep `improving` по `search.mjs`) — `CONFIRMED FROM REPOSITORY`.
- **Формула:** `improving = ply≥2 && staticEval[ply−2] ≠ SCORE_NONE && staticEval > staticEval[ply−2]`, де staticEval — оцінка з точки зору сторони ходу на цьому ply (порівняння через 2 ply = та сама сторона). У шаху (`inCheck`) записується `SCORE_NONE` і improving=false (`:962-964`); якщо предок на ply−2 був у шаху — теж false.
- **Точний вплив на кожен гейт** (коли `improving.enabled && !improving`, тобто «не покращуємося»):
  - **RFP:** margin зростає на `rfp.margin` (120): `rfpMargin = 120·depth + 120` (`:959`). RFP дефолтно увімкнений (depth≤3, не PV). Тобто improving робить RFP **агресивнішим** у не-improving вузлах.
  - **Futility:** margin подвоюється: `120 + 120 = 240` (`:1161`); сама перевірка — `futile()` оцінює позицію **після** ходу (`:1330-1333`), improving береться з батьківського вузла.
  - **LMP:** ліміт зменшується на `depth`: `3 + depth² − depth` (`:1171`). Але LMP дефолтно **вимкнений** (`evaluate.mjs:107`), тож у конфігу `improving` ця гілка мертва.
  - **LMR:** reduction +1. У звичайній гілці — лише не-PV і **після** cap `maxReduction=1`, тобто фактично reduction стає 2, перевищуючи заявлений максимум (`:1199-1203`) — `CONFIRMED FROM REPOSITORY`. У log-гілці (дефолтно off) +1 без PV-обмеження, потім floor 1 (`:1194-1198`).
- **Побічний ефект:** вмикання improving змушує рахувати static eval у **кожному** не-шаховому вузлі (`needStatic`, `:944`), навіть там, де RFP не застосовується (PV, depth>3) — додатковий eval-overhead, який fixed-nodes протокол не штрафує (`SUPPORTED BY REPOSITORY EVIDENCE`; `CHANGELOG.md:49` це визнає).
- **Залежності:** corrHist — якщо обидва ввімкнені, improving порівнює **скориговані** staticEval (`:948-956`); RFP теж використовує скоригований. Eval-терми (hanging тощо) впливають на staticEval і отже на improving.
- **Параметри:** дефолт `{enabled:false}` (`evaluate.mjs:115`), жодних настроюваних margin — усі зсуви жорстко закодовані (120/120/depth/+1). Конфіг `improving` (`match.mjs:181`).
- **Результати:** screen 300 @25k: 79W/73D/148L, 38.5%, ≈−81 Elo, CI [−117,−47], LLR −4.39 → H0 (MANIFEST; `CHANGELOG.md:48-49`). Серії сильно розійшлися (46.3% vs 30.7%). Mate-suite: 117/120, 211688 вузлів (−31%) — найменше вузлів, але це не сила (`ROADMAP.md:508` прямо попереджає). Старий 48-партійний A/B на глибині 4 дав 50% (`CHANGELOG.md:229`) — інший протокол, не порівнюваний (`CONFLICTED` лише на вигляд; різні умови).
- **Ризики:** агресивність усіх гейтів одночасно (неможливо ізолювати, який саме шкодить); LMR перевищення maxReduction; staticEval-масив не чиститься між пошуками, але перезаписується по шляху — стейл-значення можливі лише якщо предок не записав свій ply (TT-cutoff предка означає відсутність нащадків, тож практичний ризик низький — `HYPOTHESIS`).

## 6. Pawn correction history (corrHist)

- **Де:** таблиця `corrPawn = Int32Array(2·16384)` (`search.mjs:619`); читання `:948-952`; оновлення `:1282-1291`. Індекс: `turn·16384 + (lastPawnHashIndex() & 16383)`, де `lastPawnHashIndex` — побічний ефект `cachedPawnStructure` в `evaluateFast` (`evaluate.mjs:376,300`).
- **Формула читання:** `staticEval = clamp(round(raw + corrPawn[idx]·weight/256), ±MATE_THRESHOLD)`.
- **Формула оновлення:** після завершення вузла (не cutoff), якщо `|bestScore| < MATE_THRESHOLD`: `err = clamp(bestScore − rawStaticEval, −32, 32)`; `cur ← clamp(cur + err − trunc(cur·|err|/max), −max, max)`, max=256. Умова оновлення: EXACT завжди; UPPER лише якщо `bestScore < staticEval`; гілка `TT_LOWER` у `:1284` **мертва** — beta-cutoff повертається раніше (`:1270-1271`), тож після циклу `bestScore < beta` і flagCorr може бути лише UPPER/EXACT (`CONFIRMED FROM REPOSITORY`).
- **Масштабна проблема** (`CONFIRMED FROM REPOSITORY`, арифметика): таблиця обмежена `max=256`, а читання ділить на 256 → **максимальна корекція = ±1 cp** при weight=1. Механізм практично інертний: він не може помітно вплинути на RFP (margin 120·depth) чи improving (порівняння staticEval, де 1 cp може перевернути лише точну рівність). Це другий (після hanging) кандидат на помилку масштабу: типова реалізація зберігає значення, помножене на 256, тут же cap і дільник однакові.
- **Приховані залежності/ризики:**
  - `lastPawnHashIndex()` коректний лише якщо останній виклик eval був `evaluateFast` саме цієї позиції. Якщо evalMode=structural/hybrid і глибина ≤ structuralDepth, `evaluate()` іде в structural tier (`evaluate.mjs:1174-1179`), pawn-hash не оновлюється, і corrIdx вказує на **чужу** пішакову структуру (`CONFIRMED FROM REPOSITORY` за кодом; дефолтний evalMode='fast', `evaluate.mjs:125`, `index.mjs:87-95`, тож у дефолті не проявляється).
  - Eval-cache (`fastCached`, `evaluate.mjs:1181-1191`): при cache-hit `evaluateFast` не викликається, `_lastPawnHash` лишається від попередньої позиції — corrIdx хибний навіть у fast-режимі (`CONFIRMED FROM REPOSITORY` за кодом). Це робить механізм некоректним за будь-якого вмикання без фіксу.
  - Таблиця **не чиститься** між пошуками/партіями (немає clear у `Searcher.search`), на відміну від history — стан переживає партії в одному процесі (`CONFIRMED FROM REPOSITORY`); для матчів це джерело недетермінізму залежно від порядку партій у воркері (`HYPOTHESIS` щодо величини, але сам факт — confirmed).
  - Оновлення відбувається і в excluded-вузлі singular-пошуку (немає guard `!excluded` у `:1282`) — забруднення таблиці верифікаційним пошуком.
- **Параметри:** дефолт `{enabled:false, max:256, weight:1}` (`evaluate.mjs:116`); match-конфіга **немає**, у чергах немає, результатів немає (`UNKNOWN` — ніколи не тестувався штатним шляхом).
- **Тип:** tree-changing за задумом (через RFP/improving), фактично ~інертний через масштаб і зламаний індекс при cache-hit.

## 7. probCut

- **Де:** `search.mjs:981-1012` (`negamax`, після null-move, перед TT-move/singular).
- **Умови:** `enabled && !excluded && !pvNode && !inCheck && depth ≥ pc.depth (5) && |beta| < MATE_THRESHOLD`; додатково staticEval ≥ `pcBeta − 200`, де `pcBeta = beta + margin (100)`.
- **Процедура:** для кожного взяття з `generateMoves(true)` (порядок генерації, **без ordering**), крім promo, з `see(pos,m) ≥ seeMargin (0)`: qsearch з нульовим вікном `(−pcBeta, −pcBeta+1)`; якщо score ≥ pcBeta — верифікація `negamax(depth−4, …)`; якщо й там ≥ pcBeta — запис у TT як `TT_LOWER` на **повній** глибині depth і повернення score.
- **Параметри:** дефолт `{enabled:false, depth:5, margin:100, seeMargin:0}` (`evaluate.mjs:93`); конфіг `probcut` ті самі (`match.mjs:182`). Зверніть увагу: `pc.depth` — це **мінімальна** глибина вузла, а не глибина верифікації (верифікація завжди depth−4) — назва параметра вводить в оману (`SUPPORTED BY REPOSITORY EVIDENCE`).
- **Ризики** (`CONFIRMED FROM REPOSITORY` за кодом):
  - TT-запис lower-bound на глибині depth за результатом пошуку глибини depth−4 — завищена глибина запису, інші вузли можуть відсіктися за цим записом.
  - Повертається `score` (може бути значно > pcBeta), а не pcBeta — fail-soft поведінка, сумісна з рештою пошуку, але підсилює попередній пункт.
  - Взяття не впорядковані (немає MVV-LVA/capHist) — перше ж «хороше» взяття може не бути найкращим; також немає delta-умови за цінністю жертви, крім staticEval ≥ pcBeta−200.
  - Якщо staticEval ще не порахований (improving/corr/RFP не вимагали), probCut рахує eval сам (`:985`) — overhead у кожному вузлі depth≥5.
  - Взаємодія з corrHist: pcStatic береться скоригованим, якщо corr увімкнений.
- **Результати:** mate-suite ідентична base (117/120, 307852) — на цій suite не тригериться (`ROADMAP.md:508`). Screen не проводився (у черзі після cont12 — MANIFEST/ROADMAP screen-capthist). Elo-ефект: `UNKNOWN`.

## 8. Singular extension

- **Де:** верифікація — `search.mjs:1014-1028`; застосування ext — TT-first шлях `:1059` і основний цикл `:1210`.
- **Умови:** `enabled && !excluded && ttMv && !inCheck && 6 ≤ depth ≤ 32 && |alpha|,|beta| < MATE_THRESHOLD`; TT-запис: той самий хід, `tti.depth ≥ depth−3`, flag LOWER або EXACT, `|score| < MATE_THRESHOLD`. Але `ttMv` отримується через `ttMoveFor` (`:1030`, `:1298-1306`), який вимагає `tt.depth ≥ depth` — умова `≥ depth−3` у верифікації **надлишкова/мертва**, фактичний поріг суворіший за заявлений (`CONFIRMED FROM REPOSITORY`).
- **Формула:** `sBeta = ttScore − margin·depth` (margin=2); excluded-пошук глибини `floor((depth−1)/2)` з вікном `(sBeta−1, sBeta)` без TT-ходу; якщо `sScore < sBeta` — хід сингулярний, `ext = 1` (параметр `ext`).
- **Мертвий параметр:** `doubleMargin:16` є в дефолті (`evaluate.mjs:94`) і в match-конфігу (`match.mjs:183`), але **ніде в коді не читається** (grep) — double extension не реалізовано (`CONFIRMED FROM REPOSITORY`). Також немає multi-cut і negative extension.
- **Ризики:**
  - Excluded-пошук іде тим самим `negamax` на тому самому ply: RFP усередині нього може повернути static-based score (не «справжній» результат без TT-ходу), що може хибно підтвердити/спростувати сингулярність (`HYPOTHESIS` щодо частоти; механізм — confirmed за кодом). Null-move/probCut/singular усередині excluded вимкнені guard-ами `!excluded`, TT-probe і TT-store теж, але history-оновлення і corrHist-оновлення **не вимкнені** — верифікація забруднює ordering-стан.
  - ext застосовується лише якщо немає check-extension (`if (!ext && …)`), тобто не сумується; на корені (negamaxRoot) singular відсутній.
  - Оскільки TT-хід шукається першим окремим шляхом, гілка `:1210` в основному циклі практично недосяжна для того ж ходу (він пропускається як ttMoveTried), крім випадку відкинутого TT-ходу.
- **Результати:** mate-suite ідентична base — не тригериться на глибинах 1–3. Screen не проводився. Elo: `UNKNOWN`.

## 9. kingDanger

- **Де:** `evaluateFast`, `evaluate.mjs:671-697`. Лише fast tier: у structural/hybrid на малих глибинах не застосовується (`evaluate.mjs:1174-1179`); дефолтний режим пошуку — fast (`evaluate.mjs:125`).
- **Формула:** для кожного кольору-атакувальника, якщо `phase < 0.85` і (атакувальників ≥2 або один ферзь): `units = Σ (ZONE_W[t] + hits − 1)`, ZONE_W = N2 B2 R3 Q5, hits — кількість атакованих клітин зони короля (кільце + 3 спереду); `pen = min(400, DANGER[min(units,16)] · scale)`, DANGER = [0,0,4,12,24,45,72,105,140,175,210,245,280,315,350,385,400]; `score += sign·pen·(1−phase)` (white-positive, sign атакувальника).
- **Параметри:** дефолт `{enabled:false, scale:0}` (`evaluate.mjs:86`); конфіги `kingdanger` scale=1 і `kdtuned` scale=0.5065 (`match.mjs:184-185`). **Пастка:** `(cfgKingDanger.scale || 1)` (`:692`) — увімкнення з дефолтним scale=0 мовчки дає scale=1, а не 0 (`CONFIRMED FROM REPOSITORY`).
- **Взаємодія з kingZone:** якщо обидва ввімкнені, kingDanger **заміщує** kingZone (тернарний оператор `:691-693`), не додається. kingZone дефолтно 0.
- **Тип:** eval-терм; максимум ±400 cp до taper-множника (1−phase), тобто в дебюті до ~400, до ендшпілю згасає.
- **Результати:** SPSA на 5k nodes (40 ітерацій) — плоска поверхня, scale 0.6→0.5065; підтвердження `kdtuned` 300 @25k: 94W/37D/169L, 37.5%, ≈−89 Elo, CI [−128,−52], LLR −4.05 → H0, відкинуто (`CHANGELOG.md:22-24`, MANIFEST). Конфіг `kingdanger` scale=1 окремо **не скринився** — висновок стосується таблиці при scale≈0.5 (`SUPPORTED BY REPOSITORY EVIDENCE`). Mate-suite kingdanger: 116/120, 250633 вузли.
- **Неузгодженість черг** (`CONFLICTED`): `sprt_queue.sh:11` kingdanger уже не містить, `sprt_queue.ps1:18` досі містить — PowerShell-черга може повторно запустити відкинутий хук.

## 10. hanging

Стислий підсумок; повний аудит — `AGENT_B_HANGING_SCALE_AUDIT_v1.0.md`.

- **Де:** `evaluateFast`, `evaluate.mjs:699-715`: фігури N/B/R/Q (не P, не K), атаковані суперником і не захищені своїми (`isAttacked` обидва боки, без урахування цінності атакувальника/захисника, пінів, SEE): `score -= sign · MATERIAL[pt] · cfgHanging`.
- **Параметри:** дефолт `hanging: 0` (`evaluate.mjs:84`); єдине ненульове значення в репозиторії — match-конфіг `hanging: 10` (`match.mjs:186`).
- **Масштаб:** MATERIAL у centipawns (`core.mjs:45`), score у centipawns → штраф при вазі 10: N=3200, B=3300, R=5000, Q=9000 cp — **10× повної матеріальної цінності** фігури, без cap (лише загальний clamp ±30000) і без taper. Класифікація: **LIKELY SCALE ISSUE** (деталі й докази — окремий документ).
- **Результати:** mate-suite 116/120, 401490 вузлів (+30% до base — найбільше зростання вузлів серед хуків, `ROADMAP.md:508`); screen не проводився. Elo: `UNKNOWN`, але конфіг у поточному масштабі тестуватиме не «штраф за висячу фігуру», а домінуючий eval-терм (`SUPPORTED BY REPOSITORY EVIDENCE`).

## 11. pawnThreat

- **Де:** `evaluateFast`, `evaluate.mjs:717-740`: фігури N/B/R/Q, атаковані ворожим пішаком (перевірка двох клітин, звідки пішак міг би атакувати; напрямки для 0x88-дошки коректні — звірено з `isAttacked`, `core.mjs:540-548`): `score -= sign · cfgPawnThreat · (MATERIAL[pt]/100)`.
- **Параметри:** дефолт 0 (`evaluate.mjs:85`); конфіг `pawnthreat: 15` (`match.mjs:187`) → штрафи N=48, B=49.5, R=75, Q=135 cp. Нормалізація `/100` присутня — на відміну від hanging (§10), що є головним внутрішнім доказом неузгодженості масштабу hanging.
- **Особливості:** захищеність фігури не враховується (штраф навіть якщо фігура захищена і пішак не може вигідно взяти); кілька пішаків не сумуються (boolean); taper немає; cap немає, але масштаб помірний.
- **Перетин з hanging:** фігура під атакою пішака і без захисту отримає **обидва** штрафи при одночасному вмиканні (конфіги по одному цього не роблять) — подвійний облік (`CONFIRMED FROM REPOSITORY` за кодом).
- **Результати:** mate-suite 117/120, 281982 вузли; screen не проводився. Elo: `UNKNOWN`.

---

## 12. Зведені висновки та конфлікти

1. **Ordering-only:** historyGravity, captureHist, contHist, cont2Hist. **Tree-changing:** improving, probCut, singular, corrHist (за задумом), eval-терми kingDanger/hanging/pawnThreat. (`CONFIRMED FROM REPOSITORY`)
2. **Три масштабні дефекти/пастки** (`CONFIRMED FROM REPOSITORY`, арифметика): (а) gravity ріже ефективну вагу history в ordering у 64× через неузгодженість `max=16384` і знаменника `2²⁰`; (б) corrHist обмежений ±1 cp і має хибний індекс при eval-cache hit / structural tier; (в) hanging при вазі 10 = 10× матеріалу (див. окремий аудит).
3. **Мертві/оманливі параметри:** `singular.doubleMargin` не читається; `probCut.depth` — мінімум, не глибина верифікації; `kingDanger.scale=0` при enabled перетворюється на 1; `captureHist.scale=0` → 1; `ageHistory()` не викликається; гілка TT_LOWER у corrHist-оновленні недосяжна. (`CONFIRMED FROM REPOSITORY`)
4. **Конфаундинги експериментів:** `cont12` не ізолює cont2 і окремого cont2-конфіга немає; gravity одночасно змінює cont/cont2-оновлення і вагу history; improving одночасно чіпає RFP+futility+LMR (+мертвий LMP) без окремих ручок. (`CONFIRMED FROM REPOSITORY`)
5. **Тести:** лише default-off інваріант; жодної перевірки ввімкненої поведінки, формул чи масштабів. (`CONFIRMED FROM REPOSITORY`)
6. **Стан доказів** (стисло, деталі — evidence-аудит): improving і kdtuned — заявлені H0/негативні, але на 72 унікальних партіях inconclusive (негативний сигнал); gravity/capthist/cont1 — inconclusive null; cont12/probcut/singular/hanging/pawnthreat — лише mate-suite screen, Elo `UNKNOWN`; corrHist — жодних даних і немає конфіга. Твердження ROADMAP `main` про «capthist/cont unscreened» застаріле відносно screen-capthist (`CONFLICTED` між гілками; screen-capthist новіша).
7. **Назви в ROADMAP** `hangingPiece` (`ROADMAP.md:47,57`) не відповідають жодному параметру коду (`eval.hanging`) — SPSA за цією назвою мовчки нічого не тюнив би (`SUPPORTED BY REPOSITORY EVIDENCE`: `bench/spsa.mjs` ставить значення за шляхом без валідації існування).

`LOCAL_NETWORK_ACCESS: NONE` · `CODE_CHANGES: NONE` · `EXPERIMENTS: NONE` · `GITHUB_WRITES: NONE`
