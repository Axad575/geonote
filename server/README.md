# geonote-api — тестовый сервер Geo-Note

API на Node.js (Fastify) + PostgreSQL. Хранит аккаунты, пространства и участников,
приглашения, проекты (с задачами и файлами), записи, слои карты и свои подложки,
библиотеку (общий каталог, свои документы, предложения), тикеты поддержки, избранное, файлы (фото, зарисовки, документы).

Это первый, тестовый этап из [docs/backend-plan.md](../docs/backend-plan.md). Пока не
сделано: PostGIS (геометрия лежит в jsonb), MinIO (файлы на диске), очередь и GDAL,
почта, ограничение попыток входа.

## Как устроено

```
браузер ── /api/v1/… ──► Next.js (app/api/v1/[...path]) ──► geonote-api :4000 ──► PostgreSQL
            cookie gn-session                Authorization: Bearer <токен>
```

- Пароль проверяет API (scrypt), выдаёт токен сессии. Next кладёт токен в подписанную
  httpOnly-cookie `gn-session` и подставляет его в запросы, поэтому JavaScript страницы
  токена не видит.
- Фронтенд работает в режиме сервера, если задан `GN_API_URL`, а без него остаётся в
  демо-режиме на localStorage. Страницы не менялись: хранилища (`lib/*-store.js`) читают общий
  кэш `lib/api/client.js` (один запрос `/v1/bootstrap`) и отправляют изменения на сервер.
- Ссылки на людей в данных (author, assignee, members) на сервере хранятся по email, а на
  клиенте «я» — это `ME`.

## Запуск на этом компьютере (Windows, без Docker)

```powershell
cd server
npm install
npm run db:local      # PostgreSQL из npm-пакета, данные в %LOCALAPPDATA%\geonote; не закрывать
```

Во втором терминале:

```powershell
cd server
npm run dev           # API на http://localhost:4000, миграции применяются сами
npm run smoke         # сквозная проверка API
```

Консоль разработчика проверяется, только если заданы `SMOKE_DEV_EMAIL` (адрес из
`GN_DEVELOPER_EMAILS`) и `SMOKE_DEV_PASSWORD`. Если такого аккаунта нет, проверка его
создаст, поэтому запускайте её на локальной базе, а не на рабочем сервере.

В корне проекта создайте `.env.local` со строкой `GN_API_URL=http://localhost:4000`
и перезапустите `npm run dev`. Чтобы вернуться в демо-режим, уберите эту строку.

Тестовые аккаунты регистрируются на странице `/ru/register`. Пароль: от 8 символов,
с буквами и цифрами. Чтобы получить роль разработчика, зарегистрируйтесь с адресом из
`GN_DEVELOPER_EMAILS` (по умолчанию `dev@geonote.uz`).

## Запуск на старом ноутбуке (Linux + Docker)

Ubuntu Server или Debian (64-бит), 2 ГБ памяти хватает для API и базы.

```bash
sudo apt install -y docker.io docker-compose-v2 git
sudo usermod -aG docker $USER      # перелогиниться
git clone https://github.com/Axad575/geonote.git && cd geonote/server
cp .env.example .env && nano .env  # поменять пароли
docker compose up -d --build       # база + API
curl http://localhost:4000/health
```

Потом на основном компьютере укажите в `.env.local` адрес ноутбука, например
`GN_API_URL=http://192.168.1.50:4000`, и запустите сайт как обычно (`npm run dev`).

Веб-интерфейс можно запустить и на самом ноутбуке:
`docker compose --profile web up -d --build`, сайт откроется на порту 3000.
Сборка Next.js требует больше 2 ГБ памяти, поэтому на слабом ноутбуке лучше
запускать сайт на основном компьютере.

Обновление: `git pull && docker compose up -d --build`.
Резервная копия базы: `docker compose exec db pg_dump -U geonote geonote > backup.sql`.

> Порт 4000 открыт только в домашней сети. Для доступа извне — Tailscale или Cloudflare
> Tunnel; пробрасывать порт на роутере без HTTPS не нужно.

## Настройки (переменные окружения)

| Переменная | По умолчанию | Что это |
|---|---|---|
| `DATABASE_URL` | `postgres://geonote:geonote@localhost:5433/geonote` | база |
| `PORT` | `4000` | порт API |
| `GN_DATA_DIR` | `%LOCALAPPDATA%\geonote` или `~/.geonote` | данные локальной базы и файлов |
| `GN_FILES_DIR` | `<GN_DATA_DIR>/files` | где лежат загруженные файлы |
| `GN_DEVELOPER_EMAILS` | `dev@geonote.uz` | почта с ролью developer, через запятую; эту роль нельзя снять из консоли |
| `GN_SESSION_DAYS` | `30` | срок сессии |
| `GN_MAX_FILE_MB` | `50` | максимальный размер файла |

## API (`/v1`)

| Область | Маршруты |
|---|---|
| Вход | `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET /me`, `PATCH /me` (name, position, phone, bio; не переданные поля не меняются, email не меняется) |
| Всё сразу | `GET /bootstrap`: пользователь, пространства, приглашения, проекты, записи, слои, библиотека |
| Пространства | `POST /workspaces`, `PATCH/DELETE /workspaces/:id`, `POST /workspaces/:id/members`, `PATCH/DELETE /workspaces/:id/members/:email`, `POST /invitations/:id/accept`, `/decline` |
| Данные | `PUT/DELETE /projects/:id`, `PUT /records/:id[?create=1]`, `DELETE /records/:id?project=`, `PUT/DELETE /layers/:id`, `PATCH /me/state` |
| Библиотека | `GET /library` (каталог, свои документы, предложения), `PUT/DELETE /library/:id` — свой документ, `PUT/DELETE /library/suggestions/:id` (`fileId` — приложенный файл) |
| Тикеты | `GET/POST /tickets`, `POST /tickets/:id/messages`, `/status` (open или closed), `/read` |
| Файлы | `PUT /files/:id[?workspace=]` (тело — байты), `GET /files/:id`, `DELETE /files/:id` |
| Фото профиля | `PUT /me/avatar` (тело — JPEG/PNG/WebP до 2 МБ, обычно уже обрезанный браузером квадрат 512 px; тип проверяется по первым байтам), `DELETE /me/avatar`, `GET /avatars/:id` (видят сам пользователь и участники общих пространств; id новый при каждой замене, кэш на год) |
| Синхронизация | `GET /sync/changes?since=&limit=&workspace=`, `POST /sync/push` — для офлайн-клиентов, см. ниже |
| Разработчик, просмотр | `GET /admin/overview`, `/admin/users`, `/admin/organizations`, `/admin/projects[/:id]`, `/admin/system`, `/admin/audit`, `/admin/tickets`, `/admin/library` |
| Разработчик, действия | `POST /admin/users/:id/block`, `/unblock`, `/role`, `/end-sessions`, `/impersonate`; `POST /admin/organizations/:id/suspend`, `/resume`; `POST /admin/tickets/:id/messages`, `PATCH /admin/tickets/:id` (status, priority); `POST /admin/library/docs`, `PUT/DELETE /admin/library/docs/:id`, `POST /admin/library/docs/:id/visibility`, `POST /admin/library/suggestions/:id/approve`, `/reject` |

Права: читать могут участники пространства. Писать могут роли owner, admin и member,
viewer — только читает. Участниками управляют owner и admin. Личные подложки и свои
документы видит только владелец.

### Консоль разработчика

Маршруты `/admin/*` открыты только роли developer. Каждое действие пишется в `audit_log`
(миграция 005) в той же транзакции; для блокировки, приостановки, смены роли и «войти как»
обязательна причина (`reason`).

- **Блокировка** завершает все сеансы, вход отвечает `403 blocked`. Неотправленные записи
  остаются на телефоне и уйдут после разблокировки и входа.
- **Приостановка организации**: участники читают данные, а запись отвечает
  `403 workspace_suspended` (в `/sync/push` — `error`).
- **Роль developer**: адреса из `GN_DEVELOPER_EMAILS` получают её всегда, остальным её выдаёт
  и снимает другой разработчик. Если убрать адрес из списка, роль не снимется сама — снимите
  её в консоли.
- **«Войти как»** открывает сеанс пользователя на час и только для чтения: любое изменение
  отвечает `403 impersonation_read_only`. К разработчикам и заблокированным войти нельзя.

### Тикеты и библиотека

Миграция 006. Тикет видят его автор и разработчики; кто именно ответил, автору не показываем.

- **Статусы**: ответ поддержки ставит `waiting`, ответ пользователя возвращает в `in_progress`.
  В закрытый тикет написать нельзя, но автор может открыть его снова. Не больше 20 новых
  тикетов в сутки на пользователя.
- **Непрочитанные ответы**: число приходит в `unreadTickets` (`/bootstrap`, `/sync/changes`).
- **Файлы** (до 5 на сообщение) сначала загружают через `PUT /files/:id`, потом передают их id.
  Прикреплённый файл нельзя заменить или удалить (`409 file_in_use`).
- **Каталог** видят все пользователи. У документа есть файл или ссылка, иначе `400 source_required`.
  Файл скрытого документа пользователям недоступен.
- **Предложение**: при публикации файл переходит каталогу, автор его больше не меняет; при отказе
  нужна причина (её видит автор), файл удаляется.
- HTML, SVG и другие типы, которые браузер мог бы выполнить, `GET /files/:id` отдаёт только как
  скачивание.

### Синхронизация (мобильное приложение)

Каждое изменение проекта, записи или слоя карты попадает в журнал `sync_changes`
триггером базы (миграция 004). Поэтому правки через сайт (`PUT /records/...`) и через
`/sync/push` видны клиентам одинаково. У каждого объекта есть `version`: её поднимает
база при любом изменении.

- **Получить изменения:** `GET /sync/changes?since=<cursor>` возвращает
  `{ cursor, more, workspaces, changes }`. По каждому объекту приходит только последнее
  состояние: `{ seq, entity, op: "upsert"|"delete", id, workspace, version, data }`.
  Клиент запоминает `cursor`; пока `more`, запрашивает снова. Первая синхронизация — `since=0`.
  `workspaces` — текущие пространства пользователя: данные остальных клиент удаляет у себя,
  для нового пространства запрашивает `since=0&workspace=<id>`.
  Запись определяется парой (workspace, id): номер GN-0001 уникален только внутри пространства.
- **Отправить изменения:** `POST /sync/push` с телом
  `{ clientId, ops: [{ opId, entity, op, id, data, baseVersion?, create? }] }`, не больше
  100 операций. Каждая операция выполняется отдельно, ответ — `results` в том же порядке:
  `ok` (`id`, `version`; у новой записи `id` может смениться, если номер заняли),
  `conflict` (`current` — копия сервера, если `baseVersion` устарела) или `error` (`error` — код).
  Повтор того же `opId` возвращает прежний ответ и ничего не меняет, так что после обрыва
  связи пакет можно смело отправить ещё раз.
- Писатели журнала встают в очередь (advisory lock) до коммита, поэтому порядок `seq`
  совпадает с порядком коммитов и курсор ничего не пропускает.
