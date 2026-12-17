import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:uuid/uuid.dart';
import 'i18n.dart';

import 'api.dart';
import 'files.dart';
import 'local_db.dart';

enum SyncState { idle, syncing, offline, error }

/// Синхронизация с сервером: сначала отправляем очередь, потом забираем изменения.
/// Запуски не накладываются: если просили ещё раз во время работы — пройдём второй круг.
class SyncEngine extends ChangeNotifier {
  SyncEngine(this.db, this.api) : files = FileStore(db, api);

  final LocalDb db;
  final Api api;
  final FileStore files;
  static const _uuid = Uuid();

  SyncState state = SyncState.idle;
  String? lastError;
  DateTime? lastSync;
  int pending = 0;
  List<Map<String, dynamic>> workspaces = [];

  /// Вызывается, если сервер ответил 401 (сессия истекла)
  VoidCallback? onUnauthorized;

  bool _running = false;
  bool _again = false;
  Timer? _debounce;

  String newOpId() => _uuid.v4();

  Future<String> clientId() async {
    var id = await db.getMeta('client_id');
    if (id == null) {
      id = _uuid.v4();
      await db.setMeta('client_id', id);
    }
    return id;
  }

  Future<void> load() async {
    final ws = await db.getMeta('workspaces');
    workspaces = ws == null ? [] : (jsonDecode(ws) as List).cast<Map<String, dynamic>>();
    final last = await db.getMeta('last_sync');
    lastSync = last == null ? null : DateTime.tryParse(last);
    pending = await db.pendingCount();
    notifyListeners();
  }

  /// Локальная правка: синхронизируем через пару секунд, чтобы серия правок ушла одним пакетом
  void soon() {
    _debounce?.cancel();
    _debounce = Timer(const Duration(seconds: 2), run);
    db.pendingCount().then((n) {
      pending = n;
      notifyListeners();
    });
  }

  Future<void> run() async {
    if (_running) {
      _again = true;
      return;
    }
    _running = true;
    state = SyncState.syncing;
    notifyListeners();
    try {
      do {
        _again = false;
        // Сначала файлы: записи ссылаются на них, сайт должен суметь их открыть
        await files.upload();
        await _push();
        await _pull();
      } while (_again);
      state = SyncState.idle;
      lastError = null;
      lastSync = DateTime.now();
      await db.setMeta('last_sync', lastSync!.toIso8601String());
    } on ApiException catch (e) {
      await db.releaseBatch();
      if (e.unauthorized) {
        state = SyncState.error;
        lastError = t('Сессия истекла — войдите снова');
        onUnauthorized?.call();
      } else if (e.offline) {
        state = SyncState.offline;
        lastError = null;
      } else {
        state = SyncState.error;
        lastError = t('Сервер: {x}', {'x': e.code});
      }
    } catch (e) {
      await db.releaseBatch();
      state = SyncState.error;
      lastError = '$e';
    } finally {
      _running = false;
      pending = await db.pendingCount();
      notifyListeners();
    }
  }

  Future<void> _push() async {
    final cid = await clientId();
    while (true) {
      final batch = await db.takeBatch(50);
      if (batch.isEmpty) return;
      final results = await api.push(cid, batch.map((o) => o.toJson()).toList());
      for (var i = 0; i < batch.length; i++) {
        final op = batch[i];
        final r = i < results.length ? results[i] : null;
        switch (r?['status']) {
          case 'ok':
            await db.applyOk(op, r!);
          case 'conflict':
            await db.applyConflict(op, Map<String, dynamic>.from(r!['current'] as Map));
          case 'error':
            await db.applyError(op, r!['error'] as String? ?? 'error');
        }
      }
      await db.releaseBatch();
      notifyListeners();
    }
  }

  Future<void> _pull() async {
    final known = workspaces.map((w) => w['id'] as String).toSet();
    var cursor = int.tryParse(await db.getMeta('cursor') ?? '') ?? 0;
    final first = cursor == 0;
    List<Map<String, dynamic>> latestWs = workspaces;
    while (true) {
      final res = await api.changes(cursor);
      latestWs = (res['workspaces'] as List).cast<Map<String, dynamic>>();
      cursor = res['cursor'] as int;
      await db.applyChanges((res['changes'] as List).cast<Map<String, dynamic>>(), cursorKey: 'cursor', cursor: cursor);
      notifyListeners();
      if (res['more'] != true) break;
    }

    // Новое пространство (приняли приглашение): его прошлые изменения старше курсора — заберём целиком
    if (!first) {
      for (final w in latestWs) {
        final id = w['id'] as String;
        if (known.contains(id)) continue;
        var since = 0;
        while (true) {
          final res = await api.changes(since, workspace: id);
          since = res['cursor'] as int;
          await db.applyChanges((res['changes'] as List).cast<Map<String, dynamic>>());
          if (res['more'] != true) break;
        }
      }
    }

    await db.pruneWorkspaces(latestWs.map((w) => w['id'] as String).toSet());
    workspaces = latestWs;
    await db.setMeta('workspaces', jsonEncode(latestWs));
  }
}
