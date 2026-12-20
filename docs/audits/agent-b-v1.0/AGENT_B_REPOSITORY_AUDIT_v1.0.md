# AGENT B — REPOSITORY AUDIT v1.0 (TASK B-01)

- **Repository:** `sciganec/subit-chess` (GitHub only, READ-ONLY)
- **Дата перевірки:** 2026-12-19 (America/New_York)
- **Гілки / HEAD:**
  - `main` = `d400a74372200c5227c5cf03c342c12f9709bca3` (2026-12-19 19:20 -0500, merge `work/r0-r1`)
  - `work/screen-capthist` = `c94b5727c05cac52a6de6d1b25d322027843934f` (2026-12-19 21:06 -0500; **2 коміти попереду `main`**, merge-base = `d400a74`; diff vs main: лише CHANGELOG/ROADMAP + `bench/results/phase1/*` артефакти + `bench/series_report.mjs`)
  - `work/r0-r1` = `1c8b0030d2a9afa2b0333b3a12ab7b00e711c06c` (повністю злита в `main` мерджем `d400a74`; окремого незлитого коду немає)
  - Інших гілок на віддаленому репозиторії на момент перевірки немає (`git ls-remote`). Теги: зокрема `v3.0.19` = `2de61c1`, `v3.0.18` = `19baf27`.
- **Досліджені файли:** дерево `main` (492 файли), `package.json`, `readme.md`, `CHANGELOG.md`, `docs/ROADMAP.md`, `docs/DECISIONS.md`, усі 25 модулів `src/engine/*.mjs`, `bench/match.mjs`, `bench/sprt_queue.sh/.ps1`, `bench/spsa.mjs`, `bench/epd_check.mjs`, `tests/*` (склад і покриття механізмів), `.github/workflows/ci.yml`, `results/*.json`, а також diff і `bench/results/phase1/MANIFEST.md` гілки `work/screen-capthist`.
- **Обмеження:** локальна мережа, PC1/PC2, GPU, worker API, локальні черги й неопубліковані файли недоступні й не досліджувалися. Код не запускався: жодних матчів, SPRT, benchmark-експериментів чи тестових прогонів у межах цього аудиту не виконувалося; усі висновки — статичний аналіз опублікованого коду та арифметичний перерахунок опублікованих артефактів. Наявність конфігурації/тесту/скрипта не трактується як доказ виконання експерименту.
- **Шкала достовірності:** `CONFIRMED FROM REPOSITORY` / `SUPPORTED BY REPOSITORY EVIDENCE` / `HYPOTHESIS` / `UNKNOWN` / `NOT AVAILABLE — LOCAL ACCESS REQUIRED` / `CONFLICTED`.

---

## 1. Загальна структура

`CONFIRMED FROM REPOSITORY` (дерево `main@d400a74`): 492 файли; `docs/` 186, `ver/` 110 (історичні HTML-снапшоти версій), `bench/` 86, `tests/` 46, `src/` 26, `results/` 24. Рушій — ES-модулі без runtime-залежностей (`package.json`: `dependencies: {}`, лише devDependency `jsdom`, Node ≥ 20); постачається як один офлайн HTML (`src/subit_chess_v3.0.19.html` + копія `index.html`), зібраний `build/bundle.mjs` інлайнінгом графа імпортів. Версія в `package.json`, `src/engine/index.mjs:32` (`VERSION='3.0.19'`) і назві бандла узгоджені; уся робота після v3.0.19 (хуки, Phase-1 скрини, Plan L) живе в `[Unreleased]` CHANGELOG і ще не має релізного тега — тобто **поточний `main` не є жодним релізом**, і результати експериментів треба прив'язувати до SHA, а не до «v3.0.19».

Архітектурно це два шари в одному репозиторії:

1. **Шахове ядро** (гарячий шлях): `core.mjs` (1222 рядки), `search.mjs` (1535), `evaluate.mjs` (1324), `fen.mjs`, `book.mjs`, `kpk.mjs`, `smp.mjs`/`smp_worker.mjs`, `uci_stdin.mjs`, фасад `index.mjs` (827).
2. **SUBIT-надбудова** (аналіз/UI/пояснення, не гарячий шлях пошуку): `percept.mjs`, `structure.mjs`, `context.mjs`, `plans.mjs`, `meta.mjs`, `budget.mjs`, `uncertainty.mjs`, `belnap.mjs`, `field.mjs` (816), `explain.mjs`, `topology.mjs`, `differential.mjs`, `verify.mjs`, `learn.mjs`, `evolve.mjs`.

`CONFIRMED`: структурне впорядкування ходів видалено (Gate 3 / ADR 0023; `evaluate.mjs:130-133`, ключі `ordering.struct/context = 0` залишені для сумісності конфігів); плани/context впливають на UI та uncertainty, а не на вибір ходу. Це важлива межа: більшість SUBIT-модулів не можуть ні допомогти, ні зашкодити Elo напряму — лише через час, якщо їх викликають у гарячому шляху (див. §9).

## 2. Move generation і позиція (`core.mjs`)

`CONFIRMED FROM REPOSITORY`:

- Представлення: **0x88 mailbox** (`onBoard = (sq & 0x88) === 0`, `core.mjs:69`), дошка 128 клітин, фігура = `type | (color<<3)`, хід упаковано в одне число (`encodeMove`, `core.mjs:85-92`: from 7 біт, to 7, promo 3, flags 5). Bitboard немає.
- `Position` (`core.mjs:242`): `generateMoves(capturesOnly)` (рядок 648) — псевдолегальні ходи; легальність перевіряється make + `isAttacked(kingSq)` у пошуку та в `legalMoves()` (852-863). `makeMove` (882) / `unmakeMove` (996) з undo-об'єктом, інкрементний Zobrist (дві половини; en passant хешується лише коли взяття можливе — коміт `d66d9c1`, FIDE 9.2.2), piece-list (`listSq/listCnt`), `phaseMaterial`, стек повторень (`pushRep/popRep`, `repetitionCount`), `ttKey` з бакетом halfmove-clock (ADR 0021).
- `isAttacked(sq, byColor)` (540) — сканування променів по 0x88; `perft/perftDivide` (1174/1189) як верифікаційний інструмент.
- Матеріальні значення: `MATERIAL = [0,100,320,330,500,900,0]` centipawns (`core.mjs:45`). **Дублікат джерела правди:** `DEFAULT_PARAMS.material = {P:100,N:320,B:330,R:500,Q:900}` (`evaluate.mjs:36`) використовується для PST-таблиць fast-eval (`evaluate.mjs:259,421`), тоді як SEE, ordering, hanging/pawnThreat, percept/plans беруть константу `MATERIAL` з `core.mjs`. Тюнінг `params.material` (напр. SPSA/Texel) мовчки розійдеться з SEE/ordering — прихована залежність, `CONFIRMED`.

## 3. Search (`search.mjs`)

`CONFIRMED FROM REPOSITORY` (усі рядки — `main@d400a74`):

- Iterative deepening + aspiration (`Searcher.search`, ~696-820), PVS/null-window re-search у корені (`negamaxRoot`, 832-895) і в `negamax` (896+), quiescence з quiet checks на першому рівні та SEE-pruning (`quiescence`, 1368+), check extension (ply < 8 у `negamax`, без обмеження ply у корені), draw-правила FIDE всередині пошуку (75 ходів / fivefold / dead material — термінальні; 50 ходів / threefold — грабельні, 912-922).
- Pruning/reduction за замовчуванням **увімкнені**: null-move (minDepth 2, R=3, max 4; `evaluate.mjs:92`, `canNull` 1322+), LMR (minDepth 3, minMoveIndex 3, reduction 1, maxReduction 1 — дуже консервативний; `evaluate.mjs:95`, застосування 1185-1208), futility (margin 120, maxDepth 2; 1159-1168), RFP (margin 120/ply, maxDepth 3; 954-957), SEE у qsearch (`see.enabled/qsearchPrune: true`), aspiration window 15.
- Default-**off** хуки: probCut, singular, lmrLog, lmp, iir, countermove, contHist, cont2Hist, captureHist, historyMalus, historyGravity, improving, corrHist, structExtension, quietThreatExtension, qSee, seePrune (`evaluate.mjs:93-121`). Деталі кожного — Deliverable 2.
- **TT-move-before-movegen** реалізовано (1045-1110): хід з TT пробується до генерації ходів, з `isPseudoLegalTTMove` guard і fallback-перевіркою, що хід справді є в згенерованому списку (1113-1122). ROADMAP Phase 2 («TT move before move generation» як майбутнє) у цьому місці **застарілий** — `CONFLICTED` між документацією та кодом; пізніший запис ROADMAP («TT-move-first is present») це визнає.
- Вузли рахуються як `this.nodes++` на кожен зроблений хід у negamax/qsearch/root/probCut; node-limit перевіряється в `checkStop` (647). Це визначення «node» — внутрішнє; порівняння NPS з іншими рушіями некоректне без калібрування (`SUPPORTED`).

### Transposition table

`CONFIRMED` (`TranspositionTable`, `search.mjs:268-385`): SoA typed arrays (Float64 keys — 53-бітний ключ, Int32 scores/moves/age, Int8 depths/flags), розмір за замовчуванням 2^18 записів (~22 B/запис за CHANGELOG; UCI `Hash` міняє bits 10..23), індекс `key % size`, заміна: інший ключ / stale / менша глибина / рівна глибина без втрати exact (store, 363-377), mate-score ply-нормалізація (`toTT/fromTT`), **age-правило ADR 0022**: запис дійсний лише в межах покоління пошуку, що його записав (`maxAge=0`) — TT фактично очищується логічно на кожен root search, між ходами партії таблиця не працює (це свідоме рішення з задокументованою причиною, 248-262, але це й пряма втрата ефективності пошуку; див. Deliverable 5).
- `probe()` повертає також `partial` записи (bound не спрацював) — використовуються як hint; `probeInfo()` (346) — для singular; `moveFor()` (378) **не перевіряє age** і в production-коді не викликається (лише тест `tests/engine.eval.mjs:272` фіксує, що stale move повертається) — мертвий/небезпечний API: якби його підключили, він порушив би ADR 0022. `ttMoveFor()` (1299-1307) age перевіряє, але вимагає `depths[idx] >= depth`, що робить singular extension рідшим, ніж задумано його власною умовою `tti.depth >= depth-3` (1018) — неузгодженість умов, `CONFIRMED`.
- SharedArrayBuffer-варіант для Lazy SMP (`smp.mjs`, 47 рядків): helpers лише гріють спільну TT, рішення — main thread; запис key-last/read-key-twice проти torn entries. SMP не входить у браузерний бандл.

### Move ordering і history

`CONFIRMED` (`MoveOrder`, 388-600): порядок pv > tt > tactic (MVV-LVA ×10 + SEE-корекція) > killers (2/ply) > countermove > history, плюс quiet-threat бонус (`maxAttackedVictim`, 496-500). History — `Int32Array(2*128*128)`, бонус `depth²`-подібний через `addHistory` (538-548), нормалізація `/HISTORY_MAX` у score (486), періодичне `>>=1` aging (590). Cont/cont2/capHist таблиці виділяються завжди (навіть коли хуки вимкнені) — пам'ять, не час. Деталі формул — Deliverable 2.

## 4. Evaluation (`evaluate.mjs`)

`CONFIRMED`:

- Два рівні: **fast tier** `evaluateFast` (477+) — tapered material+PST (злиті таблиці `flatMid/flatEnd` Int32Array, 255-297), mobility, bishop pair, pawn structure з pawn-hash кешем (16384 записи, epoch-інвалідація, 284-300), rook files, king shield/open file, outpost; і **structural tier** `structuralVector` (846+) — SVF-9 `V=(M,K,A,D,C,T,Q,R,X)` із насиченням `h(x)=x/(1+|x|/s)`, interaction-членами та context re-weighting (`scalarize`, 1046). Пошук за замовчуванням іде fast (`evalMode:'fast'`, `evaluate.mjs:125`); structural/hybrid — опції аналізу.
- Усі ваги — centipawn-шкала (`evaluate.mjs:31` коментар; `E_MAX=30000`). Default-off eval-хуки: `hanging: 0`, `pawnThreat: 0`, `kingDanger {enabled:false, scale:0}`, `kingZone/kingAttack/fd*: 0`, `kpk: false` (83-88). Формули hanging/pawnThreat/kingDanger — Deliverables 2-3; тут фіксую головне: **pawnThreat нормалізований діленням на 100** (`evaluate.mjs:737`), **hanging — ні** (`evaluate.mjs:711`).
- Параметри: `DEFAULT_PARAMS` + `cloneParams` (JSON deep clone) + `paramsFromJSON/deepMerge` (140-165). Deep-merge не валідує ключі: невідомий/опечатковий ключ у конфігу мовчки додається і нічого не робить — ризик тихих no-op експериментів (`CONFIRMED` за кодом; чи траплялося — `UNKNOWN`).

## 5. Конфігурації експериментів (`bench/match.mjs`)

`CONFIRMED` (`CONFIGS`, `bench/match.mjs:28-230`, ~70 іменованих конфігів):

- Phase-1 хуки по одному: `gravity, capthist, cont1, cont12, improving, probcut, singular, kingdanger, kdtuned, hanging (eval.hanging=10), pawnthreat (eval.pawnThreat=15)` (177-187). **`corrHist` (pawn correction history) не має match-конфіга взагалі** — механізм існує в коді й дефолтах, але його не можна увімкнути через harness без inline-конфіга; у ROADMAP Phase 1 він теж відсутній у списку. Прогалина покриття, `CONFIRMED`.
- `cont12` вмикає contHist+cont2Hist одночасно (180) — ефект не ізолюється (відоме обмеження, підтверджую).
- Кілька конфігів є **no-op або дублюють дефолт**: `nostruct/noplans/plain` (свідомо, після Gate 3 — підписані як no-op), а також `rfp` (RFP уже enabled за замовчуванням), `fut2` (= дефолт maxDepth 2), `nmmin2` (= дефолт), `asp15` (= дефолт window 15), `outp35` (= дефолт outpost 35) — ці не підписані як no-op; A/B проти `base` на них міряє лише шум harness. `CONFLICTED` з очікуванням «конфіг = зміна однієї змінної».
- `texel` конфіг читає файл із `process.env.TEXEL_FILE` (200); `structfit` — `results/svf_weights.json` (gitignored) — на свіжому клоні ці конфіги не відтворювані з GitHub (`CONFIRMED`).
- Harness: детермінований за seed, paired colours, `--nodes/--depth/--sprt`, `--workers N` (child processes, злиття в index order — заявлена ідентичність послідовному прогону, тест `tests/bench.match_parallel.mjs`), per-opening звіт, SPRT trinomial. Статистика й артефакти — Deliverable 4.
- `bench/sprt_queue.sh`: SPRT [0,15], α=β=0.05, 25k nodes, **seed 31**, `--games 2000`, вивід у `results/sprt_<hook>.json`. **`.gitignore` ігнорує `results/*.json`** (крім `*-final.json`) — тобто первинні артефакти SPRT-прогонів за цим скриптом за замовчуванням **не потрапляють у GitHub**. Це структурна причина, чому SPRT-твердження не верифікуються з репозиторію (Deliverable 4).

## 6. Тести і CI

`CONFIRMED`:

- `tests/` — 45 `.mjs` + `test.js`; `npm run test:engine` запускає 38 файлів, `test:app` — 2 (`package.json` scripts). Поза `npm test`: `engine.cross_game_clusters/invariants/probe`, `engine.smp_soak`, `release.manifest` (окремий `test:manifest`), legacy `test.js` (`test:legacy`). Тобто частина тестів існує, але не є гейтом.
- Покриття по суті: perft, zobrist, movegen oracle + differential fuzz (`bench/fuzz/`), UCI robust, SMP race/stress, mates guard (≥95% зі 120 доведених матів на depth 10, baseline 97.5% — заявлено в ROADMAP/CHANGELOG; сам прогін у цьому аудиті не виконувався, `SUPPORTED BY REPOSITORY EVIDENCE`), search regressions із фіксацією default-off стану хуків (`tests/engine.search_regressions.mjs:392-410`).
- CI (`.github/workflows/ci.yml`): build-drift check (бандл байт-у-байт, Node 20/22), test:engine, test:app, 4-ігровий match-smoke, release лише на тег. CI **не** запускає SPRT/bench і не перевіряє експериментальні артефакти.
- Тести фіксують поведінку, а не силу: жоден тест не є доказом Elo (узгоджено з принципом завдання і власною документацією репозиторію).

## 7. Документація: CHANGELOG / ROADMAP / README

Сильні сторони (`CONFIRMED`): CHANGELOG веде негативні результати нарівні з позитивними, з W/D/L і CI; ROADMAP має pre-registered gates і kill criteria; ADR у `docs/DECISIONS.md` (1061 рядок) фіксують рішення з причинами. Це незвично добра доказова культура для проєкту такого розміру.

Неузгодженості (`CONFLICTED`, усі перевірені по файлах `main@d400a74`):

1. **Дата з майбутнього:** CHANGELOG `[Unreleased]` містить секцію «2026-12-20 — UCI hang fix» і ROADMAP — «State update (2026-12-20, main @ d8de102)», хоча коміт `d8de102` датовано 2026-12-19 17:47 -0500, а перевірка — 2026-12-19. Документація датована на день уперед відносно коду, який описує.
2. **ROADMAP відстає від HEAD:** state update посилається на `d8de102`, тоді як `main` уже `d400a74` (Plan L merge), а `work/screen-capthist` ще на 2 коміти попереду з результатами capthist/cont1, яких у `main` ROADMAP/CHANGELOG ще немає (capthist +9 Elo є лише на гілці). Читач `main` не бачить найсвіжіших результатів.
3. **README застарів кількісно:** «16 modules» (фактично 25 файлів у `src/engine/`), «test:engine (34 files)» (фактично 38), «theory/ (52 specs)» в одному місці й «88 theory documents» в іншому, openings «24 FENs» (фактично `bench/fens/openings.epd` — 48 позицій + 5 рядків коментарів; CHANGELOG фіксує розширення 24→48). Історичні секції README (v3.0.11 measured status) не позначені як історичні в місці читання і можуть читатися як поточні.
4. **ROADMAP внутрішньо суперечливий за фазами:** superseded-план 2026-12-18 (Phase 1-5) збережено під новим Plan v3.1/Plan L; Phase 2 досі описує TT-move-first як майбутню роботу, хоча він реалізований; Phase 1 порядок хуків включає `improving` і `kingdanger`, які пізніші секції вже закрили як негативні. Без читання всіх шарів легко взяти скасований план за чинний.
5. **Сила гри:** ROADMAP заявляє «~2250-2500 vs Stockfish UCI_Elo at 100-300 ms (indicative only)», `docs/ANCHOR_2026-12-18.md` — первинне джерело; це `SUPPORTED BY REPOSITORY EVIDENCE` як звіт про локальний прогін, не незалежно верифіковано з GitHub (первинних партій anchor-прогону в репозиторії немає — перевірено по дереву; `NOT INDEPENDENTLY VERIFIABLE FROM GITHUB`).

## 8. Дублювання, мертвий код, приховані залежності

`CONFIRMED FROM REPOSITORY` (статичний grep по `src/engine`, `bench`, `tests`):

- **Мертві параметри** (визначені в `DEFAULT_PARAMS`, ніде не читаються): `search.extensionBudget` (`evaluate.mjs:118`), `search.maxDepth/nodeLimit/timeLimitMs` як params (121-123; search бере ліміти з opts, не з params), `plan.rootBonus` (137), `singular.doubleMargin` (94; double extension не реалізовано — лише `ext`), `ordering.struct/context` (свідомо, сумісність).
- **Мертвий/небезпечний API:** `TranspositionTable.moveFor` без age-перевірки (§3); `MoveOrder.counter` Map (`search.mjs:393`) поряд із `cm` Int32Array — два механізми countermove; `addCounter` (530-532) і score використовують лише `cm`, Map ніде більше не читається/не пишеться — мертве виділення, `CONFIRMED`.
- **Невикористовувані експорти** (≤1 вживання поза визначенням): `PIECE_TYPE, PROMO_* , whitePawnAttacks/blackPawnAttacks/knightAttacks/kingAttacks` (core), `BOARD_FILES/BOARD_RANKS/FIELD_TYPES` (field), `REL_TYPE_NAME` (percept), `U_LABEL` (uncertainty). Не шкідливо, але роздуває поверхню API і бандл.
- **Дублювання механізмів:** king-safety існує щонайменше у чотирьох варіантах одночасно — `kingShield/kingOpenFile` (default on), `kingZone`, `kingAttack`, `kingDanger` (default off) плюс FD-терміни `fdAttackWeight/fdPressure`; hanging/pawnThreat частково дублюють SEE/qsearch-логіку тактичної вразливості. Кожен окремо default-off, але простір комбінацій і ризик подвійного рахунку при спільному ввімкненні ніде не задокументований.
- **Приховані залежності:** (а) `params.material` vs `MATERIAL` (§2); (б) pawn-hash epoch і `lastPawnHashIndex()` — corrHist залежить від того, що `evaluateFast` щойно обчислив pawn hash саме цієї позиції (`search.mjs:938-951`); якщо static eval прийшов з іншого шляху (structural tier), індекс може належати іншій позиції — ризик, `HYPOTHESIS`, потребує цільового тесту; (в) `TABLES/TABLES_SIG` глобальний кеш PST у `evaluate.mjs` — два Engine з різними params в одному процесі (match harness!) перемикають таблиці за сигнатурою; коректність залежить від повноти сигнатури, вартість — перебудова при чергуванні конфігів (`SUPPORTED`); (г) глибина/час у match залежать від `adaptiveTime` opts, а не лише від params — конфіг без opts не повністю описує умови експерименту.

### Критична знахідка harness: псевдореплікація партій

`CONFIRMED FROM REPOSITORY` (перевірено особисто на артефактах `gravity_s41/s42.json.gz` гілки `work/screen-capthist` і коді `bench/match.mjs:572-576`): suite має 48 позицій, гра `i` бере `suite[i % 48]`, колір A — `aWhite = i % 2 === 0`. Оскільки 48 парне, та сама позиція завжди грається тим самим кольором A; seed лише перемішує порядок suite. За детермінованого fixed-node рушія кожен цикл із 48 ігор повторює ті самі партії дослівно (включно зі списком ходів): «150 ігор» = 48 унікальних (42×3 + 6×4), pooled «300» двох seed-ів = 72 унікальні. Отже: (а) заявлене «paired colours / colour swap» фактично не реалізоване — жодна позиція не грається обома кольорами; (б) усі CI/LLR, пораховані як для n=300 незалежних ігор, завищують точність приблизно вдвічі; (в) SPRT за `sprt_queue.sh` (2000 ігор, той самий suite) так само містить щонайбільше 48 унікальних партій на seed. Деталі й перерахунок кожного результату — Deliverable 4. Це найважливіший дефект доказового контуру репозиторію.

## 9. Потенційні регресії та ризики

1. `HYPOTHESIS`: SUBIT-надбудова у гарячому шляху. `Evaluation.evaluate` у structural/hybrid режимах тягне percept/structure/context/field; якщо якийсь match-конфіг або UI-режим вмикає hybrid, NPS падає на порядок і fixed-node порівняння перестають бути порівняннями сили за рівного часу. За замовчуванням fast — безпечно.
2. `CONFIRMED` (код) / ефект `UNKNOWN`: TT age=0 означає холодну TT на кожен хід; у fixed-node матчах це однаково для обох сторін, у timed/UCI грі — пряма втрата глибини проти рушіїв зі збереженою TT.
3. `CONFIRMED`: LMR maxReduction=1 і futility/RFP margins — консервативні; дерево ширше, ніж у типових рушіїв, що частково пояснює NPS/глибину (Deliverable 5). Це не дефект, а незатюнений простір.
4. `SUPPORTED`: бандл-HTML у git (кілька копій: `src/`, `index.html`, `ver/.../v3.0.19`) — CI ловить drift лише для поточної версії; `ver/` копії не перевіряються.
5. `UNKNOWN`: чи відповідає заявлений baseline mates guard 97.5% і «test:engine green» поточному `d400a74` — у цьому аудиті тести не запускалися (обмеження завдання); статус CI на GitHub поза обсягом статичного аудиту файлів.

## 10. Висновок Deliverable 1

`CONFIRMED`: репозиторій — зрілий для свого масштабу дослідницький рушій: чисте ядро (0x88, PVS, TT, SEE, qsearch), дисциплінована default-off політика хуків, сильна документація негативних результатів. Головні структурні ризики не в ядрі, а в доказовому контурі: SPRT-артефакти за замовчуванням gitignored, corrHist без конфіга, no-op конфіги без позначок, документація відстає/суперечить HEAD у кількох місцях, дублювання джерел матеріальних значень і king-safety механізмів. Жоден із 11 механізмів не ввімкнений за замовчуванням — отже, жоден результат Phase-1 не описує поведінку shipped-рушія, і жодне твердження про силу не може спиратися на них без окремого рішення власника.
