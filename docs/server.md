# Сервер Geo-Note в Oracle Cloud

Рабочий сервер API с 2026-12-13. Здесь — как он устроен и какими командами узнать его
состояние. Код API описан в [../server/README.md](../server/README.md), общий план
серверов — в [backend-plan.md](backend-plan.md).

## Коротко

| Что | Значение |
|---|---|
| Сайт | https://app.geonote.uz (Vercel) |
| API | https://api.geonote.uz (этот сервер) |
| IP сервера | `129.151.145.95` |
| Облако | Oracle Cloud, регион UAE Central (Abu Dhabi), бесплатный тариф Always Free |
| Машина | VM.Standard.E2.1.Micro: AMD, 2 потока, 1 ГБ памяти + 2 ГБ подкачки, диск 45 ГБ |
| Система | Ubuntu 26.04 LTS |
| Программы | nginx 1.28, Node.js 22, PostgreSQL 18, certbot |
| Вход | пользователь `ubuntu`, ключ `C:\Users\abdul\.ssh\ssh-key-2026-12-13.key` |

Домашний регион Oracle (Абу-Даби) сменить нельзя: бесплатные ресурсы выдаются только в нём.
Более мощная машина Ampere A1 (до 4 ядер и 24 ГБ) там часто занята — при случае на неё
можно переехать.

## Как проходит запрос

```
Браузер ──► app.geonote.uz (Next.js на Vercel)
               │  прокси /api/v1/…: токен из cookie → Authorization: Bearer
               ▼
           api.geonote.uz:443 ── nginx (HTTPS, сертификат Let's Encrypt)
               │
               ▼
           127.0.0.1:4000 ── geonote-api (Node.js, Fastify), служба systemd
               │                         │
               ▼                         ▼
           PostgreSQL :5432        /var/lib/geonote/files
           база geonote            загруженные файлы и аватары
```

Снаружи открыты только порты 22 (SSH), 80 (переадресация на HTTPS) и 443. API и база
слушают только внутренний адрес `127.0.0.1` — напрямую из интернета к ним не попасть.

## Подключение

С компьютера (PowerShell):

```powershell
ssh -i "$HOME\.ssh\ssh-key-2026-12-13.key" ubuntu@129.151.145.95
```

Выход с сервера — `exit`. Все команды ниже вводятся **на сервере**, после подключения
(там оболочка bash, а не PowerShell).

Одну команду можно выполнить и не заходя, но в кавычках PowerShell ломает символы `|`, `$`
и `||` внутри SQL — сложные команды лучше вводить на сервере.

```powershell
ssh -i "$HOME\.ssh\ssh-key-2026-12-13.key" ubuntu@129.151.145.95 "uptime; free -h"
```

## Где что лежит

```
/opt/geonote/repo/                 клон github.com/Axad575/geonote (только папка server/)
└── server/
    ├── src/                       код API (index.js — вход, routes/ — маршруты)
    ├── migrations/                SQL-миграции, применяются сами при старте
    └── node_modules/              зависимости (npm ci)

/etc/geonote/geonote.env           настройки API: пароль базы, GN_SESSION_SECRET (root, 600)
/etc/systemd/system/geonote-api.service   служба API
/etc/nginx/sites-available/geonote        сайт nginx (прокси на :4000, HTTPS)
/etc/letsencrypt/live/api.geonote.uz/     сертификат HTTPS
/etc/postgresql/18/main/conf.d/geonote.conf   настройки Postgres под 1 ГБ памяти
/etc/iptables/rules.v4             правила файрвола (сохраняются после перезагрузки)

/var/lib/geonote/files/            загруженные файлы (владелец — пользователь geonote)
/var/www/geonote-download/         сборки Android (APK), раздаёт nginx
/var/lib/postgresql/18/main/       данные PostgreSQL
/swapfile                          подкачка 2 ГБ

/home/ubuntu/.ssh/github_geonote   ключ только для чтения репозитория (Deploy key на GitHub)
```

Пользователи системы: `ubuntu` — для входа и администрирования; `geonote` — от него
работает API, войти под ним нельзя; `postgres` — владелец базы.

## Состояние сервера

```bash
uptime                       # сколько работает и средняя нагрузка (1, 5, 15 минут)
free -h                      # память и подкачка
df -h /                      # место на диске
nproc; lscpu | head -15      # процессор
cat /etc/os-release          # версия Ubuntu
top                          # процессы в реальном времени (выход — q)
ps aux --sort=-%mem | head   # кто занимает больше всего памяти
sudo ss -tlnp                # какие порты слушаются и какими программами
systemctl --failed           # службы, которые упали
ls /var/run/reboot-required  # если файл есть — после обновлений нужна перезагрузка
```

Нагрузка (`load average`) выше 2 долго подряд значит, что процессор не справляется.
Если в `free -h` подкачка (`Swap used`) растёт до сотен мегабайт — не хватает памяти.

## API (служба geonote-api)

```bash
systemctl status geonote-api           # работает ли, сколько памяти, последние строки лога
sudo systemctl restart geonote-api     # перезапустить
sudo systemctl stop geonote-api        # остановить
sudo systemctl start geonote-api       # запустить

sudo journalctl -u geonote-api -f                  # лог в реальном времени (выход — Ctrl+C)
sudo journalctl -u geonote-api -n 100 --no-pager   # последние 100 строк
sudo journalctl -u geonote-api --since "1 hour ago" --no-pager
sudo journalctl -u geonote-api --since today -o cat | grep '"level":50'   # только ошибки

curl -s http://127.0.0.1:4000/health   # ответ API напрямую, минуя nginx
```

Лог пишется строками JSON. Поле `level`: 30 — обычная запись, 40 — предупреждение,
50 — ошибка. `statusCode` — код ответа на запрос.

Служба запускается сама после перезагрузки, перезапускается через 5 секунд, если упала,
и не может занять больше 400 МБ памяти.

## Обновление кода API

После коммита в `server/` и `git push` в main:

```bash
cd /opt/geonote/repo && git pull
cd server && npm ci --omit=dev --omit=optional
sudo systemctl restart geonote-api
curl -s http://127.0.0.1:4000/health
```

Новые миграции из `server/migrations/` применятся сами при перезапуске.

```bash
cd /opt/geonote/repo && git log --oneline -5   # какая версия кода сейчас на сервере
```

## База данных

```bash
sudo -u postgres psql -d geonote       # консоль базы; выход — \q
```

Внутри консоли:

```sql
\dt+                                   -- таблицы и их размер
\d records                             -- колонки таблицы
SELECT pg_size_pretty(pg_database_size('geonote'));   -- размер всей базы
SELECT count(*) FROM users;                           -- сколько пользователей
SELECT created_at, role, last_login_at FROM users ORDER BY created_at;
SELECT kind, count(*) FROM workspaces GROUP BY kind;  -- личные пространства и организации
SELECT count(*) FROM projects;
SELECT count(*) FROM records;
SELECT count(*), pg_size_pretty(sum(size)) FROM files;  -- файлы и их общий объём
SELECT * FROM schema_migrations;                      -- применённые миграции
SELECT count(*) FROM sessions WHERE expires_at > now();  -- активные сессии
```

### Пользователи

Что хранится о пользователе: `email`, `name`, `role` (`user` или `developer`),
`created_at` — дата регистрации, `last_login_at` — последний вход, `avatar` — номер файла
аватара, `profile` — остальные поля профиля в JSON. Пароля в базе нет — только хэш
`password_hash`, восстановить пароль из него нельзя; в запросах ниже он не выводится.

```sql
-- все пользователи списком
SELECT email, name, role, created_at, last_login_at FROM users ORDER BY created_at;

-- один пользователь целиком; \x включает вертикальный вид (поле на строку), второй \x выключает
\x
SELECT id, email, name, role, created_at, last_login_at, avatar, jsonb_pretty(profile) AS profile
FROM users WHERE email = 'почта@example.com';
\x

-- в каких пространствах состоит и с какой ролью
SELECT w.kind, w.name, m.role, m.status
FROM workspace_members m JOIN workspaces w ON w.id = m.workspace_id
WHERE m.email = 'почта@example.com';

-- сколько у него проектов, записей, файлов и активных сессий
SELECT
  (SELECT count(*) FROM projects WHERE created_by = u.id) AS projects,
  (SELECT count(*) FROM records  WHERE created_by = u.id) AS records,
  (SELECT count(*) FROM files    WHERE owner_id  = u.id) AS files,
  (SELECT count(*) FROM sessions WHERE user_id = u.id AND expires_at > now()) AS active_sessions
FROM users u WHERE email = 'почта@example.com';
```

Одной командой, не заходя в консоль:

```bash
sudo -u postgres psql -d geonote -c "SELECT count(*) FROM users"
```

Служба базы:

```bash
systemctl status postgresql
sudo systemctl restart postgresql      # после перезапуска базы перезапустите и API
sudo -u postgres psql -c "SHOW max_connections"
```

Настройки под 1 ГБ памяти — в `conf.d/geonote.conf`: 30 подключений, `shared_buffers` 128 МБ.

Пароль базы и секрет сессий лежат только в `/etc/geonote/geonote.env`, посмотреть —
`sudo cat /etc/geonote/geonote.env`. Не копируйте их в чаты и в git.

## nginx и HTTPS

```bash
systemctl status nginx
sudo nginx -t                          # проверить настройки перед перезагрузкой
sudo systemctl reload nginx            # применить изменения без остановки
sudo tail -f /var/log/nginx/access.log # все запросы в реальном времени
sudo tail -50 /var/log/nginx/error.log # ошибки nginx

sudo certbot certificates              # сертификат: домен и до какого числа действует
systemctl list-timers certbot.timer    # когда следующая проверка продления
sudo certbot renew --dry-run --no-random-sleep-on-renew   # пробное продление
```

Сертификат Let's Encrypt действует 90 дней и продлевается сам за ~30 дней до окончания.
Если продление сломается, Let's Encrypt напишет на почту владельца.

## Сборки Android (APK)

Файлы из `/var/www/geonote-download/` nginx отдаёт по адресу `https://api.geonote.uz/download/…`
напрямую, без API. Каждая версия лежит отдельным файлом, `geonote.apk` — ссылка на последнюю.

Выложить версию 1.0.0: сначала с компьютера (PowerShell)

```powershell
scp -i $HOME\.ssh\ssh-key-2026-12-13.key .\geonote.apk ubuntu@129.151.145.95:/var/www/geonote-download/geonote-1.0.0.apk
```

затем на сервере

```bash
cd /var/www/geonote-download
ln -sfn geonote-1.0.0.apk geonote.apk   # откат — та же команда со старой версией
curl -sI https://api.geonote.uz/download/geonote.apk | head -1   # должно быть 200
```

После этого обновите `androidApk` в `lib/device.js` (адрес, версия, размер, минимальный Android)
и выложите сайт.

В логах много запросов `GET /`, `/robots.txt`, `/wp-login.php` с кодом 404 — это сканеры
интернета, они проверяют любой новый адрес. Вреда нет.

## Сеть и файрвол

Файрвол работает в двух местах — порт должен быть открыт в обоих:

1. **Oracle Cloud** — консоль → Networking → Virtual cloud networks → `geonote-vcn` →
   `public subnet-geonote-vcn` → Security → Default Security List → Security rules.
   Открыты 22, 80, 443 для `0.0.0.0/0`.
2. **Ubuntu (iptables):**

```bash
sudo iptables -L INPUT -n --line-numbers    # текущие правила
# открыть новый порт (вставить перед последним правилом REJECT) и сохранить:
sudo iptables -I INPUT 5 -p tcp -m state --state NEW --dport 8080 -j ACCEPT
sudo netfilter-persistent save
```

DNS: домен `geonote.uz` куплен в Ахосте, но записи ведёт Vercel (Domains → geonote.uz →
DNS Records). Запись `api` типа A указывает на `129.151.145.95`; остальные поддомены
ведут на Vercel.

```bash
dig +short api.geonote.uz        # на сервере
```
```powershell
Resolve-DnsName api.geonote.uz -Type A   # на компьютере
```

## Проверка снаружи (с компьютера)

```powershell
curl.exe -s https://api.geonote.uz/health            # {"ok":true,...} — API жив
curl.exe -s https://app.geonote.uz/api/v1/bootstrap  # {"error":"unauthorized"} — сайт в режиме сервера
```

Если второй запрос вернул `api_not_configured`, на Vercel не задан `GN_API_URL`.

## Обслуживание системы

```bash
sudo apt update && sudo apt upgrade -y   # обновить пакеты (на Micro — 10–20 минут)
sudo reboot                               # перезагрузить; через ~1 минуту снова доступен
```

После перезагрузки сами запускаются PostgreSQL, API, nginx, подкачка и правила файрвола.

## Если что-то сломалось

| Признак | Что проверить |
|---|---|
| Сайт пишет, что сервер недоступен (`api_unreachable`) | `systemctl status geonote-api nginx`, затем `curl -s http://127.0.0.1:4000/health` |
| `/health` отвечает ошибкой | `systemctl status postgresql`, лог API |
| API перезапускается по кругу | `sudo journalctl -u geonote-api -n 50` — последняя ошибка перед падением |
| Кончилось место | `df -h /`, `sudo du -sh /var/lib/geonote/files /var/lib/postgresql /var/log` |
| Всё медленно | `uptime`, `free -h`, `top` |
| Не пускает по SSH | ключ и пользователь `ubuntu`; в консоли Oracle на странице машины есть **Console connection** |
| Сертификат истёк | `sudo certbot renew`, затем `sudo systemctl reload nginx` |

## Чего пока нет

- **Резервных копий** — задача SOG-90, см. [roadmap.md](roadmap.md). До неё данные
  хранятся в одном экземпляре на диске этой машины.
- Мониторинга и оповещений, CI/CD и staging-сервера (этап 0 плана, SOG-78).
- Входа через Telegram для Mini App (`/v1/auth/telegram`).
