# Архитектура

## Стек

| Что | Версия | Зачем |
|---|---|---|
| Next.js (App Router) | 16.4.6 | маршруты, серверный рендеринг, `cacheComponents` |
| React | 19.3.0 | интерфейс |
| Tailwind CSS | 4.3.3 | стили через токены темы (`app/globals.css`) |
| Leaflet | 1.9.4 | карты (большая карта и мини-карты) |
| JavaScript (без TypeScript) | — | весь код |

Других зависимостей нет. В этой версии Next.js многое отличается от прежних — перед
изменениями читайте `node_modules/next/dist/docs/` (см. `AGENTS.md`).

## Структура папок

```
app/
  globals.css                 токены темы (светлая/тёмная) и базовые классы gn-*
  [lang]/
    layout.js                 <html lang>, тема до гидратации, шрифты
    dictionaries.js           getLocale(), getDictionary() — серверные
    dictionaries/{ru,uz,en}.json   все строки интерфейса
    (app)/                    страницы с сайдбаром и провайдерами данных
      layout.js               WorkspaceProvider → ProjectsProvider → RecordsProvider
      page.js                 главная
      records/ projects/ map/ library/ search/ tickets/ settings/ organizations/new/
    (auth)/login, register    вход и регистрация
    (blocked)/mobile          заглушка для телефонов
components/
  app/        Sidebar, Topbar, ProfileMenu, WorkspaceSwitcher, Greeting
  ui/         Panel, Tag, PageHeader, Tabs, Segmented, FilterSelect, usePopover
  home/ records/ projects/ map/ library/ search/ settings/ tickets/ workspaces/ auth/
lib/
  demo-data.js        демо-данные (вместо API)
  *-store.js          клиентские хранилища (localStorage / IndexedDB)
  records.js projects.js workspaces.js geo.js search.js   чистые помощники
  i18n/               config (языки), fill (подстановка {x})
proxy.js              выбор языка и заглушка для мобильных (бывший middleware)
docs/                 эта документация
```

## Маршруты и языки

- Каждая страница живёт под `app/[lang]/…`. `proxy.js` перенаправляет адрес без языка на
  `/{язык}/…`: cookie `NEXT_LOCALE` → `Accept-Language` → `ru`.
- Телефоны и планшеты (по User-Agent) получают `/{язык}/mobile` без смены адреса.
- Строки интерфейса — в `app/[lang]/dictionaries/*.json`. Серверные страницы получают
  словарь через `getDictionary()` и передают нужные разделы в клиентские компоненты
  пропсами (`t`, `tp`, `tm`, `tmap`, `tlib` …). Подстановка — `fill("… {n} …", { n })`.
- Группы маршрутов: `(app)` — с сайдбаром и данными, `(auth)` — формы входа,
  `(blocked)` — заглушка.

## Рендеринг

- `cacheComponents: true`: оболочка страницы статическая, всё, что читает адрес
  (`params`, `useSearchParams`), обёрнуто в `<Suspense>`. На страницах по `[id]`
  `params` читаются внутри `Suspense` (`params.then(…)`), иначе в dev-режиме ошибка.
- Демо-страницы по id собираются заранее (`generateStaticParams`), созданные
  пользователем рендерятся по запросу и находят данные в браузерном хранилище.
- Next держит состояние страниц между переходами (Activity) — формы «новый» пересоздаются
  через `key`.

## Хранилища данных (пока без сервера)

Шаблон один для всех: модульный кэш + `useSyncExternalStore`:

```js
const stored = useSyncExternalStore(subscribe, readSaved, () => null); // сервер: null
const all = stored ?? demoData;                                        // демо по умолчанию
```

- Изменения пишутся в localStorage, слушатели оповещаются, событие `storage`
  синхронизирует вкладки.
- **Гидратация.** Компоненты внутри `Suspense` гидратируются позже провайдеров, когда те уже
  прочитали localStorage, — HTML сервера и первый рендер в браузере расходятся. Поэтому
  в таких местах значения гейтятся флагом `hydrated`
  (`useSyncExternalStore(noop, () => true, () => false)`): до гидратации — то же, что на
  сервере. Так сделано в `MapView`, `useBasemap`, `useLibrary`.

| Хранилище | Файл | Что |
|---|---|---|
| Пространства | `lib/workspace-store.js` | аккаунт, пространства, участники, приглашения, текущее |
| Проекты | `lib/projects-store.js` | проекты текущего пространства, задачи, файлы, `docs` |
| Записи | `lib/records-store.js` | записи проектов текущего пространства, `docs` |
| Слои карты | `lib/map-layers-store.js` | импортированные слои и свои карты XYZ |
| Подложка | `lib/basemap-store.js` | выбранная подложка (общая для всех карт) |
| Библиотека | `lib/library-store.js` | сохранённые, офлайн, свои документы, предложения |
| Файлы | `lib/file-store.js` | содержимое своих файлов (IndexedDB «gn-files») |

Вся замена на сервер описана в [backend-plan.md](backend-plan.md#7-подключение-фронтенда):
хуки (`useRecords`, `useProjects` …) сохраняют интерфейс, меняется только реализация.

## Темы

`app/globals.css`: переменные `--gn-*` для светлой темы, переопределение для тёмной
(`prefers-color-scheme` и `data-theme`). Через `@theme inline` они становятся утилитами
Tailwind (`bg-surface`, `text-muted`, `border-border`, `bg-accent` …). Базовые классы:
`gn-panel`, `gn-btn`, `gn-btn-primary`, `gn-input`, `gn-tabs/gn-tab`, `gn-seg`, `gn-select`,
`gn-tag`, `gn-table`, `gn-placeholder`, `gn-popover`, `gn-switch`, `gn-chip`.
Тема ставится скриптом до гидратации (`components/InlineScript.js`), ключ `gn-theme`.

## Карты

- `components/map/LeafletMap.js` — обёртка над Leaflet: подложки (`BASEMAPS` и свои XYZ),
  точки записей (`divIcon` со знаком залегания), импортированные слои (`L.geoJSON`),
  инструменты, охват, `apiRef` для кнопок (zoomIn/Out, fit, flyTo, fitLayer, locate).
  Leaflet загружается динамически в `useEffect` (он трогает `window` при импорте).
  `ResizeObserver` пересчитывает размер, сохраняя центр.
- `MapView` — большая карта: состояние, панели, импорт. `MiniMap` — встраиваемая карта
  (колесо мыши масштабирует только после щелчка, выбор подложки, режим выбора точки).
- `lib/geo.js` — разбор GeoJSON/KML/GPX/CSV, статистика объектов, DMS/UTM, масштаб,
  цвета типов записей, экспорт GeoJSON.

## Поиск

`lib/search.js` — чистая функция по всем данным (токены, оценка, группы); `useSearch`
собирает данные из хранилищ; `GlobalSearch` (шапка) и `SearchView` (`/search`) — интерфейс.
