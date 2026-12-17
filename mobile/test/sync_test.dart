// Сквозная проверка синхронизации: два «телефона» с отдельными базами и настоящий сервер.
// Нужен запущенный server/ (npm run db:local, затем npm run dev):
//   GN_TEST_API=http://localhost:4000 flutter test test/sync_test.dart
// Без GN_TEST_API тест пропускается. Создаёт тестовых пользователей — не запускать на боевом сервере.
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:geonote/api.dart';
import 'package:geonote/local_db.dart';
import 'package:geonote/sync.dart';
import 'package:http/http.dart' as http;
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

final base = Platform.environment['GN_TEST_API'];

/// Клиент, который «теряет» ответ на первую отправку: запрос дошёл, ответа нет
class LossyClient extends http.BaseClient {
  final _inner = http.Client();
  bool dropNextPush = false;

  @override
  Future<http.StreamedResponse> send(http.BaseRequest request) async {
    final res = await _inner.send(request);
    if (dropNextPush && request.url.path.endsWith('/sync/push')) {
      dropNextPush = false;
      await res.stream.drain<void>();
      throw const SocketException('связь пропала');
    }
    return res;
  }
}

Future<Map<String, dynamic>> raw(String method, String path, {String? token, Object? body}) async {
  final req = http.Request(method, Uri.parse('$base/v1$path'));
  if (token != null) req.headers['authorization'] = 'Bearer $token';
  if (body != null) {
    req.headers['content-type'] = 'application/json';
    req.body = jsonEncode(body);
  }
  final res = await http.Response.fromStream(await req.send());
  return res.body.isEmpty ? {} : jsonDecode(res.body) as Map<String, dynamic>;
}

class Phone {
  Phone._(this.db, this.api, this.sync, this.net);
  final LocalDb db;
  final Api api;
  final SyncEngine sync;
  final LossyClient net;

  static Future<Phone> create(String token) async {
    // У каждого «телефона» своя база (две ':memory:' sqflite отдал бы одним экземпляром)
    final dir = await Directory.systemTemp.createTemp('geonote-test-');
    final db = await LocalDb.open('${dir.path}/phone.db', factory: databaseFactoryFfiNoIsolate);
    final net = LossyClient();
    final api = Api(base: base, client: net)..token = token;
    final sync = SyncEngine(db, api)..files.useDir(Directory('${dir.path}/files'));
    return Phone._(db, api, sync, net);
  }

  Future<List<Obj>> records(String ws) => db.list('record', where: 'o.ws = ?', args: [ws]);
}

void main() {
  sqfliteFfiInit();

  test('два телефона синхронизируются через сервер', () async {
    final tag = DateTime.now().millisecondsSinceEpoch.toRadixString(36);
    final a = await raw('POST', '/auth/register', body: {'email': 'ma-$tag@test.local', 'password': 'test1234', 'name': 'А'});
    final b = await raw('POST', '/auth/register', body: {'email': 'mb-$tag@test.local', 'password': 'test1234', 'name': 'Б'});
    final ta = a['token'] as String, tb = b['token'] as String;
    final ws = 'mob-$tag', pid = 'mp-$tag';
    await raw('POST', '/workspaces', token: ta, body: {'id': ws, 'name': 'Партия', 'invites': ['mb-$tag@test.local']});
    await raw('POST', '/invitations/$ws/accept', token: tb);
    await raw('PUT', '/projects/$pid', token: ta, body: {'workspace': ws, 'name': 'Проект с сайта'});

    final pa = await Phone.create(ta), pb = await Phone.create(tb);

    // 1. Проект с сайта приходит на телефон
    await pa.sync.run();
    expect(pa.sync.state, SyncState.idle, reason: pa.sync.lastError);
    final projects = await pa.db.list('project', where: 'o.ws = ?', args: [ws]);
    expect(projects.single.data['name'], 'Проект с сайта');
    expect(pa.sync.workspaces.any((w) => w['id'] == ws), isTrue);

    // 2. Запись с телефона А доходит до Б
    final id1 = await pa.db.nextRecordId(ws);
    expect(id1, 'GN-0001');
    await pa.db.saveLocal('record', ws, id1, {'project': pid, 'type': 'outcrop', 'rock': 'гранит'}, opId: pa.sync.newOpId());
    await pa.db.saveLocal('record', ws, id1, {'project': pid, 'type': 'outcrop', 'rock': 'гранит розовый'}, opId: pa.sync.newOpId());
    expect(await pa.db.pendingCount(), 1);
    await pa.sync.run();
    expect(await pa.db.pendingCount(), 0);
    expect((await pa.db.get('record', ws, id1))!.version, 1, reason: 'две правки до отправки ушли одной операцией');
    await pb.sync.run();
    expect((await pb.db.get('record', ws, id1))!.data['rock'], 'гранит розовый');

    // 3. Обе стороны правят офлайн: А успевает первым, у Б — конфликт
    await pa.db.saveLocal('record', ws, id1, {'project': pid, 'type': 'outcrop', 'rock': 'версия А'}, opId: pa.sync.newOpId());
    await pb.db.saveLocal('record', ws, id1, {'project': pid, 'type': 'outcrop', 'rock': 'версия Б'}, opId: pb.sync.newOpId());
    await pa.sync.run();
    await pb.sync.run();
    var rb = (await pb.db.get('record', ws, id1))!;
    expect(rb.data['rock'], 'версия Б', reason: 'своя правка не теряется');
    expect(rb.conflict?['rock'], 'версия А');
    await pb.db.keepMine(rb, opId: pb.sync.newOpId());
    await pb.sync.run();
    await pa.sync.run();
    expect((await pa.db.get('record', ws, id1))!.data['rock'], 'версия Б');
    rb = (await pb.db.get('record', ws, id1))!;
    expect(rb.conflict, isNull);

    // 4. Оба создают GN-0002 офлайн: у второго номер меняется на GN-0003
    expect(await pa.db.nextRecordId(ws), 'GN-0002');
    expect(await pb.db.nextRecordId(ws), 'GN-0002');
    await pa.db.saveLocal('record', ws, 'GN-0002', {'project': pid, 'type': 'sample', 'rock': 'от А'}, opId: pa.sync.newOpId());
    await pb.db.saveLocal('record', ws, 'GN-0002', {'project': pid, 'type': 'sample', 'rock': 'от Б'}, opId: pb.sync.newOpId());
    await pa.sync.run();
    await pb.sync.run();
    expect((await pb.db.get('record', ws, 'GN-0003'))?.data['rock'], 'от Б');
    expect((await pb.db.get('record', ws, 'GN-0002'))?.data['rock'], 'от А');
    await pa.sync.run();
    expect((await pa.records(ws)).length, 3);

    // 5. Ответ на отправку потерялся — повтор не создаёт дубль
    await pa.db.saveLocal('record', ws, 'GN-0004', {'project': pid, 'type': 'outcrop'}, opId: pa.sync.newOpId());
    pa.net.dropNextPush = true;
    await pa.sync.run();
    expect(pa.sync.state, SyncState.offline);
    expect(await pa.db.pendingCount(), 1);
    await pa.sync.run();
    expect(await pa.db.pendingCount(), 0);
    await pb.sync.run();
    expect((await pb.records(ws)).length, 4, reason: 'на сервере ровно одна GN-0004');

    // 6. Удаление доходит до другого телефона
    await pa.db.deleteLocal('record', ws, 'GN-0003', opId: pa.sync.newOpId(), data: {'project': pid});
    await pa.sync.run();
    await pb.sync.run();
    expect(await pb.db.get('record', ws, 'GN-0003'), isNull);

    // 7. Фото: А снимает, файл уходит на сервер вместе с записью, Б его скачивает
    final photo = Uint8List.fromList(List.generate(5000, (i) => i % 251));
    await pa.sync.files.put(ws, 'ph-test-$tag', photo, mime: 'image/jpeg', name: 'outcrop.jpg');
    await pa.db.saveLocal('record', ws, 'GN-0001', {
      'project': pid, 'type': 'outcrop', 'rock': 'версия Б',
      'photos': [{'id': 'p1', 'caption': 'общий вид', 'file': 'ph-test-$tag', 'name': 'outcrop.jpg', 'size': photo.length, 'type': 'image/jpeg'}],
    }, opId: pa.sync.newOpId());
    await pa.sync.run();
    expect(await pa.sync.files.pendingCount(), 0, reason: 'файл отправлен');
    await pb.sync.run();
    final rec = (await pb.db.get('record', ws, 'GN-0001'))!;
    final fileId = ((rec.data['photos'] as List).first as Map)['file'] as String;
    final local = await pb.sync.files.local(fileId);
    expect(local, isNotNull);
    expect(await local!.readAsBytes(), photo);

    // 8. Б исключили из партии — её данные исчезают с телефона Б
    await raw('DELETE', '/workspaces/$ws/members/${Uri.encodeComponent('mb-$tag@test.local')}', token: ta);
    await pb.sync.run();
    expect(await pb.records(ws), isEmpty);
    expect(pb.sync.workspaces.any((w) => w['id'] == ws), isFalse);
  }, skip: base == null ? 'нужен GN_TEST_API (локальный сервер)' : null, timeout: const Timeout(Duration(minutes: 2)));
}
