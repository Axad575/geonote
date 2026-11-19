# План внедрения серверов

Черновик плана, 2026-11-14. Цель — перенести данные из браузера на собственные сервера,
дать общий доступ команде и подготовить почву для мобильного приложения и
приложения для Windows с работой офлайн.

## 1. Исходное положение

- Фронтенд готов: все страницы работают на демо-данных.
- Данные живут в браузере (localStorage + IndexedDB) — см. [data-model.md](data-model.md).
- Весь доступ к данным идёт через хуки хранилищ (`useRecords`, `useProjects`,
  `useWorkspace`, `useMapLayers`, `useBasemap`, `useLibrary`). **Это главная точка
  подключения**: меняется реализация хуков, а не страницы.
- Чего нет: учётных записей и паролей, общего доступа, хранения файлов и фото,
  обработки Shapefile/GeoTIFF/MBTiles, синхронизации офлайн, уведомлений, тикетов
  на сервере.

## 2. Требования

| Требование | Что из этого следует |
|---|---|
| Свои сервера | всё ПО — открытое, разворачивается у себя (Docker), без облачных сервисов-обязательств |
| Персональные данные граждан Узбекистана | по закону «О персональных данных» хранить на серверах в Узбекистане — **уточнить у юриста**, разместить основной сервер в местном дата-центре |
| Несколько клиентов (веб, телефон, Windows) | отдельный API с документацией (OpenAPI), а не только серверные функции Next.js |
| Работа в поле без сети | синхронизация с id, созданными на клиенте, версиями и журналом изменений |
| Геоданные | PostGIS, обработка GDAL, раздача тайлов |
| Файлы, фото, тайлы большого объёма | объектное хранилище (S3-совместимое) |

## 3. Целевая архитектура

```
                 ┌──────────────── клиенты ────────────────┐
                 │  Веб (Next.js)   Телефон   Windows      │
                 └──────────┬──────────────────────────────┘
                            │ HTTPS
                    ┌───────▼────────┐
                    │ Nginx / Caddy  │  TLS, сжатие, лимиты, кэш тайлов
                    └───┬───────┬────┘
            ┌───────────┘       └──────────────┐
   ┌────────▼────────┐                ┌────────▼────────┐
   │ geonote-web     │  SSR, страницы │ geonote-api     │  REST + OpenAPI,
   │ (Next.js)       ├───────────────►│ (Node.js, TS)   │  авторизация, синхронизация
   └─────────────────┘                └──┬────┬────┬────┘
                                         │    │    │
                    ┌────────────────────┘    │    └──────────────┐
           ┌────────▼────────┐      ┌─────────▼───────┐   ┌───────▼────────┐
           │ PostgreSQL 16   │      │ Redis           │   │ MinIO (S3)     │
           │ + PostGIS       │      │ очередь, кэш,   │   │ файлы, фото,   │
           │ + pg_trgm       │      │ сессии          │   │ тайлы, экспорты│
           └─────────────────┘      └────────┬────────┘   └───────▲────────┘
                                    ┌────────▼────────┐           │
                                    │ geonote-worker  │───────────┘
                                    │ GDAL/ogr2ogr,   │  импорт слоёв, COG, превью,
                                    │ превью PDF/фото │  ClamAV, письма
                                    └─────────────────┘
                     Тайлы: Martin (векторные/MBTiles) и TiTiler (GeoTIFF/COG)
```

### Выбор технологий (рекомендация)

| Компонент | Выбор | Почему | Альтернатива |
|---|---|---|---|
| API | Node.js 22 + TypeScript, **Fastify** (или NestJS) | тот же язык, что фронтенд; быстрый; OpenAPI из схем | Go, Python/FastAPI |
| ORM / миграции | Drizzle ORM + drizzle-kit (или Prisma) | SQL-близкий, поддерживает PostGIS через raw SQL | Kysely, Prisma |
| БД | **PostgreSQL 16 + PostGIS 3.4** | геометрия, индексы GiST, полнотекстовый поиск | — |
| Очередь | **Redis 7 + BullMQ** | импорт файлов, превью, письма | RabbitMQ |
| Файлы | **MinIO** (S3 API) | свой сервер, presigned-ссылки, версии | Ceph RGW, SeaweedFS |
| Геообработка | **GDAL 3.9** в воркере | Shapefile, KMZ, DXF, GeoTIFF → COG, перепроецирование | — |
| Тайлы | **Martin** (MBTiles, PostGIS → MVT), **TiTiler** (COG) | открытые, быстрые | tileserver-gl, GeoServer |
| Авторизация | свои сессии: access JWT (15 мин) + refresh (30 дней, ротация), пароли Argon2id | работает и в мобильном офлайн-клиенте | Keycloak (если нужен SSO организаций) |
| Поиск | Postgres FTS (`russian`, `english`, `simple` для узбекского) + `pg_trgm` | без отдельного сервиса | Meilisearch позже |
| Почта | SMTP своего домена (Postfix) или местный провайдер | приглашения, сброс пароля | — |
| Мониторинг | Prometheus + Grafana, Loki, GlitchTip (ошибки, совместим с Sentry SDK) | всё своё | — |
| Резервные копии | pgBackRest (полные + WAL), репликация MinIO на второй сервер | восстановление на момент времени | — |
| Развёртывание | Docker Compose → при росте k3s | просто на старте | Kubernetes |
| CI/CD | Gitea/GitLab CE + Runner (свои) или GitHub Actions | сборка образов, миграции, деплой | — |

## 4. Серверы

Стартовая конфигурация на ~50–200 активных пользователей; растёт горизонтально.

| Сервер | Роль | Минимум | Окружения |
|---|---|---|---|
| app-1 | Nginx, geonote-web, geonote-api, Martin, TiTiler | 4 vCPU, 8 ГБ, 80 ГБ SSD | prod |
| db-1 | PostgreSQL + PostGIS (основной), Redis | 4 vCPU, 16 ГБ, 200 ГБ NVMe | prod |
| db-2 | реплика PostgreSQL (горячая), pgBackRest-репозиторий | 2 vCPU, 8 ГБ, 400 ГБ | prod |
| storage-1 | MinIO | 2 vCPU, 4 ГБ, 2–4 ТБ HDD/SSD (RAID) | prod |
| worker-1 | geonote-worker, GDAL, ClamAV | 4 vCPU, 8 ГБ, 100 ГБ | prod |
| stage-1 | всё в одном Compose | 4 vCPU, 8 ГБ, 200 ГБ | staging |
| ops-1 | Grafana, Prometheus, Loki, GlitchTip, CI runner | 2 vCPU, 8 ГБ, 200 ГБ | общий |

- Сеть: публичный только Nginx (443); БД, Redis, MinIO — во внутренней сети / VPN.
- Домены: `app.<домен>` (веб), `api.<домен>`, `tiles.<домен>`, `files.<домен>` (MinIO через Nginx).
- TLS: Let's Encrypt (certbot / Caddy) или сертификат своего удостоверяющего центра.
- Резервные копии вне основной площадки (вторая площадка или зашифрованная копия).

## 5. Схема базы данных

Все id — UUID v7 (можно создавать на клиенте офлайн). Каждая таблица с данными
пространства содержит `workspace_id`; доступ дополнительно защищён Row Level Security.
Общие поля: `created_at`, `updated_at timestamptz`, `created_by`, `version int`
(для синхронизации), `deleted_at` (мягкое удаление — нужно для синхронизации удалений).

| Таблица | Главные поля | Из фронтенда |
|---|---|---|
| `users` | email (уникальный), name, password_hash, locale, theme, is_developer | аккаунт |
| `sessions` | user_id, refresh_hash, device, expires_at | — |
| `workspaces` | kind (personal/org), name, region, description, plan | пространство |
| `workspace_members` | workspace_id, user_id, role, status | members[] |
| `invitations` | workspace_id, email, role, token_hash, invited_by, expires_at, accepted_at | invitations |
| `projects` | workspace_id, name, description, status, priority, category, start, end, budget, area `geometry(Polygon,4326)` | проект |
| `project_members` | project_id, user_id, role (lead/member) | members[] |
| `tasks` | project_id, title, assignee_id, status, due, done_at | taskList |
| `records` | workspace_id, project_id, number (GN-0001, по пространству), type, observed_at, tz, author_id, geom `geometry(PointZ,4326)`, accuracy_m, datum, track `geometry(LineString)`, place, rock, details jsonb, unit, contacts, summary, draft, favorite | запись |
| `measurements` | record_id, element, azimuth, dip, quality, note | measurements[] |
| `samples` | record_id, code (S-0143-A), kind, analysis, note | samples[] |
| `files` | workspace_id, storage_key, name, mime, size, sha256, uploaded_by, scan_status | файлы, фото, документы |
| `record_photos` | record_id, file_id, caption, taken_at, geom | photos[] |
| `project_files` | project_id, file_id | files[] |
| `map_layers` | workspace_id, project_id NULL, owner_id, scope (personal/project), kind (vector/xyz/raster/mbtiles), name, style jsonb, label_field, url, file_id, status (processing/ready/failed), bbox | слой / своя карта |
| `map_features` | layer_id, geom `geometry(Geometry,4326)`, props jsonb | data.features |
| `library_documents` | workspace_id NULL (общая библиотека = NULL), section, title, authors, description, tags text[], topic, format, lang, year, pages, file_id, cover_file_id, status (published/review/rejected), owner_id | документ, предложение |
| `library_user_state` | user_id, document_id, saved, offline | saved/offline |
| `attachments` | document_id, project_id NULL, record_id NULL (ровно одно из двух) | docs[] |
| `tickets`, `ticket_messages` | workspace_id, author_id, category, priority, status, record_id / text, from_support | тикеты |
| `audit_log` | actor_id, workspace_id, action, entity, entity_id, data jsonb, reason, at | панель разработчика |
| `sync_changes` | workspace_id, entity, entity_id, version, op, at | журнал для синхронизации |

Индексы: GiST на всех `geom`, `(workspace_id, updated_at)` для синхронизации,
FTS-индексы (`tsvector`) на записях и библиотеке, `pg_trgm` на названиях.

## 6. API

REST, JSON, версия в пути `/v1`. Описание — OpenAPI 3.1, из него генерируется клиент
для фронтенда и мобильного приложения. Ошибки — RFC 9457 (`application/problem+json`).

| Область | Эндпоинты |
|---|---|
| Авторизация | `POST /auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout`, `/auth/password/forgot`, `/auth/password/reset`, `GET /me`, `PATCH /me` |
| Пространства | `GET/POST /workspaces`, `GET/PATCH /workspaces/:id`, `GET/PATCH/DELETE /workspaces/:id/members/:userId`, `POST /workspaces/:id/invitations`, `POST /invitations/:token/accept`, `/decline`, `GET /me/invitations` |
| Проекты | `GET/POST /workspaces/:id/projects`, `GET/PATCH/DELETE /projects/:id`, `GET/POST /projects/:id/tasks`, `PATCH/DELETE /tasks/:id`, `GET /projects/:id/activity` |
| Записи | `GET/POST /projects/:id/records` (фильтры, bbox, курсор), `GET/PATCH/DELETE /records/:id`, вложенные `measurements`, `samples`, `photos` |
| Файлы | `POST /files/uploads` → presigned PUT в MinIO, `POST /files/:id/complete`, `GET /files/:id/url` (presigned GET, 5 мин) |
| Карта | `GET/POST /workspaces/:id/layers`, `PATCH/DELETE /layers/:id`, `POST /layers/import` (файл → задача в очереди), `GET /layers/:id/features?bbox=`, `GET /layers/:id/export?format=geojson|kml|gpx|csv` |
| Библиотека | `GET /library` (фильтры, поиск), `GET/POST/PATCH/DELETE /library/:id`, `POST /library/suggestions`, `PUT /library/:id/state` (saved/offline), `POST/DELETE /attachments` |
| Поиск | `GET /search?q=&in=&near=lat,lon` |
| Тикеты | `GET/POST /tickets`, `GET /tickets/:id`, `POST /tickets/:id/messages` |
| Синхронизация | `GET /sync/changes?since=<курсор>`, `POST /sync/push` (пакет изменений с версиями) |
| Разработчик | `/admin/*` — организации, пользователи, система, журнал аудита, «войти как владелец» с причиной |

Права: проверка роли на каждом запросе (owner/admin — управление, member — правка своих
и проектных данных, viewer — только чтение); личные карты и документы — только владелец.

## 7. Подключение фронтенда

Принцип — **страницы не трогаем, меняем хуки**.

1. `lib/api/client.js` — fetch-клиент: базовый адрес `NEXT_PUBLIC_API_URL`, токен,
   обновление по refresh, разбор ошибок; типы и функции генерируются из OpenAPI.
2. Кэш и запросы: **TanStack Query** (или SWR) — загрузка, кэш, повторы, оптимистичные
   изменения. Хуки сохраняют форму ответа:

   ```js
   // было: lib/records-store.js (localStorage)
   // стало:
   export function useRecords() {
     const ws = useWorkspace().current;
     const q = useQuery({ queryKey: ["records", ws.id], queryFn: () => api.records.list(ws.id) });
     const create = useMutation({ mutationFn: api.records.create, onSuccess: invalidate });
     return { records: q.data ?? [], ready: !q.isLoading, create: create.mutateAsync, update, remove };
   }
   ```

3. **Режим демо остаётся**: при пустом `NEXT_PUBLIC_API_URL` хуки работают как сейчас
   (localStorage) — удобно для презентаций и разработки без сервера.
4. Авторизация: формы входа/регистрации зовут `/auth/*`; refresh-токен — в httpOnly
   cookie (`SameSite=Lax`, домен приложения); `proxy.js` перенаправляет на `/login`
   без сессии.
5. Файлы: загрузка напрямую в MinIO по presigned-ссылке с прогрессом; `lib/file-store.js`
   остаётся как офлайн-кэш (IndexedDB) для «Для офлайна».
6. Карта: свои карты XYZ хранятся на сервере; загруженные тайлы и MBTiles раздаёт Martin
   (`tiles.<домен>/…/{z}/{x}/{y}`), GeoTIFF — TiTiler. Импорт Shapefile/GeoTIFF/KMZ/DXF —
   через очередь: слой в статусе «обрабатывается», уведомление по готовности.
7. **Перенос данных из браузера**: при первом входе с непустым localStorage предложить
   «Перенести мои данные на сервер» → `POST /sync/push` пакетом (проекты, записи,
   слои, свои документы с файлами из IndexedDB) → очистить локальные ключи.
8. Серверный рендеринг: страницы-оболочки остаются статическими; данные пользователя
   грузятся на клиенте (как сейчас) — так проще с авторизацией и офлайном. Публичные
   страницы (общая библиотека) позже можно рендерить на сервере.

## 8. Синхронизация и офлайн

- Клиент создаёт id сам (UUID v7) — запись в поле не ждёт сервера.
- Каждое изменение — в очередь «outbox» на устройстве; при появлении сети —
  `POST /sync/push` с `version` объекта.
- Конфликт (на сервере версия новее): поля без пересечений сливаются, при пересечении
  побеждает более позднее изменение, старое значение пишется в историю записи;
  пользователь видит отметку «изменено на другом устройстве». Статус «Не синхронизировано»
  уже есть в интерфейсе.
- `GET /sync/changes?since=` отдаёт изменения пространства, включая удаления.
- Номера записей (GN-0144) выдаёт сервер при синхронизации; офлайн запись получает
  временный номер «GN-…*».

## 9. Безопасность

- HTTPS везде, HSTS; CORS — только свои домены.
- Пароли Argon2id, ограничение попыток входа, сброс пароля по одноразовой ссылке.
- Права на сервере для каждого запроса + Row Level Security в PostgreSQL.
- Файлы: проверка типа и размера, ClamAV, раздача только по presigned-ссылкам;
  квоты пространства (тариф уже показывается в настройках).
- Внешние ссылки на подложки XYZ: только `https`, запросы тайлов идут из браузера
  пользователя (сервер их не проксирует — нет SSRF).
- Журнал аудита для действий администраторов и разработчиков.
- Резервные копии: ежедневная полная + непрерывный WAL, хранение 30 дней; ежемесячная
  проверка восстановления.

## 10. Этапы

| # | Этап | Срок | Результат (критерий готовности) |
|---|---|---|---|
| 0 | Подготовка | 1–2 нед. | серверы, сеть, домены, TLS, Docker Compose, CI/CD, staging; пустой API с `/health` и OpenAPI |
| 1 | Аккаунты и пространства | 3 нед. | регистрация, вход, сессии, пространства, участники, роли, приглашения по email; фронтенд на API для этих разделов |
| 2 | Проекты и записи | 4 нед. | проекты, задачи, записи, замеры, образцы, фото в MinIO; перенос данных из браузера; права по ролям |
| 3 | Файлы и библиотека | 3 нед. | файлы проекта, общая библиотека, свои документы, предложения с модерацией, прикрепления |
| 4 | Карта | 4 нед. | слои в PostGIS, импорт через GDAL (Shapefile, KMZ, DXF, GeoTIFF→COG), свои карты, Martin/TiTiler, экспорт |
| 5 | Поиск, тикеты, уведомления, панель разработчика | 3 нед. | FTS и поиск «рядом», тикеты с перепиской, письма, журнал аудита |
| 6 | Синхронизация для мобильного | 3 нед. | `/sync/*`, конфликты, временные номера; проверено с прототипом клиента |
| 7 | Запуск | 2 нед. | нагрузочный тест, проверка безопасности, резервное восстановление, мониторинг и оповещения, инструкция администратора |

Итого ~5–6 месяцев для одного-двух разработчиков бэкенда; этапы 3–5 можно вести
параллельно при двух разработчиках.

## 11. Риски

| Риск | Что делать |
|---|---|
| Требования к хранению персональных данных | подтвердить у юриста до выбора площадки; основной сервер в Узбекистане |
| Большие растры и тайлы | лимиты размера, обработка в воркере, хранилище с запасом, COG вместо «сырого» GeoTIFF |
| Конфликты при офлайн-работе | версии, слияние по полям, история изменений, понятная отметка в интерфейсе |
| Разные проекции файлов (СК-42, UTM) | перепроецирование GDAL при импорте, проверка `.prj`, выбор СК в мастере импорта |
| Один сервер БД | реплика, pgBackRest, регулярная проверка восстановления |
| Рост нагрузки | API без состояния — масштабируется вширь; кэш тайлов в Nginx |

## 12. Чек-лист запуска

- [ ] Площадка и юридические требования подтверждены
- [ ] Prod и staging развёрнуты из CI, секреты вне репозитория
- [ ] Миграции БД применяются автоматически, откат проверен
- [ ] Резервная копия восстановлена на чистый сервер
- [ ] Мониторинг, логи, оповещения (диск, ошибки 5xx, задержки, очередь)
- [ ] Нагрузочный тест: 200 одновременных пользователей, импорт 200 МБ слоя
- [ ] Проверка безопасности: права ролей, загрузка файлов, токены, CORS
- [ ] Перенос данных из браузера проверен на реальных данных
- [ ] Инструкция администратора и пользователя
- [ ] Демо-режим без сервера по-прежнему работает
