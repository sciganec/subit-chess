# AGENT B — HARNESS FORENSIC AUDIT v1.0 (TASK B-02)

- **Repository:** `sciganec/subit-chess` (GitHub only, READ-ONLY)
- **Дата:** 2026-12-20
- **Гілки / SHA:** `main` = `de82ff5a03e14892be8ddd990e3c977916bdfb75` (містить звіти B-01 у `docs/audits/agent-b-v1.0/`; код harness ідентичний `d400a74`); `work/screen-capthist` = `c94b5727c05cac52a6de6d1b25d322027843934f`; `work/r0-r1` = `1c8b0030d2a9afa2b0333b3a12ab7b00e711c06c` (злита в main).
- **Досліджені джерела:** `bench/match.mjs` (усі 731 рядок), `bench/match_worker.mjs` (10), `bench/sprt_queue.sh` (16), `bench/sprt_queue.ps1` (25), `bench/spsa.mjs` (82), `bench/version_match.mjs` (274), `bench/uci_match.mjs` (125), `bench/fens/openings.epd` (48 позицій + 5 рядків коментарів), `bench/fens/CHECKSUMS`, `bench/series_report.mjs` на `work/screen-capthist` (44 рядки, через `git show`), `tests/bench.match_parallel.mjs` (13), `.gitignore`, `src/engine/index.mjs` (шлях `Engine.search`, детермінізм), `src/engine/book.mjs:118`, `src/engine/search.mjs` (deadline), історія git для `bench/match.mjs` і `bench/fens/openings.epd` (blame/log/-S).
- **Методологія:** статичний аналіз усього шляху конфігурація → індексація партій → гра → акумулятор/SPRT → серіалізація; арифметика. Рушій, тести, матчі, SPRT, benchmarks **не запускалися**. Локальні запуски: `NOT AVAILABLE — LOCAL ACCESS REQUIRED`.
- **Шкала:** `CONFIRMED FROM REPOSITORY` / `SUPPORTED BY REPOSITORY EVIDENCE` / `HYPOTHESIS` / `UNKNOWN` / `NOT AVAILABLE — LOCAL ACCESS REQUIRED` / `CONFLICTED`.

> **`bench/sprt.mjs` не існує** (`CONFIRMED FROM REPOSITORY`): окремого SPRT-модуля в репозиторії немає. SPRT живе всередині `bench/match.mjs`: `sprtStatus()` (491–506), `bayesEloFromRates()` (473–477), `ratesFromBayesElo()` (479–483), виклик і stopping — `makeAccumulator()` (590–622).

---

## 1. Повний шлях виконання

### 1.1 Розв'язання конфігурації

`CONFIRMED FROM REPOSITORY`:

- Іменовані конфіги — таблиця `CONFIGS` (`bench/match.mjs:28–232`, ~70 записів `{label, params, opts}`); Phase-1 хуки на рядках 177–187 (`gravity`, `capthist`, `cont1`, `cont12`, `improving`, `probcut`, `singular`, `kdtuned`, `kingdanger`, `hanging`, `pawnthreat`). Конфіга для `corrHist` немає.
- `resolveConfig(name)` (234–251): підтримує суфікс `name@depth` (фіксує глибину сторони); невідоме ім'я → помилка зі списком відомих. Валідації ключів `params` немає.
- Inline-конфіги: `makeGameRunner(opts)` (566–587) приймає `opts.cfgA/cfgB` напряму (шлях SPSA, `bench/spsa.mjs:61–62`); у цьому разі `opts.a/b` — лише текстові мітки (`'spsa+'/'spsa-'`), і саме вони потрапляють у серіалізований результат (див. §1.7).
- `newEngine(cfg)` (302–306): `cloneParams(DEFAULT_PARAMS)` + `mergeInto(params, cfg.params)` (335–345, рекурсивний deep-merge) + `new Engine(params, {ttBits:18, ...cfg.opts})`. **Deep-merge мовчки приймає невідомі/опечаткові ключі**: ключ, якого рушій не читає, просто додається в об'єкт — конфіг може бути тихим no-op без жодного попередження. Кілька іменованих конфігів дублюють дефолт (`rfp`, `fut2`, `nmmin2`, `asp15`, `outp35`) або свідомо no-op (`nostruct/noplans/plain`) — A/B на них міряє лише шум/колірний зсув harness.
- Два конфіги читають зовнішні файли: `texel` — `process.env.TEXEL_FILE` (рядок 200), `structfit` — `results/svf_weights.json` (gitignored). На свіжому клоні не відтворювані з GitHub.
- CLI: `parseArgs()` (528–564). Дефолти: games 20, depth 5, seed 1, maxPlies 300, a=`base`, b=`plain`, workers 1, elo0/elo1 = 0/15, alpha=beta=0.05. `--sprt` без `--games` → games=1000 (562). Невідомий аргумент → помилка; boolean-прапор не ковтає наступний аргумент.

### 1.2 Suite і seed

`CONFIRMED FROM REPOSITORY`:

- `loadSuite(path)` (288–300): без `--suite` — вбудований `OPENINGS` (256–269, **12 позицій**); з файлом — парсить EPD/FEN-рядки, відкидає коментарі `#` і теги `bm/c9/id`, вимагає ≥4 поля. Порожній/нечитабельний результат → мовчки fallback на вбудовані 12. **Дублікати FEN у suite не перевіряються**; ID позицій не зберігаються (тег `id` у файлі відкидається парсером).
- `bench/fens/openings.epd`: 48 позицій; SHA-256 у `bench/fens/CHECKSUMS` (`3a3cd1a8…`, оновлено 2026-11-28 після розширення 24→48). Harness checksum **не перевіряє** — файл може мовчки змінитися між запусками.
- `shuffle(list, seed)` (278–286): детермінований Fisher–Yates на LCG `s = (s*1103515245 + 12345) & 0x7fffffff`. Викликається лише за `--variety` (573), **на місці** (мутує масив suite). Seed впливає **тільки на порядок** позицій; набір позицій seed не змінює ніколи. Без `--variety` seed взагалі ні на що не впливає. Seed 0 → `s=1` (той самий порядок, що seed 1).
- `RUN_ID` у коді **не існує** (grep по `bench/` і `src/engine/` — 0 збігів). Ідентичність запуску нічим не фіксується, крім опцій у вихідному JSON.

### 1.3 Індексація партій і колір — ядро дефекту

`CONFIRMED FROM REPOSITORY` (`makeGameRunner`, 574–586):

```js
return (i) => {
  const fen = suite[i % suite.length];      // 575
  const aWhite = i % 2 === 0;               // 576  // colour balance
  ...
  return Object.assign({}, r, { score, fen, aWhite, opener: i % suite.length });
};
```

- Індекс позиції: `i mod s`, де `s = suite.length` (48 для openings.epd, 12 для вбудованого набору).
- Колір A: парність **глобального індексу партії** `i`, а не індексу позиції чи пари.
- Парності кольорів для кожної позиції **не гарантується**: за парного `s` позиція з індексом `j` у перемішаному suite завжди трапляється при `i ≡ j (mod s)`, отже `i mod 2 = j mod 2` — колір A для цієї позиції фіксований назавжди в межах запуску. Жодна позиція не грається обома кольорами. Коментар «colour balance» і твердження черг «paired openings with colour swap» (`bench/sprt_queue.sh:3`) **не відповідають коду** — `CONFLICTED`.
- Глобальний баланс кольорів при цьому дотримано: за парного N рівно N/2 партій A білими. Дефект не в балансі, а в тому, що колір **конфаундиться з позицією**: перевага білих/конкретної позиції приписується конфігурації A або B залежно від парності слота позиції після shuffle.
- Контраст у тому ж репозиторії: `bench/version_match.mjs:221–224` робить правильно — `pair = floor(i/2)`, `openingIndex = pair % openings.length`, `aWhite = i % 2 === 0`, тобто кожна позиція грається парою обома кольорами; циклення пар понад розмір suite попереджається, а `--strict-no-cycle` забороняє (201–206). Правильний патерн у проєкті існує, але в основний harness не перенесений.

### 1.4 Гра партії і детермінізм

`CONFIRMED FROM REPOSITORY`:

- `playGame()` (347–419): свіжі `Engine` для білих і чорних на кожну партію (348–351) — TT, history, Memory не переносяться між партіями. Глибина належить конфігурації, не кольору (366–370, виправлений історичний баг). Ліміт: `--nodes` замінює глибину (крім pin `@depth`), `--time` може стояти поруч (374–378). Помилка пошуку/нелегальний хід → `{error}` (382–397). Ліміт `maxPlies` (дефолт 300) → нічия «max plies» (418). Repetition-стек переноситься між інстансами (`adoptGamePosition`, 320–333).
- Детермінізм у fixed-nodes/fixed-depth режимі: `Math.random` у шляху match немає. Єдиний `Math.random` рушія — `bookMove` (`src/engine/book.mjs:118`), але книга доступна лише через UCI `OwnBook` (дефолт false, `src/engine/index.mjs:516,659`); match викликає `Engine.search` напряму, книга не задіяна. `Date.now()` у пошуку (`src/engine/search.mjs:648,687,738,773,781`) впливає лише за наявності deadline/softTime.
- **Time-режим недетермінований**: `--time` + `adaptiveTime` (дефолт true в Engine opts, `index.mjs:84`; allocateTime/updateBank, 301–324) роблять результат залежним від навантаження машини. Дублікати в time-режимі не дослівні, але залежність спостережень (та сама позиція+колір) зберігається.
- Висновок: за `--nodes` (протокол Phase-1 і SPRT-черги) партія повністю визначається трійкою (FEN, aWhite, пара конфігів + ліміти). Повтор комбінації = дослівний повтор партії, включно зі списком ходів і результатом. Це підтверджено артефактами в B-01 (42×3 + 6×4 у кожному 150-ігровому файлі).

### 1.5 Акумулятор, статистика, SPRT

`CONFIRMED FROM REPOSITORY`:

- `makeAccumulator(opts)` (590–622): fold строго в порядку індексів; W/D/L за `g.score` (1/0.5/0). **Помилка партії рахується поразкою A незалежно від сторони, що помилилася** (582: `score = r.error ? 0 : …` у `makeGameRunner`) — асиметрія на шкоду A; у Phase-1 артефактах помилок 0, тож на ті результати не вплинуло (`SUPPORTED`).
- `statsOf()` (439–471): mean score, SE = stdev/√n (sample stdev, n−1), CI95 = 1.96·SE, Elo-CI через похідну логістичної кривої в точці p (clamp 0.01–0.99). Усі формули припускають **незалежні** спостереження; жодної корекції на дублікати/кластери немає. Per-opening розбивка (`summarize`, 508–522) групує за `opener` = індекс у перемішаному suite, не за FEN-ID; за різних seed-ів той самий `opener` — різні позиції.
- `sprtStatus()` (491–506): trinomial BayesElo SPRT у стилі Cute Chess; Jeffreys prior +0.5 на кожен результат (496); `drawElo` оцінюється plug-in з поточної вибірки (497–498) і перераховується на кожній перевірці; scale-корекція elo0/elo1 (499–502); LLR — сума за W/D/L (503); межі `la = log(β/(1−α))`, `lb = log((1−β)/α)` = ∓2.94444 при α=β=0.05 (493–494). При n<2 або elo1≤elo0 → CONTINUE, LLR 0 (495).
- Stopping: перевірка **лише після непарного індексу** `i % 2 === 1`, тобто після кожної «пари» партій (596–601) — але «пара» тут — дві сусідні партії на **різних позиціях**, не кольорова пара однієї позиції. Рішення H0/H1 зупиняє прогін достроково; інакше — до `--games` (cap; черги ставлять 2000, дефолт SPRT 1000). Прогрес друкується кожні 20 партій (598). Фінальний `summary.a.sprt` — останній порахований статус або перерахунок у `finish()` (604–606).
- LLR лінійно масштабується з кількістю записів за фіксованих пропорцій W/D/L (крім prior +0.5): дослівні дублікати множать LLR приблизно на коефіцієнт повторів. Математика — Deliverable 2.

### 1.6 Паралельний драйвер

`CONFIRMED FROM REPOSITORY`:

- `runMatchParallel()` (636–662) + `bench/match_worker.mjs` (10 рядків): workers отримують `{init: opts}` і індекси `i` по одному; кожен worker будує власний `makeGameRunner` (власний shuffle тим самим seed → той самий suite-порядок). Результати складаються в `done` Map і fold-яться **строго за зростанням індексу** (`pump`, 646–651); SPRT stopping point той самий, що в послідовному прогоні; ігри в польоті після stop відкидаються (коментар 632–635). Склад і порядок вибірки від кількості workers не залежать; залежить лише wall-clock (і, в time-режимі, самі партії через навантаження).
- Помилка worker-а → весь прогін reject-иться (654–655), часткового результату немає.
- Тест `tests/bench.match_parallel.mjs` фіксує ідентичність послідовного/паралельного результату і SPRT stop (8 ігор; SPRT 40 ігор, elo1=400). У цьому аудиті тест не запускався; його існування — не доказ проходження на поточному SHA (`SUPPORTED BY REPOSITORY EVIDENCE` щодо наміру, `UNKNOWN` щодо факту прогону).

### 1.7 Серіалізація результату

`CONFIRMED FROM REPOSITORY`:

- Результат: `{configs:{a,b}, opts, games, summary:{a}}` (620), запис JSON з відступами за `--out` (726–730 у main). Кожна партія зберігається повністю: `over{result,reason}`, `plies` (SAN-список), `nodes`, `maxDepth`, `depthSeen`, `ms/mv`, `score`, `fen`, `aWhite`, `opener` (playGame return + 585). Первинні дані для перерахунку статистики **достатні** — саме це уможливило forensic-перерахунок B-01/B-02.
- Чого немає: commit SHA рушія/harness, resolved params (лише імена конфігів; для SPSA — мітки `spsa+/spsa-` без значень параметрів у match-результаті), SHA suite, timestamps, host/Node version, RUN_ID. `opts` серіалізується як переданий об'єкт (включно з `out`-шляхом і неіснуючим під `--nodes` `depth:5`).
- `.gitignore`: `results/*.json` ігнорується (крім `*-final.json`), `*.log` ігнорується. Вивід SPRT-черг `results/sprt_<hook>.json` за замовчуванням **не потрапляє в GitHub** — структурна причина неверифікованості SPRT-тверджень.
- `bench/series_report.mjs` (screen-capthist): перераховує W/D/L зі збережених партій (не довіряє summary), перевіряє збіг конфігів/опцій між серіями (30–34), рахує pooled LLR after-the-fact і чесно підписує це «not a sequential test» (7–8, 42). Дублікати не детектує; pooled статистика так само припускає незалежність.

### 1.8 Інші harness-и

`CONFIRMED FROM REPOSITORY`:

- `bench/spsa.mjs`: кожна ітерація — match theta+ vs theta− через той самий `makeGameRunner` (61–63), seed ітерації `seed*1000+k`, `--variety` увімкнено, suite openings.epd. **Той самий дефект**: за games=48 (Plan L) кожна ітерація — 48 унікальних комбінацій без кольорових пар; за games>48 — дослівні повтори всередині ітерації. Градієнт SPSA оцінюється на конфаундованій вибірці; різні ітерації з різними seed-ами частково переставляють, якій позиції дістанеться який колір, але всередині ітерації парності немає. Траєкторія зберігається (`history`, 68–70), відновлення з файлу підтримується (51–54).
- `bench/version_match.mjs`: коректний paired design (див. §1.3), even-games вимога (187), попередження/strict про циклення пар (201–206), git HEAD обох рушіїв у звіті (241–246 за нумерацією файлу: `gitHead`), openingId у рядках. Це найкращий наявний зразок протоколу в репозиторії.
- `bench/uci_match.mjs`: anchor проти Stockfish; **відкриттів немає взагалі** — кожна партія зі стартової позиції, колір чергується за `i%2` (95), movetime-режим (недетермінований), дефолтний шлях Stockfish — локальний Windows-шлях (83). Псевдореплікація іншого типу: одна позиція, залежність через час і суперника; статистична модель — mean/SE за партіями (119–122). Локальні anchor-прогони: `NOT AVAILABLE — LOCAL ACCESS REQUIRED`.
- Черги: `sprt_queue.sh` (hooks: gravity capthist cont1 cont12 probcut singular hanging pawnthreat; seed 31, 25k nodes, SPRT [0,15], games cap 2000, `--variety`, workers з env) і `sprt_queue.ps1` (той самий протокол, але список досі містить `kingdanger`, відкинутий у .sh — розбіжність списків, `CONFLICTED`). Обидві пишуть у gitignored `results/`.

### 1.9 Історія: коли з'явився дефект і як змінювався suite

`CONFIRMED FROM REPOSITORY` (git blame/log):

- Рядки 575–576 (`suite[i % suite.length]`, `aWhite = i % 2 === 0`) — з коміту `25dfefd` (2026-11-15, перший модульний harness). Логіка індексації/кольору **ніколи не змінювалася**; пізніші коміти лише обгортали її (workers `af1512b` 2026-12-19, inline-конфіги `e286548`).
- Suite: до 2026-11-21 файлу openings.epd не було (вбудовані 12 позицій, парний розмір — той самий дефект); `01a61af` (2026-11-21) додав 24 позиції; `8264f32` (2026-11-23) розширив 24→48 з метою «48-pair/96-game paired batches without opening-pair cycling» — мета стосувалася version_match-дизайну, але match.mjs paired-дизайну не має, тож розширення лише змінило період повтору з 24 на 48, не усунувши дефект.
- Отже, дефект зачіпає **всі** match.mjs-результати за весь час існування harness, коли кількість партій перевищувала розмір suite або коли робився висновок про парність кольорів: Gate 1–3 (100–200 ігор на 24 позиціях), A/B-кампанії листопада (48–400 ігор), budget sweep, Phase-1 скрини (300 на 48), SPSA-ітерації, будь-який SPRT за чергою. Точний перерахунок кожного — Deliverables 3–4; локальні прогони без артефактів у GitHub: `NOT INDEPENDENTLY VERIFIABLE FROM GITHUB`.

## 2. Відповіді на 13 питань

| # | Питання | Відповідь | Достовірність |
|---|---|---|---|
| 1 | Індекс позиції | `suite[i % s]` після опційного shuffle (575) | CONFIRMED |
| 2 | Колір рушія | A білими при парному глобальному `i` (576) | CONFIRMED |
| 3 | Парність кольорів позиції | **Не гарантується**; за парного s неможлива в межах запуску | CONFIRMED |
| 4 | Колір залежить від | глобального індексу партії; через `i≡j (mod s)` фактично — від парності слота позиції | CONFIRMED |
| 5 | Seed | LCG Fisher–Yates shuffle suite (278–286), лише за `--variety` | CONFIRMED |
| 6 | Seed змінює | тільки порядок, ніколи набір позицій | CONFIRMED |
| 7 | Різні RUN_ID/seed → ті самі партії | RUN_ID не існує; різні seed переставляють колірну прив'язку позицій, але множина можливих партій та сама (≤2s комбінацій FEN×колір); однаковий seed+конфіг+ліміти → дослівно ті самі партії | CONFIRMED |
| 8 | Повтори позицій | Так, період s; за N>s кожна позиція повторюється ⌊N/s⌋ або ⌈N/s⌉ разів | CONFIRMED |
| 9 | Дослівні повтори партій | Так у nodes/depth-режимі за N>s (детермінізм, §1.4); у time-режимі — ні, але залежність лишається | CONFIRMED / SUPPORTED |
| 10 | Повтори з переставленими кольорами | У межах одного запуску за парного s — **ніколи**; між seed-ами — випадково, ~половина позицій (Deliverable 2) | CONFIRMED |
| 11 | Workers | Склад/порядок/stopping не змінюються (fold за індексом); лише wall-clock; у time-режимі можуть змінити самі партії | CONFIRMED |
| 12 | Дострокове завершення | SPRT: перевірка після кожної пари партій (непарний i), stop на H0/H1; cap `--games`; помилка worker-а вбиває прогін; помилка партії = поразка A, прогін триває | CONFIRMED |
| 13 | Запис кожної партії | Так, повний (plies, fen, aWhite, score, reason, nodes, depth, ms); але без SHA/config-hash/RUN_ID/timestamps | CONFIRMED |

## 3. Висновки

1. `CONFIRMED FROM REPOSITORY`: проблема псевдореплікації підтверджується безпосередньо кодом і не є артефактом одного місця: вона закладена в парі формул індексації (575–576), підсилена детермінізмом fixed-node режиму, не лікується seed-ом (лише порядок), workers (лише швидкість) чи розширенням suite (лише період), і не детектується жодною перевіркою в harness, series_report чи тестах.
2. `CONFIRMED FROM REPOSITORY`: документація протоколу («paired openings with colour swap», «colour-balanced pair», «colour balance») описує дизайн, якого код не реалізує — `CONFLICTED` між коментарями/чергами та реалізацією. Коректний paired-дизайн існує поруч у `version_match.mjs`.
3. `CONFIRMED FROM REPOSITORY`: серіалізація партій достатня для незалежного перерахунку, але provenance недостатня для відтворення (немає SHA, resolved config, suite hash, RUN_ID), а gitignore за замовчуванням ховає SPRT-артефакти від GitHub.
4. `HYPOTHESIS`: жоден висновок про силу жодного хука, зроблений цим harness за N>s, не можна вважати встановленим без перерахунку на унікальних спостереженнях (Deliverable 4) або перемірювання за новим протоколом (Deliverables 5–6). Це стосується і негативних вердиктів.
5. Обмеження: локальні запуски, фактичне виконання черг і anchor-прогонів — `NOT AVAILABLE — LOCAL ACCESS REQUIRED`; чи запускався якийсь конкретний SPRT поза GitHub — `UNKNOWN` з доступних даних.
