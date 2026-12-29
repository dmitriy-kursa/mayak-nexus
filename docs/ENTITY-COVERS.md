# Картинки записей по умолчанию (v0.6.29)

У записи, у которой нет своей картинки, теперь показывается не фэнтези-пейзаж, а
**одна нейтральная картинка на её тип**. Пул общий для всех миров: фэнтези, sci-fi,
современность, исторические миры — одна и та же пятёрка.

## Как устроено в коде

- `src/lib/entities.ts` — `entityDefaultCovers` (тип → файл) и `entityDefaultCover(value)`.
- `worlds/[slug]/EntityCard.tsx` — плитка и строка списка энциклопедии и «Избранного».
- `worlds/[slug]/[entitySlug]/page.tsx` — картинка в шапке страницы записи.
- `page.tsx` — карточки «Новые записи» на главной.
- `worlds/[slug]/CoverImage.tsx` — если файл не загрузился, показывает значок типа на
  нейтральном фоне (без чужих пейзажей).
- `worlds/worlds.module.css` — старые фоны `[data-kind=…]` с `1.webp/2.webp/sky.webp`
  заменены на `var(--c-surface-3)`; знаковый слой остался только как запасной.

## Файлы

Положить в `public/images/entities/`:

| Тип записи | Файл |
|---|---|
| Персонаж | `character.webp` |
| Локация | `location.webp` |
| Фракция | `faction.webp` |
| Артефакт | `artifact.webp` |
| Событие | `event.webp` |

**Формат:** WebP, 2048×1024 (2:1, как `--ar-card`), sRGB, ≤ 300 КБ.
Картинка показывается плиткой 2:1 и обрезается в квадрат 64×64 в строке списка —
поэтому главный объект держим в центре, с запасом по краям. На странице записи
картинка вписывается в рамку 21:9 целиком.

## Общий стиль серии (один на все пять)

- Тёмный, почти пустой фон; палитра приглушённая: графит, аспидно-синий, тёмно-серый
  и **один тёплый янтарно-золотой акцент** (цвет акцента сайта — `#e8b775`).
- Мягкий направленный свет сверху-слева, глубокие тени, лёгкая дымка, тонкое зерно.
- Один объект/сцена в центре, чистый силуэт, минимум деталей — должно читаться в 64 px.
- Без текста, букв, цифр, логотипов, водяных знаков, рамок, значков, рун и геральдики.
- Без жанровых примет: ни замков, драконов и магии, ни кораблей, роботов и неона,
  ни современной техники, вывесок и оружия.

**Общий negative prompt:**

```
text, letters, numbers, typography, watermark, signature, logo, emblem, coat of arms,
runes, glyphs, UI, frame, border, collage, multiple panels, detailed faces, fantasy castle,
dragon, magic glow, sword, spaceship, robot, neon, modern city, skyscrapers, cars, guns,
bright saturated colors, cartoon, anime, low contrast, blurry, cropped subject,
off-center subject, extra limbs, deformed hands
```

---

## 1. Локация — `location.webp`

Что на картинке: пустой пейзаж без людей и построек; извилистая тропа уходит от
переднего плана к далёкому горизонту между пологими холмами, на горизонте — невысокая
гряда гор, вдоль линии горизонта мягкое свечение, в долинах дымка. Читается как «место».

```
Empty genre-neutral landscape: a winding path starts at the bottom center and leads
the eye to a distant low horizon between gentle hills, a modest mountain ridge on the
skyline, soft warm dawn glow along the horizon, thin mist in the valleys, a wide open
sky. No people, no buildings, no towers, no vehicles, no fantasy or sci-fi elements.
Wide shot, horizon slightly below the middle of the frame, the path as the central
leading line. Dark cinematic digital painting, muted palette of charcoal and slate
with a single warm amber-gold accent, soft directional light from the upper left,
deep shadows, subtle haze and fine film grain, clean readable silhouette, centered
composition with generous negative space. --ar 2:1
```

## 2. Персонаж — `character.webp`

Что на картинке: один обезличенный человеческий силуэт в полный рост, в центре, в
простой длинной одежде без украшений, лицо скрыто тенью; по контуру — тонкий тёплый
свет. Читается как «человек / герой записи».

```
A single faceless human figure standing still in the center, full length, seen from
a three-quarter rear view, wearing a plain undecorated long coat, arms relaxed at the
sides. The figure is a clean dark silhouette with a thin warm amber rim light tracing
its contour; face and identity hidden in shadow. No armor, no weapons, no insignia,
no visible facial features, no technology. Dark cinematic digital painting, muted
palette of charcoal and slate with a single warm amber-gold accent, soft directional
light from the upper left, deep shadows, subtle haze and fine film grain, centered
composition with generous negative space. --ar 2:1
```

## 3. Фракция — `faction.webp`

Что на картинке: одно пустое знамя на высоком древке и несколько человеческих
силуэтов плечом к плечу внизу; на полотнище нет ни герба, ни надписей. Читается как
«группа / сообщество под одним знаменем».

```
A tall plain banner on a staff, the cloth unfurled by the wind, its field completely
blank — no emblem, no symbol, no text. In the lower third, three simplified human
silhouettes stand shoulder to shoulder beneath the banner. The banner and the figures
are dark silhouettes with thin warm amber rim light along their edges. Centered
composition. No coats of arms, no crests, no ornaments on the cloth. Dark cinematic
digital painting, muted palette of charcoal and slate with a single warm amber-gold
accent, soft directional light from the upper left, deep shadows, subtle haze and
fine film grain. --ar 2:1
```

## 4. Артефакт — `artifact.webp`

Что на картинке: один крупный гранёный кристалл парит над низкой круглой подставкой;
сверху на него падает узкий луч тёплого света, вокруг — редкие пылинки; фон пустой.
Читается как «редкая вещь / реликвия».

```
A single large faceted crystal, elongated and naturally cut, floating just above a
simple low round stand. A narrow beam of warm golden light falls on it from above and
the crystal glows softly from within; a few tiny dust particles drift around it. The
background is empty and dark. No carvings, no runes, no inscriptions, no ornate metal
parts, no hands. Dark cinematic digital painting, muted palette of charcoal and slate
with a single warm amber-gold accent, soft directional light from the upper left,
deep shadows, subtle haze and fine film grain, centered composition with generous
negative space. --ar 2:1
```

## 5. Событие — `event.webp`

Что на картинке: большие песочные часы на тёмной поверхности; верхняя колба почти
пуста, тонкая струйка песка падает в нижнюю. Читается как «прошлое время / событие
летописи».

```
A large old hourglass standing on a dark flat surface: the upper bulb is almost empty
and a thin stream of sand falls into the lower bulb, the last grains gathering at the
bottom. Warm golden side light catches the edges of the glass and the falling sand.
Plain dark background. No numbers, no markings, no text, no ornaments. Dark cinematic
digital painting, muted palette of charcoal and slate with a single warm amber-gold
accent, soft directional light from the upper left, deep shadows, subtle haze and
fine film grain, centered composition with generous negative space. --ar 2:1
```

---

## Проверка после генерации

1. Положить файлы в `public/images/entities/` под именами из таблицы.
2. Открыть любой мир → вкладка «Энциклопедия»: у записи без картинки должна быть
   картинка её типа; в списке — та же картинка в квадрате.
3. Открыть страницу такой записи: картинка типа стоит в шапке справа.
4. Открыть главную: в «Новых записях» картинка тоже по типу записи.
5. Временно убрать файл — вместо него должен показаться значок типа на тёмном
   фоне, а не старый пейзаж и не пустая рамка.
