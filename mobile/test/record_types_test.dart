import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:geonote/local_db.dart';
import 'package:geonote/record_types.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

Obj rec(String id, Map<String, dynamic> d) => Obj(entity: 'record', ws: 'w1', id: id, version: 0, data: d);

void main() {
  test('среднее по Фишеру — как на сайте', () {
    final s = meanOrientation([
      {'az': 40, 'dip': 30},
      {'az': 50, 'dip': 34},
    ], false)!;
    expect(s.n, 2);
    expect(s.az, closeTo(45, 1));
    expect(s.dip, closeTo(32, 1));
    expect(s.k, isNotNull);
    expect(pad3(trueAz(358, 5)!), '003');
    expect(needsTrueAz({'azRef': 'magnetic', 'declination': 5.2}), isTrue);
    expect(needsTrueAz({'azRef': 'true', 'declination': 5.2}), isFalse);
  });

  test('интервалы скважины: проверка, глубина, сводка', () {
    expect(badInterval([{'from': 0, 'to': 2}, {'from': 2, 'to': 5}]), -1);
    expect(badInterval([{'from': 0, 'to': 3}, {'from': 2, 'to': 5}]), 1);
    expect(badInterval([{'from': 4, 'to': 2}]), 0);
    final r = {
      'intervals': [
        {'from': 2, 'to': 6, 'rock': 'суглинок', 'recovery': 50},
        {'from': 0, 'to': 2, 'rock': 'лёсс', 'recovery': 100},
      ]
    };
    expect(wellDepth(r), 6);
    expect(meanRecovery(r), 67);
    expect(intervalsSummary(sortedIntervals(r)), 'лёсс · суглинок');
  });

  test('маршрут: точки по номерам, следующий номер, длина', () {
    final list = [
      rec('GN-0001', {'type': 'route', 'project': 'p1', 'routeNo': 'М-7'}),
      rec('GN-0003', {'type': 'outcrop', 'routeId': 'GN-0001', 'routePoint': 2, 'date': '2026-12-16T10:00'}),
      rec('GN-0002', {'type': 'outcrop', 'routeId': 'GN-0001', 'routePoint': 1, 'date': '2026-12-16T09:00'}),
    ];
    expect(routePoints(list, 'GN-0001').map((x) => x.id), ['GN-0002', 'GN-0003']);
    expect(nextPointNo(list, 'GN-0001'), 3);
    expect(nextRouteNo(list, 'p1'), 'М-8');
    final line = [
      [41.0, 69.0],
      [41.01, 69.0],
    ];
    expect(kmOf(line), closeTo(1.112, 0.002));
    expect(thinLine(List.generate(5000, (i) => [41.0 + i / 1e5, 69.0])).length, 2000);
  });

  test('сервер переименовал маршрут — точки и запись трека смотрят на новый номер', () async {
    sqfliteFfiInit();
    final db = await LocalDb.open(inMemoryDatabasePath, factory: databaseFactoryFfi);
    await db.saveLocal('record', 'w1', 'GN-0005', {'type': 'route', 'project': 'p1'}, opId: 'a');
    await db.saveLocal('record', 'w1', 'GN-0006', {'type': 'outcrop', 'project': 'p1', 'routeId': 'GN-0005', 'routePoint': 1}, opId: 'b');
    await db.setMeta('tracking', jsonEncode({'ws': 'w1', 'id': 'GN-0005'}));
    final batch = await db.takeBatch(10);
    final routeOp = batch.firstWhere((o) => o.id == 'GN-0005');
    await db.applyOk(routeOp, {'id': 'GN-0009', 'version': 1});
    final point = await db.get('record', 'w1', 'GN-0006');
    expect(point!.data['routeId'], 'GN-0009');
    expect(jsonDecode((await db.getMeta('tracking'))!)['id'], 'GN-0009');
    expect(await db.get('record', 'w1', 'GN-0009'), isNotNull);
  });
}
