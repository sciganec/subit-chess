# AGENT B — EXPERIMENT DATA RECONSTRUCTION v1.0 (TASK B-02)

- **Repository:** `sciganec/subit-chess`
- **Branch / commit:** `main` = `de82ff5a03e14892be8ddd990e3c977916bdfb75`; артефакти Phase-1 — `work/screen-capthist` = `c94b5727c05cac52a6de6d1b25d322027843934f` (код рушія там ідентичний `d400a74`, батьківському коміту поточного main)
- **Дата:** 2026-12-20
- **Режим:** READ-ONLY. Рушій, тести, матчі, SPRT не запускалися; виконано лише декомпресію опублікованих `.json.gz`, статичне читання коду й арифметичний перерахунок.
- **Джерела:** `bench/results/phase1/*.json.gz` (12 файлів) і `MANIFEST.md` (screen-capthist), `results/*-final.json` (main), `bench/match.mjs`, `bench/series_report.mjs` (screen-capthist), `bench/sprt_queue.sh/.ps1`, `CHANGELOG.md`, `docs/ROADMAP.md`, `.gitignore`, історія комітів усіх гілок.
- **Методологія:** кожен артефакт розібрано попартійно. Унікальна партія = трійка `(fen, aWhite, plies)` дослівно. Рахувалися: записи, унікальні FEN, унікальні FEN+колір, унікальні дослівні партії, розподіл кратності дублікатів, FEN з обома кольорами A, унікальні результати, W/D/L на всіх записах і на унікальних партіях, окремо по seed і pooled.
- **Рівні впевненості:** `CONFIRMED FROM REPOSITORY` / `SUPPORTED BY REPOSITORY EVIDENCE` / `HYPOTHESIS` / `UNKNOWN` / `NOT AVAILABLE — LOCAL ACCESS REQUIRED` / `CONFLICTED`.

## 1. Phase-1 артефакти: структура і provenance

`CONFIRMED FROM REPOSITORY`: усі 12 файлів мають однакову схему `{configs:{a,b}, opts:{...}, games:[...], summary:{a:{...}}}`. Кожен запис партії: `over{result,reason}, plies[] (SAN), nodes, maxDepth, depthSeen, ms, mv, score, fen, aWhite, opener`. Тобто первинні дані для перерахунку W/D/L і дублікатів повні.

Що є в `opts`: `games=150, depth=5, seed, maxPlies=300, a, b=base, suite=bench/fens/openings.epd, out (локальний шлях /tmp/an/...), quiet, variety=true, time=0, nodes=25000, sprt=false, elo0/elo1/alpha/beta`. Поле `workers` присутнє лише в capthist/cont1/kdtuned (=1) і відсутнє в gravity/improving/nmpd4 — артефакти згенеровані різними версіями harness.

Чого **немає** в жодному артефакті (`CONFIRMED`): commit SHA рушія чи harness, resolved-параметри конфігів (лише імена `gravity`/`base`), хеш suite, timestamps, версія Node, хост, RUN_ID. `depth=5` записано, але при `--nodes 25000` не використовується. Provenance коміту відновлюється лише з MANIFEST (capthist: `d400a74`; cont1: `aecae05`, engine = d400a74; ранні скрини: «main after 1fc984f–d66d9c1», точний SHA не названо — для kdtuned це ще й суперечить наявності `workers` і самого конфіга `kdtuned`, які з'явилися пізніше; `CONFLICTED`).

## 2. Реконструкція по артефактах (точно)

Усі шість хуків мають **ідентичну структуру дублікатів** — це властивість протоколу, а не даних:

| артефакт | записів | унікальних FEN | унікальних FEN+колір | унікальних партій | кратність | FEN з обома кольорами | помилок |
|---|---:|---:|---:|---:|---|---:|---:|
| gravity_s41 | 150 | 48 | 48 | 48 | 3×42, 4×6 | 0 | 0 |
| gravity_s42 | 150 | 48 | 48 | 48 | 3×42, 4×6 | 0 | 0 |
| **gravity pooled** | **300** | **48** | **72** | **72** | 3×39, 4×9, 6×21, 7×3 | **24** | 0 |
| capthist_s41 | 150 | 48 | 48 | 48 | 3×42, 4×6 | 0 | 0 |
| capthist_s42 | 150 | 48 | 48 | 48 | 3×42, 4×6 | 0 | 0 |
| **capthist pooled** | **300** | **48** | **72** | **72** | 3×39, 4×9, 6×21, 7×3 | **24** | 0 |
| cont1_s41 | 150 | 48 | 48 | 48 | 3×42, 4×6 | 0 | 0 |
| cont1_s42 | 150 | 48 | 48 | 48 | 3×42, 4×6 | 0 | 0 |
| **cont1 pooled** | **300** | **48** | **72** | **72** | 3×39, 4×9, 6×21, 7×3 | **24** | 0 |
| improving_s41 | 150 | 48 | 48 | 48 | 3×42, 4×6 | 0 | 0 |
| improving_s42 | 150 | 48 | 48 | 48 | 3×42, 4×6 | 0 | 0 |
| **improving pooled** | **300** | **48** | **72** | **72** | 3×39, 4×9, 6×21, 7×3 | **24** | 0 |
| kdtuned_s41 | 150 | 48 | 48 | 48 | 3×42, 4×6 | 0 | 0 |
| kdtuned_s42 | 150 | 48 | 48 | 48 | 3×42, 4×6 | 0 | 0 |
| **kdtuned pooled** | **300** | **48** | **72** | **72** | 3×39, 4×9, 6×21, 7×3 | **24** | 0 |
| nmpd4_s41 | 150 | 48 | 48 | 48 | 3×42, 4×6 | 0 | 0 |
| nmpd4_s42 | 150 | 48 | 48 | 48 | 3×42, 4×6 | 0 | 0 |
| **nmpd4 pooled** | **300** | **48** | **72** | **72** | 3×39, 4×9, 6×21, 7×3 | **24** | 0 |

Пояснення структури (`CONFIRMED FROM REPOSITORY`, `bench/match.mjs` `makeGameRunner`, рядки ~572-576 у main): suite = 48 позицій, `fen = suite[i % 48]`, `aWhite = i % 2 === 0`, seed лише тасує порядок suite (`shuffle`, Fisher-Yates на LCG). Період пари (позиція, колір) = 48, бо 48 парне: позиція на парній позиції в перетасованому порядку завжди грається A білими, на непарній — A чорними. Тому в межах одного seed: 150 записів = 48 унікальних партій (42 повторені 3 рази, 6 — 4 рази, бо 150 = 3·48+6), **жодної позиції обома кольорами**. Між seed 41 і 42 перетасовка інша: 24 позиції випадково опиняються на тій самій парності (та сама партія дослівно в обох серіях), 24 — на протилежній (та сама FEN, інший колір A, інша партія). Pooled: 300 записів = 72 унікальні партії; кратності 3/4/6/7 виникають як суми кратностей двох серій.

Унікальні результати: у кожному артефакті присутні всі три значення score {0, 0.5, 1} (`CONFIRMED`). Termination reasons записані попартійно (checkmate / max plies / fivefold / seventy-five-move), capped-партії рахуються нічиїми за `maxPlies=300` без ад'юдикації.

## 3. W/D/L: записи vs унікальні партії

| експеримент | серія | всі записи W/D/L | унікальні партії W/D/L |
|---|---|---|---|
| gravity | s41 | 60/30/60 | 19/10/19 (n=48) |
| gravity | s42 | 61/18/71 | 19/6/23 (n=48) |
| **gravity** | **pooled** | **121/48/131** | **28/13/31 (n=72)** |
| capthist | s41 | 69/28/53 | 22/9/17 (n=48) |
| capthist | s42 | 55/32/63 | 18/10/20 (n=48) |
| **capthist** | **pooled** | **124/60/116** | **29/16/27 (n=72)** |
| cont1 | s41 | 66/21/63 | 21/7/20 (n=48) |
| cont1 | s42 | 52/45/53 | 17/14/17 (n=48) |
| **cont1** | **pooled** | **118/66/116** | **29/16/27 (n=72)** |
| improving | s41 | 49/41/60 | 16/13/19 (n=48) |
| improving | s42 | 30/32/88 | 10/10/28 (n=48) |
| **improving** | **pooled** | **79/73/148** | **20/20/32 (n=72)** |
| kdtuned | s41 | 48/18/84 | 15/6/27 (n=48) |
| kdtuned | s42 | 46/19/85 | 15/6/27 (n=48) |
| **kdtuned** | **pooled** | **94/37/169** | **23/10/39 (n=72)** |
| nmpd4 | s41 | 43/45/62 | 14/14/20 (n=48) |
| nmpd4 | s42 | 53/28/69 | 17/9/22 (n=48) |
| **nmpd4** | **pooled** | **96/73/131** | **24/16/32 (n=72)** |

## 4. Перевірка MANIFEST

`CONFIRMED FROM REPOSITORY`: уся арифметика MANIFEST відтворюється з артефактів точно — W/D/L кожної серії і pooled, score, Elo, CI, LLR (див. Statistical Reassessment), 0 помилок, збережені summary дорівнюють перерахованим. Розбіжності (`CONFLICTED`/`UNKNOWN`): (а) заявлені `.log` файли відсутні в GitHub (`*.log` у `.gitignore`); (б) provenance ранніх скринів розмита і для kdtuned внутрішньо суперечлива (див. §1); (в) reproducibility re-check capthist (8 партій bit-for-bit) не має артефакта — `NOT INDEPENDENTLY VERIFIABLE FROM GITHUB`; (г) MANIFEST називає протокол «paired colours», що код не реалізує (§2).

## 5. Gate-артефакти main (`results/*-final.json`)

Той самий дефект, менший suite: на момент Gate 1-3 suite мав 24 позиції, seed 7, depth 4-5, `--variety`. 100 записів = **24 унікальні партії** (20×4 + 4×5), 200 записів = ті самі 24 (16×8 + 8×9), жодної позиції обома кольорами.

| артефакт | записів | унікальних | W/D/L записи | W/D/L унікальні | score унікальні |
|---|---:|---:|---|---|---:|
| gate1-base-base-final.json | 100 | 24 | 49/17/34 | 12/4/8 | 58.3% |
| gate2-depth-postkill-final.json | 100 | 24 | 75/8/17 | 18/2/4 | 79.2% |
| gate2-depth5-vs-4-final.json | 100 | 24 | 58/20/22 | 14/5/5 | 68.8% |
| gate3-a1-base-vs-noqchecks-final.json | 100 | 24 | 61/4/35 | 15/1/8 | 64.6% |
| gate3-a1-postkill-final.json | 100 | 24 | 58/4/38 | 14/1/9 | 60.4% |
| gate3-base-vs-base-control-final.json | 100 | 24 | 49/17/34 | 12/4/8 | 58.3% |
| gate3-base-vs-base-postkill-final.json | 100 | 24 | 45/17/38 | 11/4/9 | 54.2% |
| gate3-noctx-final.json | 100 | 24 | 49/17/34 | 12/4/8 | 58.3% |
| gate3-noplans-final.json | 100 | 24 | 36/21/43 | 9/5/10 | 47.9% |
| gate3-nostruct-200-final.json | 200 | 24 | 74/42/84 | 9/5/10 | 47.9% |
| gate3-nostruct-final.json | 100 | 24 | 36/21/43 | 9/5/10 | 47.9% |
| gate3-plain-final.json | 100 | 24 | 45/17/38 | 11/4/9 | 54.2% |

`gate7-targeted-vs-uniform-final.json` — не матч, а позиційний звіт (28 позицій, records без партій); псевдореплікації партій там немає, але й Elo з нього не виводиться.

Наслідок: історичні Gate-висновки (depth pays, A1 quiet checks, structural ordering kill на 200 іграх) спираються на 24 унікальні партії кожен. Точкові оцінки переважно зберігаються, інтервали — ні (див. Statistical Reassessment §6).

## 6. Експерименти без первинних даних

Для кожного: **`NOT INDEPENDENTLY VERIFIABLE FROM GITHUB`** (`CONFIRMED FROM REPOSITORY` — пошук по дереву й історії всіх гілок):

- **cont12, probcut, singular, hanging, pawnthreat, kingdanger (scale 1)** — існують лише конфіги в `bench/match.mjs`, рядки в SPRT-черзі та mate-suite screen у ROADMAP (solved/120, вузли). Жодного match-артефакта.
- **Agent A historyGravity SPRT, seed 31** (1280 ігор, 561/241/478, LLR 2.94784) — жодного артефакта, звіту чи цих чисел у GitHub; `bench/sprt_queue.sh` пише у `results/sprt_<hook>.json`, а `.gitignore` ігнорує `results/*.json` (крім `*-final.json`). Факт і умови локального запуску: `NOT AVAILABLE — LOCAL ACCESS REQUIRED`.
- **Seed 32** — жодної згадки в коді, документації чи історії комітів (`git log --all -S/-G` і grep по дереву: порожньо). Будь-який результат із seed 32: `NOT INDEPENDENTLY VERIFIABLE FROM GITHUB` / `NOT AVAILABLE — LOCAL ACCESS REQUIRED`.
- **SPSA-траєкторія kingDanger** — лише підсумок у CHANGELOG (scale 0.6→0.5065, 40 ітерацій); `results/spsa_*.json` свідомо поза git (ROADMAP Plan L). Не верифікується.
- **Stockfish anchor** (`docs/ANCHOR_2026-12-18.md`) — звіт без первинних партій. Не верифікується.
- **UCI/version-match A/B** з CHANGELOG — результати посилаються на gitignored локальні JSON. Не верифікуються.

Відсутні партії не реконструювалися і не домислювалися.

## 7. Висновки і обмеження

1. `CONFIRMED`: псевдореплікація повна і структурна: Phase-1 «300 ігор» = 72 унікальні партії, Gate «100/200 ігор» = 24. Дублікати дослівні, включно зі списком ходів і результатом.
2. `CONFIRMED`: парність кольорів у межах серії відсутня повністю; pooled 24 FEN мають обидва кольори лише випадково, через різні перетасовки seed 41/42, і не утворюють спроєктованих пар (див. Statistical Reassessment §4).
3. `CONFIRMED`: арифметика MANIFEST чесна щодо записів; дефект не в підрахунку, а в тому, що записи не є незалежними спостереженнями, і в provenance (немає SHA/конфігів/timestamp в артефактах).
4. Обмеження: реконструкція можлива лише там, де артефакти опубліковані. Усе локальне — `NOT AVAILABLE — LOCAL ACCESS REQUIRED`. Унікальна партія ≠ незалежне спостереження: 72 унікальні партії pooled містять 24 FEN двічі (обидва кольори) і 24 FEN один раз, тож незалежних кластерів щонайбільше 48.
