import 'dart:convert';

import 'package:sqflite/sqflite.dart';

/// Объект из базы на телефоне: проект, запись или слой карты.
/// Ключ — (entity, ws, id): номер записи GN-0001 уникален только внутри пространства,
/// поэтому у записей ws — пространство; у проектов тоже (для удаления по пространству);
/// у слоёв ws пустой — их id уникален везде.
class Obj {
  Obj({
    required this.entity,
    required this.ws,
    required this.id,
    required this.version,
    required this.data,
    this.conflict,
    this.error,
    this.pending = false,
  });

  final String entity;
  final String ws;
  final String id;
  final int version; // 0 — ещё не был на сервере
  final Map<String, dynamic> data;
  final Map<String, dynamic>? conflict; // копия сервера, если обе стороны изменили объект
  final String? error; // сервер отказал (нет прав и т. п.)
  final bool pending; // есть неотправленные изменения

  static Obj fromRow(Map<String, Object?> r) => Obj(
        entity: r['entity'] as String,
        ws: r['ws'] as String,
        id: r['id'] as String,
        version: r['version'] as int,
        data: jsonDecode(r['data'] as String) as Map<String, dynamic>,
        conflict: r['conflict'] == null ? null : jsonDecode(r['conflict'] as String) as Map<String, dynamic>,
        error: r['error'] as String?,
        pending: (r['pending'] as int? ?? 0) > 0,
      );
}

/// Операция в очереди на отправку (формат ops из /sync/push)
class OutOp {
  OutOp(this.seq, this.opId, this.entity, this.ws, this.id, this.op, this.baseVersion, this.create, this.data);
  final int seq;
  final String opId;
  final String entity;
  final String ws;
  final String id;
  final String op; // upsert | delete
  final int? baseVersion;
  final bool create;
  final Map<String, dynamic> data;

  Map<String, dynamic> toJson() => {
        'opId': opId,
        'entity': entity,
        'op': op,
        'id': id,
        'data': data,
        if (baseVersion != null) 'baseVersion': baseVersion,
        if (create) 'create': true,
      };
}

class LocalDb {
  LocalDb._(this.db);
  final Database db;

  static Future<LocalDb> open(String path, {DatabaseFactory? factory}) async {
    final f = factory ?? databaseFactory;
    final db = await f.openDatabase(
      path,
      options: OpenDatabaseOptions(
        version: 2,
        onUpgrade: (db, from, to) async {
          if (from < 2) await _createFiles(db);
        },
        onCreate: (db, _) async {
          await _createFiles(db);
          await db.execute('''
            CREATE TABLE objects (
              entity TEXT NOT NULL, ws TEXT NOT NULL, id TEXT NOT NULL,
              version INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL,
              conflict TEXT, error TEXT, updated_at INTEGER NOT NULL,
              PRIMARY KEY (entity, ws, id))''');
          // sending = 1 — операция ушла в текущем пакете, сливать с ней новые правки нельзя
          await db.execute('''
            CREATE TABLE outbox (
              seq INTEGER PRIMARY KEY AUTOINCREMENT, op_id TEXT NOT NULL UNIQUE,
              entity TEXT NOT NULL, ws TEXT NOT NULL, id TEXT NOT NULL, op TEXT NOT NULL,
              base_version INTEGER, is_create INTEGER NOT NULL DEFAULT 0,
              data TEXT NOT NULL, sending INTEGER NOT NULL DEFAULT 0)''');
          await db.execute('CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT)');
        },
      ),
    );
    // Пакет, прерванный закрытием приложения, отправим заново (повтор opId сервер узнает)
    await db.update('outbox', {'sending': 0});
    return LocalDb._(db);
  }

  // Файлы записей (фото, зарисовки): содержимое — на диске телефона, здесь — описание.
  // uploaded = 0 — ещё не отправлен на сервер (уйдёт при синхронизации)
  static Future<void> _createFiles(DatabaseExecutor db) => db.execute('''
    CREATE TABLE IF NOT EXISTS files (
      id TEXT PRIMARY KEY, ws TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', mime TEXT NOT NULL,
      size INTEGER NOT NULL DEFAULT 0, uploaded INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)''');

  // ---------- meta ----------

  Future<String?> getMeta(String key) async {
    final r = await db.query('meta', where: 'key = ?', whereArgs: [key]);
    return r.isEmpty ? null : r.first['value'] as String?;
  }

  Future<void> setMeta(String key, String? value, [DatabaseExecutor? ex]) =>
      (ex ?? db).insert('meta', {'key': key, 'value': value}, conflictAlgorithm: ConflictAlgorithm.replace);

  // ---------- чтение ----------

  static const _select = '''
    SELECT o.*, (SELECT count(*) FROM outbox b WHERE b.entity = o.entity AND b.ws = o.ws AND b.id = o.id) AS pending
    FROM objects o''';

  Future<List<Obj>> list(String entity, {String? where, List<Object?> args = const []}) async {
    final rows = await db.rawQuery('$_select WHERE o.entity = ?${where == null ? '' : ' AND ($where)'}', [entity, ...args]);
    return rows.map(Obj.fromRow).toList();
  }

  Future<Obj?> get(String entity, String ws, String id) async {
    final rows = await db.rawQuery('$_select WHERE o.entity = ? AND o.ws = ? AND o.id = ?', [entity, ws, id]);
    return rows.isEmpty ? null : Obj.fromRow(rows.first);
  }

  Future<int> pendingCount() async =>
      Sqflite.firstIntValue(await db.rawQuery('SELECT count(DISTINCT entity || ws || id) FROM outbox')) ?? 0;

  /// Следующий свободный номер записи в пространстве (на сервере может оказаться занят —
  /// тогда сервер выдаст другой, и запись переименуется после синхронизации)
  Future<String> nextRecordId(String ws) async {
    final rows = await db.query('objects', columns: ['id'], where: 'entity = ? AND ws = ?', whereArgs: ['record', ws]);
    var max = 0;
    for (final r in rows) {
      final m = RegExp(r'GN-(\d+)').firstMatch(r['id'] as String);
      final n = m == null ? 0 : int.tryParse(m.group(1)!) ?? 0;
      if (n > max) max = n;
    }
    return 'GN-${(max + 1).toString().padLeft(4, '0')}';
  }

  // ---------- локальные правки ----------

  /// Сохранить у себя и поставить в очередь. Если по объекту уже ждёт неотправленная
  /// операция — сливаем с ней (на сервер уйдёт одно итоговое состояние).
  Future<void> saveLocal(String entity, String ws, String id, Map<String, dynamic> data, {required String opId}) async {
    await db.transaction((tx) async {
      final cur = await tx.query('objects', where: 'entity = ? AND ws = ? AND id = ?', whereArgs: [entity, ws, id]);
      final version = cur.isEmpty ? 0 : cur.first['version'] as int;
      await tx.insert(
        'objects',
        {
          'entity': entity,
          'ws': ws,
          'id': id,
          'version': version,
          'data': jsonEncode(data),
          'conflict': cur.isEmpty ? null : cur.first['conflict'],
          'error': null,
          'updated_at': DateTime.now().millisecondsSinceEpoch,
        },
        conflictAlgorithm: ConflictAlgorithm.replace,
      );
      final waiting = await tx.query('outbox',
          where: 'entity = ? AND ws = ? AND id = ? AND sending = 0 AND op = ?', whereArgs: [entity, ws, id, 'upsert'], orderBy: 'seq DESC', limit: 1);
      if (waiting.isNotEmpty) {
        await tx.update('outbox', {'data': jsonEncode(data)}, where: 'seq = ?', whereArgs: [waiting.first['seq']]);
        return;
      }
      final inFlight = await tx.query('outbox', where: 'entity = ? AND ws = ? AND id = ?', whereArgs: [entity, ws, id]);
      await tx.insert('outbox', {
        'op_id': opId,
        'entity': entity,
        'ws': ws,
        'id': id,
        'op': 'upsert',
        // Если предыдущая правка ещё в пути — версию подставим после её ответа
        'base_version': version == 0 || inFlight.isNotEmpty ? null : version,
        'is_create': version == 0 && inFlight.isEmpty ? 1 : 0,
        'data': jsonEncode(data),
      });
    });
  }

  Future<void> deleteLocal(String entity, String ws, String id, {required String opId, Map<String, dynamic> data = const {}}) async {
    await db.transaction((tx) async {
      final cur = await tx.query('objects', where: 'entity = ? AND ws = ? AND id = ?', whereArgs: [entity, ws, id]);
      await tx.delete('objects', where: 'entity = ? AND ws = ? AND id = ?', whereArgs: [entity, ws, id]);
      final version = cur.isEmpty ? 0 : cur.first['version'] as int;
      final inFlight = await tx.query('outbox', where: 'entity = ? AND ws = ? AND id = ? AND sending = 1', whereArgs: [entity, ws, id]);
      // Неотправленные правки больше не нужны
      await tx.delete('outbox', where: 'entity = ? AND ws = ? AND id = ? AND sending = 0', whereArgs: [entity, ws, id]);
      if (version == 0 && inFlight.isEmpty) return; // сервер о нём не знал
      await tx.insert('outbox', {
        'op_id': opId,
        'entity': entity,
        'ws': ws,
        'id': id,
        'op': 'delete',
        'base_version': null, // удаление побеждает: геолог удалил осознанно
        'is_create': 0,
        'data': jsonEncode(data),
      });
    });
  }

  // ---------- очередь ----------

  /// Пакет на отправку: по каждому объекту — только самая ранняя операция
  /// (следующая ждёт версию из ответа на предыдущую)
  Future<List<OutOp>> takeBatch(int max) async {
    final rows = await db.query('outbox', orderBy: 'seq');
    final seen = <String>{};
    final batch = <OutOp>[];
    for (final r in rows) {
      final key = '${r['entity']}|${r['ws']}|${r['id']}';
      if (!seen.add(key)) continue;
      batch.add(OutOp(r['seq'] as int, r['op_id'] as String, r['entity'] as String, r['ws'] as String, r['id'] as String,
          r['op'] as String, r['base_version'] as int?, (r['is_create'] as int) == 1, jsonDecode(r['data'] as String) as Map<String, dynamic>));
      if (batch.length >= max) break;
    }
    if (batch.isNotEmpty) {
      await db.update('outbox', {'sending': 1}, where: 'seq IN (${batch.map((o) => o.seq).join(',')})');
    }
    return batch;
  }

  Future<void> releaseBatch() => db.update('outbox', {'sending': 0});

  /// Ответ сервера «ok»: операция выполнена
  Future<void> applyOk(OutOp op, Map<String, dynamic> res) async {
    final newId = (res['id'] as String?) ?? op.id;
    final version = res['version'] as int?;
    await db.transaction((tx) async {
      await tx.delete('outbox', where: 'seq = ?', whereArgs: [op.seq]);
      if (newId != op.id) {
        // Номер записи был занят — сервер выдал другой
        await tx.update('objects', {'id': newId}, where: 'entity = ? AND ws = ? AND id = ?', whereArgs: [op.entity, op.ws, op.id]);
        await tx.update('outbox', {'id': newId}, where: 'entity = ? AND ws = ? AND id = ?', whereArgs: [op.entity, op.ws, op.id]);
        if (op.entity == 'record') await _renameRoute(tx, op.ws, op.id, newId);
      }
      if (version != null) {
        await tx.update('objects', {'version': version, 'error': null}, where: 'entity = ? AND ws = ? AND id = ?', whereArgs: [op.entity, op.ws, newId]);
        // Следующая правка того же объекта опирается на новую версию
        await tx.update('outbox', {'base_version': version, 'is_create': 0},
            where: 'entity = ? AND ws = ? AND id = ? AND op = ?', whereArgs: [op.entity, op.ws, newId, 'upsert']);
      }
    });
  }

  /// Маршрут получил другой номер: точки маршрута (routeId) и запись трека смотрят на новый.
  /// Точки, уже ушедшие на сервер со старым номером, отправляются ещё раз.
  Future<void> _renameRoute(Transaction tx, String ws, String oldId, String newId) async {
    final rows = await tx.query('objects', where: 'entity = ? AND ws = ?', whereArgs: ['record', ws]);
    for (final r in rows) {
      final data = jsonDecode(r['data'] as String) as Map<String, dynamic>;
      if (data['routeId'] != oldId) continue;
      data['routeId'] = newId;
      final id = r['id'] as String;
      await tx.update('objects', {'data': jsonEncode(data)}, where: 'entity = ? AND ws = ? AND id = ?', whereArgs: ['record', ws, id]);
      final waiting = await tx.query('outbox', where: 'entity = ? AND ws = ? AND id = ? AND op = ?', whereArgs: ['record', ws, id, 'upsert']);
      if (waiting.isNotEmpty) {
        for (final w in waiting) {
          final wd = jsonDecode(w['data'] as String) as Map<String, dynamic>..['routeId'] = newId;
          await tx.update('outbox', {'data': jsonEncode(wd)}, where: 'seq = ?', whereArgs: [w['seq']]);
        }
      } else {
        final version = r['version'] as int;
        await tx.insert('outbox', {
          'op_id': 'rn-$ws-$id-$newId-${DateTime.now().microsecondsSinceEpoch}',
          'entity': 'record',
          'ws': ws,
          'id': id,
          'op': 'upsert',
          'base_version': version == 0 ? null : version,
          'is_create': version == 0 ? 1 : 0,
          'data': jsonEncode(data),
        });
      }
    }
    final tr = await tx.query('meta', where: 'key = ?', whereArgs: ['tracking']);
    if (tr.isNotEmpty && tr.first['value'] != null) {
      final m = jsonDecode(tr.first['value'] as String) as Map<String, dynamic>;
      if (m['ws'] == ws && m['id'] == oldId) {
        await tx.update('meta', {'value': jsonEncode({...m, 'id': newId})}, where: 'key = ?', whereArgs: ['tracking']);
      }
    }
  }

  /// Ответ «conflict»: объект изменили на сервере. Наша версия остаётся у нас,
  /// копия сервера — рядом; человек выберет на экране записи.
  Future<void> applyConflict(OutOp op, Map<String, dynamic> current) async {
    await db.transaction((tx) async {
      await tx.delete('outbox', where: 'entity = ? AND ws = ? AND id = ?', whereArgs: [op.entity, op.ws, op.id]);
      if (op.op == 'delete') {
        // Удаляли, а на сервере тем временем изменили — возвращаем серверную копию
        await _put(tx, op.entity, op.ws, op.id, current['version'] as int, current);
        return;
      }
      await tx.update('objects', {'conflict': jsonEncode(current)}, where: 'entity = ? AND ws = ? AND id = ?', whereArgs: [op.entity, op.ws, op.id]);
    });
  }

  Future<void> applyError(OutOp op, String code) async {
    await db.transaction((tx) async {
      await tx.delete('outbox', where: 'seq = ?', whereArgs: [op.seq]);
      await tx.update('objects', {'error': code}, where: 'entity = ? AND ws = ? AND id = ?', whereArgs: [op.entity, op.ws, op.id]);
    });
  }

  /// Конфликт: оставить свою версию (отправится поверх серверной)
  Future<void> keepMine(Obj o, {required String opId}) async {
    final serverVersion = o.conflict!['version'] as int;
    await db.transaction((tx) async {
      await tx.update('objects', {'conflict': null, 'version': serverVersion}, where: 'entity = ? AND ws = ? AND id = ?', whereArgs: [o.entity, o.ws, o.id]);
      await tx.insert('outbox', {
        'op_id': opId,
        'entity': o.entity,
        'ws': o.ws,
        'id': o.id,
        'op': 'upsert',
        'base_version': serverVersion,
        'is_create': 0,
        'data': jsonEncode(o.data),
      });
    });
  }

  /// Конфликт: взять версию сервера
  Future<void> takeServer(Obj o) async {
    await db.transaction((tx) async {
      await tx.delete('outbox', where: 'entity = ? AND ws = ? AND id = ?', whereArgs: [o.entity, o.ws, o.id]);
      await _put(tx, o.entity, o.ws, o.id, o.conflict!['version'] as int, o.conflict!);
    });
  }

  // ---------- изменения с сервера ----------

  static String wsOf(Map<String, dynamic> change) =>
      change['entity'] == 'layer' ? '' : (change['workspace'] as String? ?? (change['data']?['workspace'] as String?) ?? '');

  /// Применить страницу /sync/changes и сохранить курсор — одной транзакцией.
  /// Объекты с неотправленными правками или конфликтом не трогаем: их судьбу решит отправка.
  Future<void> applyChanges(List<Map<String, dynamic>> changes, {String? cursorKey, int? cursor}) async {
    await db.transaction((tx) async {
      for (final c in changes) {
        final entity = c['entity'] as String;
        final ws = wsOf(c);
        final id = c['id'] as String;
        final busy = Sqflite.firstIntValue(await tx.rawQuery(
                'SELECT count(*) FROM outbox WHERE entity = ? AND ws = ? AND id = ?', [entity, ws, id])) ??
            0;
        final cur = await tx.query('objects', columns: ['conflict'], where: 'entity = ? AND ws = ? AND id = ?', whereArgs: [entity, ws, id]);
        final inConflict = cur.isNotEmpty && cur.first['conflict'] != null;
        if (c['op'] == 'delete') {
          if (busy == 0 && !inConflict) {
            await tx.delete('objects', where: 'entity = ? AND ws = ? AND id = ?', whereArgs: [entity, ws, id]);
          }
          continue;
        }
        final data = Map<String, dynamic>.from(c['data'] as Map);
        if (inConflict) {
          // Обновляем копию сервера, наша версия остаётся
          await tx.update('objects', {'conflict': jsonEncode(data)}, where: 'entity = ? AND ws = ? AND id = ?', whereArgs: [entity, ws, id]);
        } else if (busy == 0) {
          await _put(tx, entity, ws, id, c['version'] as int, data);
        }
      }
      if (cursorKey != null && cursor != null) await setMeta(cursorKey, '$cursor', tx);
    });
  }

  /// Удалить данные пространств, из которых пользователя исключили
  Future<void> pruneWorkspaces(Set<String> keep) async {
    final ph = keep.isEmpty ? "''" : List.filled(keep.length, '?').join(',');
    await db.delete('objects', where: "ws <> '' AND ws NOT IN ($ph)", whereArgs: keep.toList());
    await db.delete('outbox', where: "ws <> '' AND ws NOT IN ($ph)", whereArgs: keep.toList());
  }

  Future<void> wipe() async {
    await db.delete('objects');
    await db.delete('outbox');
    await db.delete('meta');
  }

  static Future<void> _put(DatabaseExecutor tx, String entity, String ws, String id, int version, Map<String, dynamic> data) {
    final clean = Map<String, dynamic>.from(data)..remove('version')..remove('updatedAt');
    return tx.insert(
      'objects',
      {
        'entity': entity,
        'ws': ws,
        'id': id,
        'version': version,
        'data': jsonEncode(clean),
        'conflict': null,
        'error': null,
        'updated_at': DateTime.now().millisecondsSinceEpoch,
      },
      conflictAlgorithm: ConflictAlgorithm.replace,
    );
  }
}
