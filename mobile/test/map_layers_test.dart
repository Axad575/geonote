import 'package:flutter_test/flutter_test.dart';
import 'package:geonote/local_db.dart';
import 'package:geonote/map_layers.dart';

Obj obj(String entity, String id, Map<String, dynamic> data) => Obj(entity: entity, ws: '', id: id, version: 1, data: data);

void main() {
  test('слои проекта и личные карты', () {
    final layers = [
      obj('layer', 'L1', {'name': 'Канавы', 'format': 'geojson', 'project': 'p1', 'data': {'type': 'FeatureCollection', 'features': []}}),
      obj('layer', 'L2', {'name': 'Чужой проект', 'format': 'kml', 'project': 'p2', 'data': {'type': 'FeatureCollection', 'features': []}}),
      obj('layer', 'L3', {'name': 'Моя XYZ', 'format': 'xyz', 'scope': 'personal', 'author': 'me@x.uz', 'url': 'https://t/{z}/{x}/{y}.png'}),
      obj('layer', 'L4', {'name': 'Чужая XYZ', 'format': 'xyz', 'scope': 'personal', 'author': 'other@x.uz', 'url': 'https://t/{z}/{x}/{y}.png'}),
    ];
    final mine = layersOf(layers, 'p1', 'me@x.uz').map((l) => l.id).toList();
    expect(mine, ['L1', 'L3']);
  });

  test('векторы и растр', () {
    final l = MapLayer(obj('layer', 'L1', {
      'format': 'shp',
      'color': '#2f6fdb',
      'opacity': 80,
      'data': {
        'type': 'FeatureCollection',
        'features': [
          {'type': 'Feature', 'geometry': {'type': 'Point', 'coordinates': [69.2, 41.3]}},
          {'type': 'Feature', 'geometry': {'type': 'LineString', 'coordinates': [[69.2, 41.3], [69.21, 41.31]]}},
          {'type': 'Feature', 'geometry': {'type': 'MultiPolygon', 'coordinates': [[[[69, 41], [69.1, 41], [69.1, 41.1], [69, 41]]]]}},
        ],
      },
    }));
    final s = l.shapes();
    expect([s.points.length, s.lines.length, s.polygons.length], [1, 1, 1]);
    expect(s.points.first.latitude, 41.3);
    expect(l.opacity, .8);
    final r = MapLayer(obj('layer', 'L2', {'format': 'tif', 'image': 'map-1', 'bounds': [[41.2, 69.1], [41.4, 69.3]]}));
    expect(r.isRaster, isTrue);
    expect(r.bounds!.ne.longitude, 69.3);
  });

  test('профили: подписи, прогресс, ближайший и следующий пикет', () {
    final p = obj('project', 'p1', {
      'profiles': {
        'azimuth': 0,
        'spacing': 100,
        'step': 20,
        'lines': [
          {'no': 2, 'line': [[41.0, 69.0], [41.001, 69.0]], 'm': 111, 'points': [[41.0, 69.0], [41.00018, 69.0]]},
          {'no': 1, 'line': [[41.0, 69.001], [41.001, 69.001]], 'm': 111, 'points': [[41.0, 69.001], [41.00018, 69.001]]},
        ],
      },
    });
    final pr = Profiles.of(p)!;
    expect(pr.total, 4);
    expect(pr.label(1, 1), 'П-1 · ПК 1 · 20 м');
    final done = pr.done([
      {'profileNo': 1, 'picket': 0},
      {'profileNo': 9, 'picket': 0}, // нет такого профиля — не считается
    ]);
    expect(done, {'1:0'});
    expect(pr.next(done), (no: 1, k: 1));
    final n = pr.nearest(41.00018, 69.0);
    expect([n!.no, n.k], [2, 1]);
    expect(n.d, lessThan(1));
    expect(pr.nearM, 25);
  });
}
