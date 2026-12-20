# Модель данных

Так данные устроены сейчас, в браузере. Те же сущности станут таблицами на сервере —
схема БД в [backend-plan.md](backend-plan.md#5-схема-базы-данных).

Общие правила:

- Дата и время — местное время строкой ISO без часового пояса: `"2026-10-24T14:32"`
  (на сервере станет `timestamptz` + часовой пояс станции).
- Пользовательский текст — строка. У демо-данных он задан объектом `{ ru, uz, en }` только
  для наглядности; читается через `localText(v, lang)`.
- Текущий пользователь в демо всегда `ME = 1`; участники — числа (`[участник 2]`) или
  email приглашённых.

## Связи

```
Аккаунт ─┬─ Пространство (личное | организация) ── Участник (роль, статус)
         │        └── Проект ─┬─ Задача
         │                    ├─ Файл проекта
         │                    ├─ Запись ─┬─ Замер
         │                    │          ├─ Образец
         │                    │          └─ Фото
         │                    ├─ Слой карты (импорт, своя карта «проект»)
         │                    └─ docs → Документ библиотеки
         ├─ Своя карта «личная» (видна во всех проектах)
         └─ Свой документ библиотеки, предложение материала
Запись.docs → Документ библиотеки
```

## Пространство (workspace)

`lib/workspace-store.js`, демо — `workspaceSeed` в `lib/demo-data.js`.

| Поле | Тип | Описание |
|---|---|---|
| `id` | string | `"personal"`, `"org-demo"`, … |
| `kind` | `"personal" \| "org"` | |
| `name`, `region`, `description` | string | у личного пустые — подпись из словаря |
| `members[]` | `{ id, role, status }` | role: owner/admin/member/viewer; status: active/pending |

Состояние хранилища: `{ account: { name, email } | null, current, workspaces[], invitations[] }`.
Приглашение: `{ id, workspace: { id, name, region }, from, role, members, at }`.

## Проект

`lib/projects-store.js`, помощники `lib/projects.js`.

| Поле | Тип | Описание |
|---|---|---|
| `id` | string | демо `"a"…"f"`, новые `"p…"` |
| `workspace` | string | id пространства (нет поля → демо-организация) |
| `name`, `description` | string | у демо пусто → «Проект A» из словаря |
| `letter` | string | только у демо |
| `status` | active / upcoming / done / archived | |
| `priority` | critical / high / medium / low | |
| `category` | mapping / exploration / survey / monitoring / training | |
| `start`, `end` | `"YYYY-MM-DD"` | |
| `budget` | number \| null | в сумах |
| `crs` | wgs84 / utm41 / utm42 | система координат проекта (по центру района предлагается зона UTM) |
| `area` | Район работ \| null | контур участка, необязателен |
| `members[]` | `{ id, role: "lead" \| "member" }` | |
| `taskList[]` | Задача | |
| `tasks` | `{ done, total, overdue }` | счётчики, пересчитываются из taskList |
| `files[]` | Файл проекта | |
| `docs[]` | string | id документов библиотеки, прикреплённых к проекту целиком |
| `stations`, `measures` | number | сводка |
| `updated` | `{ value, unit }` | для «2 часа назад» |

**Район работ** (`lib/area.js`): `{ geometry, source: drawn|file|points|coords, fileName, km2, perimeterKm, center: { lat, lon } }`.
`geometry` — GeoJSON Polygon или MultiPolygon, всегда в WGS 84; площадь, периметр и центр
считаются при сохранении (`makeArea`). На бэкенде — `geometry(MultiPolygon, 4326)`.

**Задача**: `{ id, title, assignee, status: todo|doing|done, due, doneAt? }`.
**Файл проекта**: `{ id, name, kind: pdf|kml|csv|zip|image|xlsx|other, sizeKb, author, at }` —
в демо сохраняются только имя и размер.

## Запись

`lib/records-store.js`, помощники `lib/records.js`.

| Поле | Тип | Описание |
|---|---|---|
| `id` | string | `"GN-0143"`, следующий номер — `nextRecordId` |
| `date` | ISO | время наблюдения |
| `type` | outcrop / attitude / sample / well / route | |
| `project` | string | id проекта |
| `author` | id участника | |
| `coords` | `{ lat, lon, acc, alt } \| null` | WGS 84; черновик может быть без координат |
| `datum` | wgs84 / sk42 | |
| `trackKm` | number | только у маршрута: длина по треку или введённая вручную |
| `track` | `[[lat, lon]…] \| null` | только у маршрута: трек в WGS 84 (до 2000 вершин); `coords` маршрута — начало трека |
| `routeNo`, `endDate`, `crew`, `goal`, `weather` | string | только у маршрута: номер («М-7»), окончание (ISO), исполнители, цель, погода |
| `routeId` | string \| null | у точки маршрута: id записи маршрута (`lib/routes.js`) |
| `routePoint` | number \| null | у точки маршрута: номер точки (1 → «Т-1») |
| `interval` | string \| null | у точки маршрута: описание пути от предыдущей точки |
| `instrument`, `azRef`, `declination` | string / number | только у замера: прибор (compass / brunton / clar / phone), азимуты magnetic / true, склонение (° , восточное «+») |
| `wellNo`, `drillMethod`, `rig` | string | только у скважины: номер, способ (core / auger / percussion / rotary / rc), станок |
| `diameter`, `incl`, `wellAz` | number | только у скважины: диаметр, мм; угол наклона (90 — вертикальная); азимут наклона |
| `depthPlan`, `depth`, `waterFound`, `waterLevel` | number | только у скважины, м; `endDate` — окончание бурения |
| `intervals[]` | `{ id, from, to, rock, desc, recovery }` | только у скважины: разрез сверху вниз, м; выход керна, % |
| `layers` | number | только у скважины — число интервалов (у старых записей — введённое) |
| `place`, `rock` | string | место, порода |
| `details` | `{ color, grain, texture, minerals, weathering, alteration, fossils }` | |
| `measurements[]` | `{ id, el, az, dip, quality, note }` | el: S0, S1, S2, J1–J3, F, V, L; az — азимут падения |
| `samples[]` | `{ id, kind, analysis, note, method, status, weight, length, from, to, lab, result }` | id вида `S-0143-A`; method: grab / chip / channel / core / bulk; status: taken / sent / done; weight — кг, length — длина борозды, from/to — глубина в скважине, м |
| `photos[]` | `{ id, caption }` | сами фото пока не хранятся |
| `unit`, `contacts`, `summary` | string | |
| `docs[]` | string | id прикреплённых документов библиотеки |
| `draft`, `favorite`, `unsynced` | boolean | |
| `createdAt`, `updatedAt` | ISO | |

## Слой карты

`lib/map-layers-store.js`, демо — `demoMapLayers`.

| Поле | Тип | Описание |
|---|---|---|
| `id` | string | `"L…"` |
| `name` | string | |
| `format` | geojson / kml / gpx / csv / xyz | |
| `project` | string \| null | null у личной карты |
| `scope` | `"personal" \| "project"` | только у своих карт XYZ; нет поля = проектная |
| `author`, `createdAt` | | |
| `color`, `weight`, `opacity` (10–100), `visible`, `labelField` | | стиль |
| `data` | GeoJSON FeatureCollection | у векторных слоёв |
| `url` | string | у своей карты: `https://…/{z}/{x}/{y}.png` |

Выбранная подложка — `lib/basemap-store.js`: `scheme | satellite | topo | geology | xyz:<id>`.

## Документ библиотеки

Демо — `documents` в `lib/demo-data.js`, свои — `mine` в `lib/library-store.js`, общий каталог
в режиме сервера — `catalog` (таблица `library_catalog`).

| Поле | Тип | Описание |
|---|---|---|
| `id` | number \| string | демо — число, свои — `"u-…"`, каталог — `"c-…"`; сравнивать через `docKey()` |
| `section` | literature / papers / mine | |
| `title`, `authors`, `description` | string | на языке документа |
| `tags[]` | string | |
| `topic` | petrology / structural / geophysics / minerals / cartography / methods | |
| `format` | pdf / map / table | |
| `lang` | ru / uz / en | |
| `year`, `pages`, `sizeMb` | number | |
| `fileName`, `mime`, `author`, `createdAt` | | только у своих; содержимое — в IndexedDB по `id` |
| `fileId`, `url` | string | у каталога: файл на сервере и/или ссылка (`docFile()`, `docUrl()`) |

**Предложение материала**: `{ id: "s-…", title, authors, url, section, comment, createdAt,
status: "review" | "published" | "rejected", note, catalogId, fileId, fileName }` — поля после `status`
приходят с сервера.

## Хранение в браузере

| Ключ | Где | Содержимое |
|---|---|---|
| `gn-workspaces-v1` | localStorage | аккаунт, пространства, приглашения, текущее |
| `gn-projects-v2` | localStorage | все проекты (поверх демо) |
| `gn-records-v1` | localStorage | все записи (поверх демо) |
| `gn-map-layers-v1` | localStorage | слои карты и свои карты |
| `gn-basemap` | localStorage | выбранная подложка |
| `gn-library-v1` | localStorage | `{ saved[], offline[], mine[], suggestions[] }` |
| `gn-library-offline` | localStorage | режим сервера: `{ id документа: id файла }`, сами файлы — в `gn-files` |
| `gn-recent-searches` | localStorage | недавние запросы поиска |
| `gn-theme` | localStorage | system / light / dark |
| `NEXT_LOCALE` | cookie | язык |
| `gn-files` → `files` | IndexedDB | содержимое своих файлов библиотеки |

Сбросить демо: удалить эти ключи (DevTools → Application) и базу `gn-files`.
