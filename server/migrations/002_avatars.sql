-- Фото профиля: ссылка на файл в files (личный, workspace_id NULL).
-- id файла меняется при каждой замене — картинку можно кэшировать навсегда.
ALTER TABLE users ADD COLUMN avatar text REFERENCES files(id) ON DELETE SET NULL;
