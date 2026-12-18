-- Консоль разработчика: блокировка, «войти как» и журнал действий.

-- Заблокированный пользователь не может войти, его сеансы завершаются.
-- Данные на телефоне при этом не стираются: приложение просто просит войти снова.
ALTER TABLE users ADD COLUMN blocked_at timestamptz;
ALTER TABLE users ADD COLUMN blocked_reason text;
-- Последний запрос к API (обновляется не чаще раза в 10 минут): вход бывает раз в месяц
ALTER TABLE users ADD COLUMN last_seen_at timestamptz;

-- Приостановленная организация доступна участникам только для чтения
ALTER TABLE workspaces ADD COLUMN suspended_at timestamptz;
ALTER TABLE workspaces ADD COLUMN suspended_reason text;

-- «Войти как»: сеанс пользователя, открытый разработчиком. Только чтение (src/app.js)
ALTER TABLE sessions ADD COLUMN impersonated_by uuid REFERENCES users(id) ON DELETE CASCADE;

-- Без внешних ключей: журнал переживает удаление пользователей и организаций
CREATE TABLE audit_log (
  id          bigserial PRIMARY KEY,
  at          timestamptz NOT NULL DEFAULT now(),
  actor_id    uuid NOT NULL,
  actor_email text NOT NULL,
  action      text NOT NULL,
  entity      text NOT NULL CHECK (entity IN ('user', 'organization')),
  entity_id   text NOT NULL,
  label       text NOT NULL DEFAULT '',
  reason      text NOT NULL DEFAULT '',
  data        jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX audit_log_entity ON audit_log(entity, entity_id, id DESC);
