import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import 'package:sqflite/sqflite.dart' show ConflictAlgorithm;

import 'api.dart';
import 'local_db.dart';

/// Файлы записей на телефоне: фото и зарисовки. Так же, как на сайте (lib/file-store.js):
/// в записи хранится только id файла, сам файл — на сервере в /v1/files/:id,
/// виден участникам пространства. На телефоне — копия в папке приложения.
class FileStore {
  FileStore(this.db, this.api);
  final LocalDb db;
  final Api api;

  Directory? _dir;

  /// Папка для файлов (в тестах — временная)
  void useDir(Directory d) => _dir = d..createSync(recursive: true);
  final Map<String, Future<File?>> _loading = {};

  Future<Directory> get dir async {
    if (_dir != null) return _dir!;
    final base = await getApplicationDocumentsDirectory();
    _dir = Directory(p.join(base.path, 'files'));
    await _dir!.create(recursive: true);
    return _dir!;
  }

  Future<File> _file(String id) async => File(p.join((await dir).path, id));

  static int _seq = 0;

  /// id как на сайте: ph-… для фото, sk-… для зарисовок
  static String newId(String prefix) => '$prefix-${DateTime.now().millisecondsSinceEpoch.toRadixString(36)}${(_seq++).toRadixString(36)}';

  /// Сохранить у себя и поставить в очередь на отправку
  Future<void> put(String ws, String id, Uint8List bytes, {required String mime, String name = ''}) async {
    await (await _file(id)).writeAsBytes(bytes, flush: true);
    await db.db.insert('files', {
      'id': id,
      'ws': ws,
      'name': name,
      'mime': mime,
      'size': bytes.length,
      'uploaded': 0,
      'created_at': DateTime.now().millisecondsSinceEpoch,
    }, conflictAlgorithm: ConflictAlgorithm.replace);
  }

  Future<void> putJson(String ws, String id, Object json) =>
      put(ws, id, Uint8List.fromList(utf8.encode(jsonEncode(json))), mime: 'application/json', name: '$id.json');

  /// Локальная копия файла; если её нет — скачать с сервера (null — нет связи или нет доступа)
  Future<File?> local(String id) {
    return _loading.putIfAbsent(id, () async {
      final f = await _file(id);
      if (await f.exists() && await f.length() > 0) return f;
      try {
        final bytes = await api.downloadFile(id);
        await f.writeAsBytes(bytes, flush: true);
        return f;
      } catch (_) {
        return null;
      } finally {
        // Неудачную попытку можно повторить позже
        if (!await f.exists()) _loading.remove(id);
      }
    });
  }

  Future<Map<String, dynamic>?> readJson(String id) async {
    final f = await local(id);
    if (f == null) return null;
    try {
      return jsonDecode(await f.readAsString()) as Map<String, dynamic>;
    } catch (_) {
      return null;
    }
  }

  Future<int> pendingCount() async =>
      (await db.db.rawQuery('SELECT count(*) AS n FROM files WHERE uploaded = 0')).first['n'] as int? ?? 0;

  /// Отправить неотправленные файлы. Нет связи — ApiException(offline) наверх; отказ по
  /// одному файлу (нет прав) не мешает остальным.
  Future<void> upload() async {
    final rows = await db.db.query('files', where: 'uploaded = 0', orderBy: 'created_at');
    for (final r in rows) {
      final id = r['id'] as String;
      final f = await _file(id);
      if (!await f.exists()) {
        await db.db.delete('files', where: 'id = ?', whereArgs: [id]);
        continue;
      }
      try {
        await api.uploadFile(id, await f.readAsBytes(), workspace: r['ws'] as String, mime: r['mime'] as String, name: r['name'] as String);
        await db.db.update('files', {'uploaded': 1}, where: 'id = ?', whereArgs: [id]);
      } on ApiException catch (e) {
        if (e.offline || e.unauthorized) rethrow;
      }
    }
  }
}

