# AGENT B — EXPERIMENT ROADMAP v1.0 (SUBIT-CHESS)

- **Репозиторій:** `sciganec/subit-chess`; **гілка:** `main`; **commit:** `d400a74372200c5227c5cf03c342c12f9709bca3`
- **Дата:** 2026-12-19. **Режим:** READ-ONLY планування. Жоден експеримент, матч, SPRT чи benchmark **не запускався**; числа вибірок — аналітичні обчислення аудитора.
- **Досліджені файли:** `bench/match.mjs` (CONFIGS, SPRT, workers), `bench/match_worker.mjs`, `bench/sprt_queue.sh`, `bench/fens/mates.epd`, `bench/fens/openings.epd`, `bench/fens/CHECKSUMS`, `tests/engine.mates_guard.mjs`, `src/engine/search.mjs`, `src/engine/evaluate.mjs`, `docs/ROADMAP.md`, `CHANGELOG.md`.
- **LOCAL_NETWORK_ACCESS: NONE. CODE_CHANGES: NONE. EXPERIMENTS: NONE. GITHUB_WRITES: NONE.**

## 0. Стан, від якого плануємо (`CONFIRMED FROM REPOSITORY` / reported)

- Конфіги-кандидати існують, усі default-off, ваги first-guess: `gravity, capthist, cont1, cont12, improving, probcut, singular, kingdanger, kdtuned, hanging, pawnthreat` (`bench/match.mjs:176-188`).
- Заявлені вимірювання (300 ігор, 25k nodes, seeds 41/42): `improving` −81 Elo [−117,−47]; `nmpd4` −41 [−76,−7]; `historyGravity` −12 [−47,+25]; `kingDanger` tuned −89 [−128,−52] (`CHANGELOG.md:22-24,38-49`). **Усі ці verdict недійсні у заявленій точності** — див. наступний пункт; коректний статус кожного: inconclusive, для improving/kdtuned — негативний сигнал, що потребує перемірювання.
- **КРИТИЧНО — псевдореплікація harness (`CONFIRMED FROM REPOSITORY`, Deliverable 4):** suite = 48 позицій, гра `i` бере `suite[i % 48]` і колір `aWhite = i % 2 === 0` (`bench/match.mjs:572-576`); 48 парне ⇒ позиція завжди грається тим самим кольором, seed лише тасує порядок, детермінований fixed-node рушій повторює партії дослівно. «150 ігор» = 48 унікальних, «300» = 72, SPRT на 2000 = щонайбільше 48 унікальних на seed. Paired colours фактично немає. **Жоден експеримент із цього roadmap не запускається до виконання Етапу 0** (виправлення harness), а всі числа вибірок нижче означають **унікальні** партії.
- **Screen-before-tune протокол уже прийнятий у репозиторії**: спочатку screen хука 300 ігор × 25k проти base, тюнити лише не-явно-негативні (`docs/ROADMAP.md:530`, `CHANGELOG.md:24`). Цей roadmap його зберігає і посилює статистично.
- **Застереження SPSA/kingDanger**: тюнінг на 5k nodes не відрізнив scale 0.6 від 0.5, а сам терм виявився шкідливим; дешевий тюнінг не рятує неправильний механізм і оптимізує мілкий пошук (`docs/ROADMAP.md:55-61`). Жоден SPSA до проходження screen; фінальний кандидат — лише після підтвердження на 25k і SPRT.
- Mate screen (120 позицій): base 117/120, 307 852 вузли; `probcut`/`singular` ідентичні base (не тригеряться на мілкому наборі); `cont12` 116, `kingdanger` 116, `hanging` 116 (`docs/ROADMAP.md:508`). Це screen коректності, **не** сила.

## Етап 0 (передумова всього): виправити harness і протокол

Без цього етапу будь-який подальший результат успадковує псевдореплікацію. Це план для власника/Agent A; Agent B код не змінює.

1. **Paired openings по-справжньому:** одиниця експерименту — пара ігор на одній позиції обома кольорами (pentanomial-статистика), або suite, розмір якої ≥ кількості пар, з унікальною позицією на пару. Мінімум для screen 300 ігор = 150 позицій; для SPRT cap 4000 = 2000 позицій (великий opening book, напр. збалансований EPD-набір із фільтром за eval-балансом).
2. **Uniqueness gate в harness:** перед підрахунком статистики harness зобов'язаний рахувати унікальні (fen, aWhite, moves) і падати/попереджати, якщо унікальних < запланованих; звіт містить обидва числа.
3. **Provenance в артефакті:** commit SHA обох сторін, resolved params (не лише імена конфігів) + їх hash, seed, SHA-256 suite, nodes/time, workers, Node version, timestamps, host class. Артефакти SPRT не можуть бути gitignored за замовчуванням — або публікуються (gz, як phase1), або твердження позначається NOT INDEPENDENTLY VERIFIABLE.
4. **Контрольний прогін після виправлення:** base vs base на новому протоколі має дати score, сумісний із 50% у межах CI, і 0 дублікатів; лише тоді переміряти шість Phase-1 скринів (gravity, capthist, cont1, improving, nmpd4, kdtuned) як нові експерименти, не об'єднуючи зі старими числами.
5. **SPRT-черга** (`sprt_queue.sh/.ps1`) оновлюється під новий протокол і cap (див. §1.3) до будь-якого запуску; старий seed-31 результат historyGravity не може бути «підтверджений» повторним запуском того самого дефектного протоколу.

## 1. Статистика: скільки ігор треба

### 1.1 Припущення
Частка нічиїх з reported матчів: gravity 48/300=16%, nmpd4 73/300=24%, improving 73/300=24%, kdtuned 37/300=12% (`CHANGELOG.md:22-49`). Плануємо за d≈0.19–0.25 (консервативно; нижча частка нічиїх = більша дисперсія = більше ігор). Дисперсія рахунку однієї гри біля p=0.5: Var=(1−d)/4. Elo→score: p=1/(1+10^(−Elo/400)).

### 1.2 Фіксована вибірка, потужність 80%
Двосторонній α=0.05 (z=1.96+0.84); в дужках односторонній α=0.05. d=0.22 (діапазон d=0.19–0.25 змінює n приблизно +4%/−4%):

| Ефект | Ігор (двостор.) | Ігор (одностор.) |
|---|---|---|
| 5 Elo | ≈29 600 | ≈23 300 |
| 10 Elo | ≈7 400 | ≈5 800 |
| 15 Elo | ≈3 300 | ≈2 600 |
| 20 Elo | ≈1 850 | ≈1 460 |

Наслідки: 300 ігор дають SE≈17.7 Elo, 95% CI ≈±35 Elo — screen ловить лише грубі регресії (як −81/−89) і **не може** підтвердити +10…15. 1000 ігор: CI ±19; 2000: ±13.4; 4000: ±9.5. Твердження «+15 Elo» на 300 іграх статистично неможливе; null на 300 (gravity) — не доказ відсутності ефекту.

### 1.3 SPRT
Реалізація: trinomial BayesElo SPRT, Jeffreys prior, зупинка після парної гри (`bench/match.mjs:491-506,597-600`), bounds ±2.944 при α=β=0.05. Очікувана кількість ігор (ASN, аналітично/симуляційно аудитором, d=0.22; **не** запуск рушія):

| elo0/elo1 | ASN при істинному elo1 | ASN при середині | Коментар |
|---|---|---|---|
| 0/15 (поточна черга) | ≈2 200 | ≈3 700 | cap 2000 у `bench/sprt_queue.sh` обрізає ~40% прогонів до verdict |
| 0/10 | ≈5 000 | ≈8 200 | для малих ефектів; дорого |
| −5/10 | ≈2 200 | ≈3 600 | «не гірше −5, ціль +10»: практичніший gate прийняття |
| 0/20 | ≈1 250 | ≈2 000 | лише для грубих ефектів |
| 0/5 | ≈20 000 | ≈33 000 | недосяжно; 5 Elo цим harness не вирішується |

Рекомендації: (а) підняти cap SPRT 0/15 до **4000** і звітувати «no decision at cap» як окремий результат, не як H0; (б) для прийняття в default розглядати elo0=−5/elo1=10 як основний gate (захист від шкоди + реалістична ціна), 0/15 — як сильніший варіант за наявності бюджету; (в) α=β=0.05 лишити; α=β=0.01 подвоює ціну без потреби на цьому етапі; (г) ніколи не об'єднувати LLR окремих запусків (репозиторій це вже вимагає, `bench/sprt_queue.sh` коментар) і не перезапускати SPRT «до H1» — це ламає α.

### 1.4 Множинні порівняння і залежність
8+ хуків × screen+SPRT: за α=0.05 очікувано ~1 хибний H1 на 20 тестів. Для confirmatory етапу — pre-registration списку і Holm-корекція або α=0.01 на фінальному gate. Ігри не незалежні: 48 opening-позицій (`bench/fens/openings.epd`, checksum у `CHECKSUMS`) повторюються з обміном кольорів; ефективна вибірка менша за кількість ігор, per-seed розбіжності вже бачили (improving 46.3% vs 30.7%, `CHANGELOG.md:49`). Звітувати per-seed і per-opening, не лише pooled; розширити opening suite перед великими SPRT або стратифікувати аналіз за opening.

### 1.5 Fixed nodes vs fixed time
25k nodes/move — детерміновано і відтворювано, але: дорогі eval-терми (hanging/kingDanger/pawnThreat, isAttacked-цикли `evaluate.mjs:700-741`) отримують безкоштовний час; ordering-хуки (capthist/cont) платять вузлами, а не часом. Тому: screen і SPRT — fixed nodes; **перед зміною default — підтвердження за фіксований час** (напр. 100–300 ms/move, як anchor) на тій самій машині. Розбіжність fixed-node vs timed = результат, а не помилка; звітувати обидва.

### 1.6 Бюджет часу (reported throughput)
25k nodes ≈ 9 ігор/хв на 2 workers (`docs/ROADMAP.md:56`): 300 ігор ≈0.6 год, 2000 ≈3.7 год, 4000 ≈7.4 год (2 workers); на 8 workers лінійно ~4× швидше (`HYPOTHESIS` масштабування, перевірити на цільовій машині). Планувати чергу від цього, а не від бажаного n.

## 2. Коректність перед силою (етап 0, без ігор)

Для кожного хука до будь-якого матчу:
1. **Trigger-аудит**: лічильники спрацювань (probCut спроб/відсікань, singular extensions, cont/capthist оновлень) на наборі позицій середньої гри глибини ≥8. Хук, що не тригериться, не тестується матчами (урок mates screen, §0).
2. **hanging scale — спочатку перевірка, потім screen.** `CONFIRMED`: `score -= sign*MATERIAL[pt]*cfgHanging` (`evaluate.mjs:711`), MATERIAL у centipawns (N=320,B=330,R=500,Q=900), конфіг `hanging:10` (`bench/match.mjs:187`) ⇒ штраф N=3200, Q=9000 cp — на порядок більше матеріалу самої фігури; `pawnThreat` натомість нормалізовано `/100` (`evaluate.mjs:737`). Класифікація аудитора: `LIKELY SCALE ISSUE` (деталі — окремий hanging-аудит). Screen `hanging:10` як є — марна витрата; кандидати після перемасштабування: cfg ∈ {0.03, 0.1, 0.3} (≈10/32/96 cp за коня), кожен окремий screen.
3. **Декомпозиція зв'язаних хуків** (див. §3): нові конфіги в `bench/match.mjs` як окремі записи, старі не перевизначати (інакше результати непорівнянні).
4. Tactical gates (§4) зелені на base і на кандидатi.

## 3. Ізоляція змінних (обов'язкові розщеплення)

- **cont12 зв'язує contHist+cont2Hist** (`bench/match.mjs:179`): ефект не атрибутується. Потрібні `cont1` (є), **`cont2only`** (немає — додати), `cont12` лише як інтеграційний тест після ізольованих. Аналогічно scale cont і cont2 не тюнити одночасно.
- **historyGravity діє не лише на history**: `addHistory`, `addContHistory`, `addCont2History` усі застосовують gravity (`search.mjs:535-577`), а `addCaptureHistory` — ні (`search.mjs:580-588`). Тому gravity×cont — факторний дизайн 2×2: {base, gravity, cont1, gravity+cont1}; інакше «ефект gravity» може бути ефектом gravity-в-cont. Також зафіксувати: gravity змінює масштаб history (max 16384 проти clamp 2^20), тобто взаємодіє з ordering-вагами і malus.
- **improving зв'язує чотири механізми**: RFP margin (`search.mjs:959`), futility margin (`search.mjs:1161`), LMP limit (`search.mjs:1171`, сам LMP default-off — взаємодія лише за ввімкненого LMP), LMR +1 (`search.mjs:1197,1203`), плюс вартість static eval на вузлах. Поточна конфігурація вже відхилена (−81); будь-яке повернення — лише як нові окремі хуки `impr-rfp`, `impr-fut`, `impr-lmr` з власними screen, не «improving з іншими маржами» під тим самим іменем.
- **probCut / singular**: оцінювати не лише Elo: trigger rate, частка відсікань/розширень, вплив на mate/tactical набори глибшого рівня (minDepth singular=6, probCut depth=5 — mates.epd їх не бачить), seldepth і nodes-to-depth. Singular розширює дерево (efficiency−, можливо сила+), probCut відсікає (efficiency+, ризик тактичної сліпоти) — звітувати обидва ефекти окремо.
- **Eval-терми** (hanging після rescale, pawnThreat): ізолювати від kingZone/kingDanger (спільний king-zone код `evaluate.mjs:671-698`); не вмикати два eval-терми в одному screen.

## 4. Tactical regression gates

- `bench/fens/mates.epd`: 120 доведених матів (mate 1–3), guard ≥95% на depth 10 у `test:engine`, baseline 97.5% (`tests/engine.mates_guard.mjs:10`, `CHANGELOG.md:30`). Gate: кандидат не нижче base−1 позиція і не нижче 95%; падіння = stop незалежно від Elo.
- Gauntlet 12/12 (`bench/gauntlet_strength.mjs`) — обов'язковий перед default.
- Для probCut/singular/improving-похідних mates.epd недостатній (мілкий): додати глибший tactical EPD (mate 3–5 / bm-позиції з перевіреним розв'язком) і міряти solved + nodes; до його появи висновки про тактичну безпеку цих хуків — `UNKNOWN`.
- Fuzz/perft/conformance чисті для будь-якої зміни коду (не лише конфігу).

## 5. Відтворюваність і артефакти (кожен експеримент)

Публікувати разом із результатом (JSON + короткий MD): commit SHA рушія і harness; повний diff конфігу vs control + hash серіалізованого params; seed(s); openings файл + SHA-256 (зразок уже є в `bench/fens/CHECKSUMS`); nodes/time control; workers; машина/CPU, Node/V8 версія; W/D/L per seed і per opening; LLR-траєкторія для SPRT; trigger-лічильники; capped/error ігри; сирі результати ігор (або стислі) для перерахунку статистики. Ідентифікатор експерименту: `EXP-<дата>-<hook>-<configHash8>-<commit7>`; перейменування конфігу = новий експеримент. Результат без цих полів — `NOT INDEPENDENTLY VERIFIABLE`.

## 6. Поетапний план (конкретна таблиця)

Control скрізь: `base` (shipped defaults), 25k nodes, **справжні paired colours на розширеному suite після Етапу 0**, якщо не зазначено інше. Screen = 300 **унікальних** ігор (150 пар) — лише відсів грубих регресій; прохід screen ≠ прийняття.

| Етап | Експеримент | Diff vs control | Рішення |
|---|---|---|---|
| 0.1 | Trigger-аудит усіх хуків | лічильники, без зміни поведінки | не тригериться → не в чергу |
| 0.2 | hanging rescale | cfg 10 → кандидати 0.03/0.1/0.3 | screen лише перемасштабовані |
| 0.3 | Нові конфіги `cont2only`, `impr-*` (за потреби) | окремі записи CONFIGS | — |
| 1.1 | screen `capthist` | captureHist on, scale 1 | CI верх <0 → drop; інакше → SPRT-черга |
| 1.2 | screen `cont1` | contHist on | те саме |
| 1.3 | screen `cont2only` | cont2Hist on | те саме |
| 1.4 | screen `probcut` | probCut depth5/margin100 | + tactical gate §4 |
| 1.5 | screen `singular` | singular minDepth6/margin2 | + tactical gate §4 |
| 1.6 | screen `pawnthreat` | pawnThreat 15 | timed-перевірка вартості eval |
| 1.7 | screen `hanging@0.1` (і сусіди за результатом) | hanging 0.1 | не тюнити до screen |
| 1.8 | screen `gravity` уже є (null) | — | одразу SPRT або drop за бюджетом |
| 2.x | SPRT тих, хто пройшов screen | elo0=−5/elo1=10 (або 0/15), α=β=0.05, cap 4000 | H1 → етап 3; H0 → drop+запис; cap без verdict → «unresolved», не повторювати той самий SPRT |
| 3.1 | Timed confirmation | 100–300 ms/move, ≥1000 ігор | знак ефекту має збігатися з fixed-node |
| 3.2 | Tactical gates + gauntlet + fuzz | §4 | будь-який fail = stop |
| 4.1 | Інтеграція: прийняті хуки разом | комбінація проти base, SPRT | ефекти не адитивні (`docs/ROADMAP.md:80`); комбінація гірша → відкат останнього |
| 4.2 | Факторні пари за підозрою взаємодії | gravity×cont1 2×2 | атрибуція перед default |
| 5 | SPSA лише для прийнятого механізму | один вектор, ≥25k або timed, потім окреме підтвердження ≥1000 ігор + SPRT | урок kingDanger: SPSA не воскрешає відхилений хук |

Пріоритет усередині етапу 1 — за prior репозиторію (ordering раніше eval, `docs/ROADMAP.md:79`): capthist → cont1/cont2only → probcut/singular → pawnthreat/hanging-rescaled. `kingdanger`/`improving`/`nmpd4` у чергу не повертаються без нового механізму під новим іменем.

## 7. Критерії прийняття / відхилення / зупинки

- **Прийняти в default**: SPRT H1 (pre-registered elo0/elo1/α/β/cap) + timed confirmation того самого знаку + tactical gates + gauntlet 12/12 + артефакти §5 повні. Рішення власника окремо (репозиторій: default не змінюється без вказівки власника).
- **Відхилити**: SPRT H0; або screen CI повністю <0; або tactical gate fail; або timed знак протилежний fixed-node без пояснення. Записати негативний результат у CHANGELOG (практика репозиторію зберігається).
- **Зупинити/не починати**: хук не тригериться; scale/коректність не перевірена (hanging); бюджет не тягне ASN обраного SPRT (тоді чесний результат — «unresolved», а не 300 ігор із висновком про +15); конфіг зв'язує ≥2 механізми без факторного плану.
- **Заборонено**: peeking із зупинкою «коли красиво» поза SPRT; об'єднання запусків; зміна elo0/elo1/cap посеред прогону; тюнінг до screen; висновок про Elo з mate-вузлів.

`EXPERIMENT_ROADMAP: READY`
