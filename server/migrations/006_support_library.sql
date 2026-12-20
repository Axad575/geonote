-- Поддержка (тикеты с перепиской) и общий каталог библиотеки.

-- Номер тикета видят люди («#1001») — начинаем не с единицы
CREATE TABLE tickets (
  id           bigint GENERATED ALWAYS AS IDENTITY (START WITH 1001) PRIMARY KEY,
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- Где был пользователь, когда писал: номер записи уникален только внутри пространства
  workspace_id text REFERENCES workspaces(id) ON DELETE SET NULL,
  record_id    text,
  subject      text NOT NULL,
  category     text NOT NULL CHECK (category IN ('bug', 'question', 'feature', 'sync')),
  priority     text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high')),
  -- waiting — ждём ответа пользователя
  status       text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'waiting', 'closed')),
  -- Есть ответ поддержки, который пользователь ещё не открывал
  user_unread  boolean NOT NULL DEFAULT false,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX tickets_user ON tickets(user_id, updated_at DESC);
CREATE INDEX tickets_updated ON tickets(updated_at DESC);

CREATE TABLE ticket_messages (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ticket_id    bigint NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  author_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  from_support boolean NOT NULL DEFAULT false,
  text         text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ticket_messages_ticket ON ticket_messages(ticket_id, id);

-- Вложения. Файл из переписки нельзя заменить или удалить отдельно (routes/files.js)
CREATE TABLE ticket_files (
  message_id bigint NOT NULL REFERENCES ticket_messages(id) ON DELETE CASCADE,
  file_id    text NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  PRIMARY KEY (message_id, file_id)
);
CREATE INDEX ticket_files_file ON ticket_files(file_id);

-- Общий каталог: видят все пользователи, меняют разработчики.
-- data: title, authors, section, topic, format, lang, year, pages, tags, description, url
CREATE TABLE library_catalog (
  id           text PRIMARY KEY,
  data         jsonb NOT NULL,
  file_id      text REFERENCES files(id) ON DELETE SET NULL,
  hidden       boolean NOT NULL DEFAULT false,
  suggested_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX library_catalog_file ON library_catalog(file_id);

-- К предложению можно приложить файл; после проверки — решение и его причина
ALTER TABLE library_suggestions ADD COLUMN file_id text REFERENCES files(id) ON DELETE SET NULL;
ALTER TABLE library_suggestions ADD COLUMN catalog_id text REFERENCES library_catalog(id) ON DELETE SET NULL;
ALTER TABLE library_suggestions ADD COLUMN review_note text NOT NULL DEFAULT '';
ALTER TABLE library_suggestions ADD COLUMN reviewed_at timestamptz;
CREATE INDEX library_suggestions_file ON library_suggestions(file_id);

-- Журнал: действия с тикетами и библиотекой
ALTER TABLE audit_log DROP CONSTRAINT audit_log_entity_check;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_entity_check CHECK (entity IN ('user', 'organization', 'ticket', 'library'));
