-- Синхронизация для офлайн-клиентов (мобильное приложение, позже сайт).
-- Каждое изменение проекта, записи или слоя карты попадает в журнал sync_changes
-- триггером — значит, и старые маршруты PUT/DELETE, и /sync/push пишут журнал одинаково.
-- Клиент помнит последний seq и спрашивает «что изменилось после него».

-- Версия есть у проектов и записей; добавляем слоям
ALTER TABLE map_layers ADD COLUMN version int NOT NULL DEFAULT 1;

CREATE TABLE sync_changes (
  seq          bigserial PRIMARY KEY,
  entity       text NOT NULL CHECK (entity IN ('project', 'record', 'layer')),
  entity_id    text NOT NULL,
  -- Кто видит изменение: участники пространства или (личный слой) только владелец.
  -- Без внешних ключей: журнал переживает удаление пространства.
  workspace_id text,
  owner_id     uuid,
  op           text NOT NULL CHECK (op IN ('upsert', 'delete')),
  version      int NOT NULL,
  changed_by   uuid,
  client_id    text,
  changed_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sync_changes_ws ON sync_changes(workspace_id, seq);
CREATE INDEX sync_changes_owner ON sync_changes(owner_id, seq) WHERE workspace_id IS NULL;

-- Повтор отправки (ответ потерялся в плохой связи) не должен создать запись дважды:
-- результат каждой операции клиента запоминаем по её op_id
CREATE TABLE sync_ops (
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  op_id      text NOT NULL,
  result     jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, op_id)
);

-- Кто и с какого устройства меняет: /sync/push выставляет SET LOCAL geonote.user / geonote.client
CREATE FUNCTION gn_sync_actor() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT NULLIF(current_setting('geonote.user', true), '')::uuid $$;
CREATE FUNCTION gn_sync_client() RETURNS text LANGUAGE sql STABLE AS
  $$ SELECT NULLIF(current_setting('geonote.client', true), '') $$;

-- Версия растёт при любом изменении, кто бы ни менял
CREATE FUNCTION gn_bump_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.version := OLD.version + 1;
  NEW.updated_at := now();
  RETURN NEW;
END $$;

CREATE TRIGGER projects_bump BEFORE UPDATE ON projects FOR EACH ROW EXECUTE FUNCTION gn_bump_version();
CREATE TRIGGER records_bump BEFORE UPDATE ON records FOR EACH ROW EXECUTE FUNCTION gn_bump_version();
CREATE TRIGGER layers_bump BEFORE UPDATE ON map_layers FOR EACH ROW EXECUTE FUNCTION gn_bump_version();

CREATE FUNCTION gn_log_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  ent text := TG_ARGV[0];
  ws_new text; ws_old text; own_new uuid; own_old uuid;
BEGIN
  -- Пишущие транзакции встают в очередь до коммита: тогда порядок seq = порядок коммитов,
  -- и клиент, запомнивший seq, не пропустит изменение, закоммиченное позже с меньшим seq.
  -- При нынешних объёмах (короткие транзакции) очередь незаметна.
  PERFORM pg_advisory_xact_lock(4747001);
  IF ent = 'layer' THEN
    IF TG_OP <> 'INSERT' THEN
      ws_old := CASE WHEN OLD.scope = 'personal' THEN NULL ELSE OLD.workspace_id END;
      own_old := CASE WHEN OLD.scope = 'personal' THEN OLD.owner_id END;
    END IF;
    IF TG_OP <> 'DELETE' THEN
      ws_new := CASE WHEN NEW.scope = 'personal' THEN NULL ELSE NEW.workspace_id END;
      own_new := CASE WHEN NEW.scope = 'personal' THEN NEW.owner_id END;
    END IF;
  ELSE
    IF TG_OP <> 'INSERT' THEN ws_old := OLD.workspace_id; END IF;
    IF TG_OP <> 'DELETE' THEN ws_new := NEW.workspace_id; END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    INSERT INTO sync_changes (entity, entity_id, workspace_id, owner_id, op, version, changed_by, client_id)
    VALUES (ent, OLD.id, ws_old, own_old, 'delete', OLD.version + 1, gn_sync_actor(), gn_sync_client());
    RETURN OLD;
  END IF;

  -- Слой сменил видимость (личный или проектный): у тех, кто его больше не видит, — удаление
  IF TG_OP = 'UPDATE' AND (ws_old IS DISTINCT FROM ws_new OR own_old IS DISTINCT FROM own_new) THEN
    INSERT INTO sync_changes (entity, entity_id, workspace_id, owner_id, op, version, changed_by, client_id)
    VALUES (ent, OLD.id, ws_old, own_old, 'delete', NEW.version, gn_sync_actor(), gn_sync_client());
  END IF;

  INSERT INTO sync_changes (entity, entity_id, workspace_id, owner_id, op, version, changed_by, client_id)
  VALUES (ent, NEW.id, ws_new, own_new, 'upsert', NEW.version, gn_sync_actor(), gn_sync_client());
  RETURN NEW;
END $$;

CREATE TRIGGER projects_log AFTER INSERT OR UPDATE OR DELETE ON projects FOR EACH ROW EXECUTE FUNCTION gn_log_change('project');
CREATE TRIGGER records_log AFTER INSERT OR UPDATE OR DELETE ON records FOR EACH ROW EXECUTE FUNCTION gn_log_change('record');
CREATE TRIGGER layers_log AFTER INSERT OR UPDATE OR DELETE ON map_layers FOR EACH ROW EXECUTE FUNCTION gn_log_change('layer');

-- Уже существующие данные — в журнал, чтобы первая синхронизация (since=0) их получила
INSERT INTO sync_changes (entity, entity_id, workspace_id, op, version)
  SELECT 'project', id, workspace_id, 'upsert', version FROM projects ORDER BY created_at;
INSERT INTO sync_changes (entity, entity_id, workspace_id, op, version)
  SELECT 'record', id, workspace_id, 'upsert', version FROM records ORDER BY created_at;
INSERT INTO sync_changes (entity, entity_id, workspace_id, owner_id, op, version)
  SELECT 'layer', id, CASE WHEN scope = 'personal' THEN NULL ELSE workspace_id END,
         CASE WHEN scope = 'personal' THEN owner_id END, 'upsert', version
  FROM map_layers ORDER BY created_at;
