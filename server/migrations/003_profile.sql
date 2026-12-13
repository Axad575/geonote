-- Поля профиля, которые не нужны для прав и поиска: должность, телефон, «о себе»
ALTER TABLE users ADD COLUMN profile jsonb NOT NULL DEFAULT '{}';
