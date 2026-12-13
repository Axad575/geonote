-- Geo-Note: первая схема.
-- Тестовый этап: ключевые поля — колонками (для прав, связей и фильтров), остальное
-- содержимое объекта, как его хранит фронтенд, — в data jsonb. Ссылки на людей внутри
-- data — email пользователя. Геометрия пока в jsonb/числах; PostGIS — следующей миграцией.

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL UNIQUE,
  name          text NOT NULL DEFAULT '',
  password_hash text NOT NULL,
  role          text NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'developer')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz
);

-- Сессии: в базе только хеш токена
CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);

CREATE TABLE workspaces (
  id          text PRIMARY KEY,
  kind        text NOT NULL CHECK (kind IN ('personal', 'org')),
  name        jsonb NOT NULL DEFAULT '""',
  region      jsonb NOT NULL DEFAULT '""',
  description text NOT NULL DEFAULT '',
  owner_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Участник или приглашённый (по email; user_id появляется после принятия)
CREATE TABLE workspace_members (
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  email        text NOT NULL,
  user_id      uuid REFERENCES users(id) ON DELETE CASCADE,
  role         text NOT NULL CHECK (role IN ('owner', 'admin', 'member', 'viewer')),
  status       text NOT NULL CHECK (status IN ('active', 'invited')),
  invited_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, email)
);
CREATE INDEX workspace_members_email ON workspace_members(email);

CREATE TABLE projects (
  id           text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  data         jsonb NOT NULL,
  created_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  version      int NOT NULL DEFAULT 1
);
CREATE INDEX projects_ws ON projects(workspace_id);

-- Номер записи (GN-0001) уникален внутри пространства
CREATE TABLE records (
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  id           text NOT NULL,
  project_id   text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  lat          double precision,
  lon          double precision,
  data         jsonb NOT NULL,
  created_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  version      int NOT NULL DEFAULT 1,
  PRIMARY KEY (workspace_id, id)
);
CREATE INDEX records_project ON records(project_id);

-- Слои карты и свои подложки. scope personal — только владелец, во всех проектах.
CREATE TABLE map_layers (
  id           text PRIMARY KEY,
  workspace_id text REFERENCES workspaces(id) ON DELETE CASCADE,
  project_id   text REFERENCES projects(id) ON DELETE CASCADE,
  scope        text NOT NULL DEFAULT 'project' CHECK (scope IN ('personal', 'project')),
  owner_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  data         jsonb NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX map_layers_ws ON map_layers(workspace_id);
CREATE INDEX map_layers_owner ON map_layers(owner_id);

-- Свои документы библиотеки (общий каталог пока в демо-данных фронтенда)
CREATE TABLE library_docs (
  id         text PRIMARY KEY,
  owner_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  data       jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Предложения материалов в общую библиотеку (на проверку разработчикам)
CREATE TABLE library_suggestions (
  id         text PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status     text NOT NULL DEFAULT 'review' CHECK (status IN ('review', 'published', 'rejected')),
  data       jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Личные настройки: избранное и офлайн в библиотеке и т. п.
CREATE TABLE user_state (
  user_id    uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  data       jsonb NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Файлы (фото, зарисовки, документы). Содержимое — на диске, путь = id.
-- workspace_id NULL — личный файл (видит только владелец).
CREATE TABLE files (
  id           text PRIMARY KEY,
  owner_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  workspace_id text REFERENCES workspaces(id) ON DELETE CASCADE,
  name         text NOT NULL DEFAULT '',
  mime         text NOT NULL DEFAULT 'application/octet-stream',
  size         bigint NOT NULL,
  sha256       text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX files_ws ON files(workspace_id);
