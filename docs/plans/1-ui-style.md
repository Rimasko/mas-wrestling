# MAS: стиль интерфейса и промпты для Gemini

## Решение

Направление называется **«Доска и снег»**. Всё берётся из того, что уже есть в игре:

- панели и кнопки — деревянный брусок, как доска и мас;
- фон — зимняя ночь и свет софитов, акценты — снег и лёд;
- украшение — только свой орнамент из `apps/web/src/scene/ornament.ts` (рога-завитки), без мистики;
- синий и красный — стороны поединка. Это совпадает с правилами: шорты участников [красные или синие по жребию](https://www.mas-wrestling.ru/upload/iblock/aa3/aa32462848c5c8859d438a6bbf7cd6e3.pdf).

Все надписи в игре живые (текст, не картинка). Картинками идут только фактуры, фоны экранов и несколько украшений.

## Почему менять нынешнее меню

По снимкам 844×390 и 1440×900: на телефоне меню занимает весь экран, бойцов и арену почти не видно; справка по управлению стоит в четыре колонки и читается тяжело; арена, уровень и графика лежат одной стопкой без главного действия. Бой выглядит хорошо: шкалы по углам и кнопки снизу оставляем, меняем только оформление.

## Цвета

| Имя | Hex | Где |
|---|---|---|
| Ночь | `#0E1522` | фон экранов |
| Панель | `#172235` (80% непрозрачности поверх 3D) | подложки |
| Снег | `#F2F6FA` | основной текст |
| Иней | `#AEB9CC` | второстепенный текст |
| Лёд | `#9FD0FF` | линии, подсветка, «Жди» |
| Берёза | `#E2B97A` | главная кнопка, мас |
| Кора | `#6B4223` | нижняя грань кнопки, рамки |
| Чернила | `#1B120A` | текст на берёзе |
| Синий | `#2F7DF6` | игрок |
| Красный | `#E5433D` | соперник |
| Золото | `#F4C25B` | выбранное, победы, чемпион |
| Трава | `#58C98A` | шкала сил |

Почти все цвета уже есть в `apps/web/src/style.css`; новые — берёза, кора, чернила.

## Шрифты

| Где | Шрифт | Начертания |
|---|---|---|
| Заголовки, «Чэ!», счёт, имена бойцов | **Oswald** | 700 |
| Всё остальное | **Golos Text** | 500, 700 |

Проверено по самим файлам шрифтов (пакеты `@fontsource/*`, таблица символов): у обоих есть ҕ ҥ ө һ ү и заглавные, русская кириллица, лицензия [SIL OFL 1.1](https://openfontlicense.org/) — можно встраивать в игру бесплатно. Якутские буквы лежат в наборе `cyrillic-ext`, его надо подключить вместе с `latin` и `cyrillic`. Нужные файлы woff2 весят вместе около 77 КБ.

Шрифты кладём в саму игру, а не тянем с Google Fonts: так работает сборка одним файлом и нет запросов на чужие серверы.

**Не брать** (проверено, якутских букв нет): Russo One, Unbounded, Bebas Neue, Dela Gothic One, Alumni Sans, Sofia Sans Condensed, Ruslan Display. Запасные подходящие: Rubik, Tektur, Exo 2, Fira Sans Condensed.

## Кнопки, состояния, движение

Форма: брусок со срезанными углами (6 px) и нижней гранью 4 px цвета коры. Главная кнопка — берёза с тёмным текстом, обычная — тёмная панель с ледяной линией 1 px. Боевые кнопки остаются круглыми (под палец), с тонким деревянным кольцом. Минимальный размер 48×48 px, боевые не меньше нынешних.

| Состояние | Вид |
|---|---|
| Обычное | брусок с гранью |
| Наведение (компьютер) | ярче на 8%, поднимается на 1 px |
| Нажато | опускается на 3 px, грань исчезает |
| Выбрано | золотая рамка 2 px и маленький орнамент сверху |
| Недоступно / закрыто | 40% яркости, силуэт, замок |
| Фокус с клавиатуры | золотая обводка 3 px (рисовать через `box-shadow` внутри: срез углов обрезает обычную обводку) |

Движение: нажатие 90 мс; смена экрана 200 мс сдвигом, «как проехала доска»; экран «против» — две половины съезжаются за 250 мс; редкий снег в меню (выключается вместе с простой графикой). При `prefers-reduced-motion` остаётся только проявление.

## Экраны (телефон горизонтально, 844×390)

Отступы от краёв — по `safe-area`. На компьютере та же схема по центру, не шире 1100 px.

### 1. Заставка
Логотип, «МАС-РЕСТЛИНГ», «Нажми, чтобы начать». Здесь же грузятся модели.
```
|                 [ MAS ]                  |
|              мас-рестлинг                |
|        ▓▓▓▓▓▓░░░  Нажми, чтобы начать    |
```

### 2. Главное меню
3D-арена остаётся фоном и видна справа.
```
| MAS                          [вход] [⚙] |
| [ ТУРНИР        ]                        |
| [ Свободный бой ]        (3D: два бойца, |
| [ Вдвоём по сети]         камера плывёт) |
| [ Таблица       ]                        |
```
Кнопка «Продолжить турнир» появляется первой, если есть незаконченный. Справка по управлению уезжает в настройки; перед самым первым боем показывается один раз (в бою подсказок нет).

### 3. Выбор бойца
```
| ‹ Назад            ВЫБЕРИ БОЙЦА          |
| [большой     ]  [1][2][3][4]   [большой] |
| [портрет слева] [5][6][7][8]   [соперник]|
|  Имя, улус, вес      сила ▮▮▮▯  рывок ▮▮ |
|                    [ ГОТОВ ]             |
```
Показаны все восемь: шесть мужчин и отдельной группой две женщины. Выбранный боец определяет сетку и круг соперников. Закрытые бойцы — тёмный силуэт.

### 4. Сетка турнира
```
| Кубок · мужчины · средний        [меню]  |
| (1)─┐                                    |
| (2)─┴─┐                                  |
| (3)─┐ ├─┐                                |
| (4)─┴─┘ ├── [кубок]                      |
| ...   ──┘                                |
|                       [ НА ПОМОСТ ]      |
```
Мой путь подсвечен золотом, выбывшие тускнеют. Подписи в ячейке — портрет и имя.

### 5. «Против»
```
| [боец, синяя половина] ПРОТИВ [красная]  |
|  Имя · улус · вес             Имя · ...  |
|             Полуфинал · Ысыах            |
```
2 секунды или по нажатию.

### 6. Бой
Только шкалы и кнопки: имя и два кружка побед, «Хват / Баланс / Силы», таймер, положение маса, пауза; слева ◀ ▶, справа «Тяга», «Рывок», «Упор». Подсказок нет. Вместо «Ты» и «Соперник» — имена бойцов.

**Вид: «Кольцо-шкала»** (решение от 23 декабря 2026 года; макеты `docs/concepts/ui/hud-b.jpg` и `hud-b-desktop.jpg`, в git их нет). Главное — не закрывать игру. Это заменяет деревянное кольцо боевых кнопок из раздела про форму.

- Кнопки — полупрозрачные тёмные круги с тонкой светлой линией, значком и короткой подписью. Места и размеры на телефоне почти прежние, области нажатия не уменьшать.
- Кольцо вокруг «Тяги» показывает остаток сил и краснеет, когда их мало. Кольцо «Рывка» золотое, пока рывок доступен, иначе тусклое.
- Шкалы бойцов — без панелей, прямо на сцене, с тёмной подложкой под полосой и тенью у текста. У соперника всё зеркально, подписи справа.
- На компьютере вместо кругов — строка клавиш внизу: «Шаг A D», «Тяга J», «Рывок K», «Упор L». Круги показывать, если экраном управляют пальцами.
- Проверить читаемость на всех аренах, особенно на светлом Ысыахе. Если текст теряется, усилить тень или подложку, а не возвращать панели.

### 7. Пауза
```
|                  ПАУЗА                   |
| [Продолжить] [Настройки] [Сдаться]       |
```

### 8. Итог боя
```
|             СХВАТКА ТВОЯ                 |
|        Айаал  1 : 0  Дьулуур             |
|   причина одной строкой                  |
|        [ Дальше ]     [ Меню ]           |
```
После всего поединка добавляются очки.

### 9. Награждение
3D: боец поднимает мас на арене; снизу «Победитель кубка», очки, открывшийся боец, «В таблицу».

### 10. Таблица
```
| ‹ Назад   [Победители] [Лучшие] [Мои]    |
| 1  имя        боец     уровень    очки   |
| 2  ...                                   |
| ── моя строка всегда видна внизу ──      |
```

### 11. Настройки
Графика (полная/простая), звук, музыка, управление (справка), «Стереть прогресс», аккаунт.

### 12. Вход
```
|       Сохранить результат в таблице?     |
| [Google] [Яндекс ID] [Telegram]          |
|            [ Не сейчас ]                 |
|   что храним — ссылка                    |
```
Появляется только когда есть что сохранить. Набор кнопок должен отключаться по одной (см. документ о сохранении, раздел о законах).

### 13. Онлайн-комната
```
| Комната            ссылка [Скопировать]  |
| [я: боец, готов]     [друг: ждём...]     |
| связь: хорошая          [ГОТОВ] [Выйти]  |
```

## Что делаем кодом, а что картинкой

**Кодом:** все кнопки и панели (CSS), шкалы, линии сетки, таймер, весь текст, орнамент (из `ornament.ts` в SVG), снег, переходы, замки и значки, портреты бойцов (кадр из 3D-модели — так они всегда совпадают с бойцом).

**Картинкой (из Gemini):** фактура дерева, фактура тёмной панели, угловой и ленточный орнамент, изморозь по краю, кубок, фон заставки.

## Как пользоваться промптами

1. К каждому промпту приложи `front.jpeg` Айаала и чемпиона — так Gemini держит стиль.
2. Начинай каждый промпт с общей части (блок «STYLE»).
3. Картинки интерфейса — это образцы, а не готовые экраны: буквы в них могут быть испорчены, это нормально.

### STYLE (вставлять в начало)
```
Game user interface mockup, 16:9 landscape, for a mobile and desktop browser game about Yakut stick wrestling (mas-wrestling): two athletes sit facing each other, feet braced against a low wooden board, both pulling one short round wooden stick. Clean modern anime cel-shading, thick clean outlines, flat shadows, matching the attached character references. Materials: warm birch wood, dark bark, winter night blue, snow white, ice blue highlights. Decoration: simple curled horn-shaped Yakut-inspired ornament, used sparingly. No magic, no fantasy effects, no weapons. Original design, not based on any existing game. Large readable shapes for a phone screen. No small text; use blank plates instead of labels.
```

### Меню, вариант A — «Доска и снег»
```
Main menu screen. Left third: a vertical stack of four wide wooden plank buttons with chamfered corners and a darker bottom edge; the top one is larger and light birch. Top left: the single word MAS in bold carved letters. Right two thirds: a night arena with soft spotlights and falling snow, the navy-clad hero and the burgundy-clad champion sitting at the wooden board holding the stick. Two small round icon buttons in the top right corner. No other text.
```

### Меню, вариант B — «Софиты»
```
Main menu screen styled like a sports anime poster. Dramatic dark arena, two strong light beams. The two athletes in large close-up facing each other from left and right edges, a horizontal wooden stick gripped between them across the middle. The single word MAS large at the top. Along the bottom, a row of four dark glass buttons with a thin ice-blue outline and small curled ornament corners. No other text.
```

### Меню, вариант C — «Ысыах»
```
Main menu screen in bright summer daylight: a green meadow festival with tall carved wooden hitching posts, strings of coloured ribbons and a birch-bark conical tent in the background, blue sky. Athletes sit at the wooden board on a red and blue platform on the right side. On the left, four cream-white birch-bark style buttons with bark-brown borders. The single word MAS at the top left. No other text.
```

После выбора варианта замени в следующих промптах слово `CHOSEN` на `in the exact same style as the attached menu image` и приложи выбранную картинку.

### Выбор бойца
```
CHOSEN. Character select screen of a sports game. Centre: a grid of 4 by 2 square portrait tiles framed as wooden blocks, two tiles dark silhouettes with a small lock. One tile has a golden frame. Left side: large half-body portrait of the navy-clad hero with a blue accent; right side: large half-body portrait of the burgundy-clad champion with a red accent. Below the grid: empty stat bars and one wide birch button. No text.
```

### Сетка турнира
```
CHOSEN. Tournament bracket screen for eight athletes: eight small round portrait frames on the left and right sides, joined by thick wooden branching lines that meet at a simple wooden-and-gold cup in the centre. One path glows gold. One wide birch button at the bottom centre. Background: dark night blue wood with frost at the edges. No text.
```

### Экран «против»
```
CHOSEN. Versus screen before a match. The screen is split diagonally: left half deep blue with the navy-clad hero, right half deep red with the burgundy-clad champion, both seen half-body, calm focused faces. A horizontal wooden stick crosses the split in the middle with two hands gripping it from both sides. Blank name plates at the bottom. No text.
```

### Итог боя
```
CHOSEN. Victory result screen. The navy-clad hero stands on the platform raising the wooden stick above his head with both hands, warm spotlight, soft snow-like confetti, blurred crowd. Lower third: a wooden panel with a blank score area and two buttons. No text.
```

### Таблица
```
CHOSEN. Leaderboard screen. A large dark wooden board with six horizontal rows, each row has a blank plate, a small round portrait and a blank number area; the top three rows have gold, silver and bronze corner ornaments. Three tab buttons above. Background: blurred night arena. No text.
```

## Детали, которые пойдут в игру

Формат 1:1, если Gemini даёт его выбрать; если нет — 16:9, лишнее обрежу. Прозрачный фон Gemini часто подделывает «шахматкой», поэтому просим чёрный и вырезаем сами.

| Что | Промпт |
|---|---|
| Светлое дерево | `Seamless tileable texture of smooth light birch wood planks, hand-painted anime style, flat even lighting, no knots larger than a coin, no shadows, no text` |
| Тёмная панель | `Seamless tileable texture of very dark blue-brown weathered wood, hand-painted anime style, low contrast, flat lighting, no text` |
| Угол рамки | `A single L-shaped corner ornament made of curled horn-like scrolls inspired by Yakut decorative art, flat solid white, pure black background, centred, crisp vector-like edges, symmetrical along the diagonal, no text` |
| Лента-орнамент | `A horizontal seamlessly repeating ornament band of curled horn-like scrolls, flat solid white on pure black, crisp vector-like edges, no text` |
| Изморозь | `Hand-painted frost growing from the four edges of the frame, empty centre, white and pale blue on pure black, no text` |
| Кубок | `A sports trophy cup carved from birch wood with a gold rim, simple curled ornament, anime cel-shading, front view, pure black background, no text, no figures` |
| Фон заставки | `Wide 16:9 winter night landscape in Central Yakutia: snowy river terrace, larch forest silhouettes, a few warm windows far away, deep blue sky with stars, calm, anime background painting, empty centre, no people, no text` |

Эмблемы федераций и гербы улусов не копируем. Значок улуса на первом этапе не нужен; если понадобится, это простой природный знак (река, лиственница, конь), нарисованный кодом.

## Порядок

1. Три варианта меню. **Пришли мне:** все три картинки исходными файлами и напиши, какая нравится и что в ней не так.
2. Выбор бойца и экран «против» в выбранном стиле.
3. Сетка, итог боя, таблица.
4. Дерево, панель, угол, лента. Изморозь, кубок, фон — в конце.

Шрифты, цвета и кнопки можно делать кодом сразу, не дожидаясь картинок.
