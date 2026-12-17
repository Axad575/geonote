import 'dart:math' as math;

import 'package:latlong2/latlong.dart';
import 'package:material_ui/material_ui.dart' show Color;

import 'i18n.dart';
import 'local_db.dart';

// Слои карты с сайта и профили опробования проекта — как на сайте
// (lib/map-layers-store.js, lib/profiles.js). Приложение их только показывает:
// импорт файлов и построение профилей — на сайте.
//
// Слой (entity "layer", приходит через /sync): { name, format, project, scope, author,
//   color, weight, opacity, visible, labelField,
//   data: FeatureCollection — векторные (geojson, kml, kmz, gpx, csv, xlsx, shp, dxf);
//   format "tif": image (id файла в /files), bounds [[s, w], [n, e]] — растр в Web Mercator;
//   format "xyz": url — своя подложка по ссылке; scope "personal" — только автору, во всех проектах }

Color hexColor(Object? v, [Color fallback = const Color(0xFFCF222E)]) {
  final s = '${v ?? ''}'.replaceFirst('#', '');
  final n = int.tryParse(s.length == 6 ? 'FF$s' : s, radix: 16);
  return n == null ? fallback : Color(n);
}

/// Векторные объекты слоя, разложенные по видам геометрии
class LayerShapes {
  final points = <LatLng>[];
  final lines = <List<LatLng>>[];
  final polygons = <List<List<LatLng>>>[]; // внешнее кольцо + дыры
}

class MapLayer {
  MapLayer(this.obj);
  final Obj obj;

  Map<String, dynamic> get d => obj.data;
  String get id => obj.id;
  String get name => '${d['name'] ?? obj.id}';
  String get format => '${d['format'] ?? ''}';
  bool get isXyz => format == 'xyz';
  bool get isRaster => format == 'tif' && d['image'] is String && bounds != null;
  bool get isVector => d['data'] is Map;
  bool get personal => d['scope'] == 'personal';
  String? get project => d['project'] as String?;
  String? get url => d['url'] as String?;
  String? get image => d['image'] as String?;
  Color get color => hexColor(d['color']);
  double get weight => (d['weight'] as num?)?.toDouble() ?? 3;
  double get opacity => ((d['opacity'] as num?)?.toDouble() ?? 100).clamp(10, 100) / 100;

  /// Видимость по умолчанию — как на сайте (поле visible)
  bool get visibleByDefault => d['visible'] != false;

  /// [[s, w], [n, e]]
  ({LatLng sw, LatLng ne})? get bounds {
    final b = d['bounds'];
    if (b is! List || b.length != 2) return null;
    final s = b[0], n = b[1];
    if (s is! List || n is! List || s.length < 2 || n.length < 2) return null;
    return (sw: LatLng((s[0] as num).toDouble(), (s[1] as num).toDouble()), ne: LatLng((n[0] as num).toDouble(), (n[1] as num).toDouble()));
  }

  /// Подпись в списке: «12 точек», «растр», «своя карта»
  String summary() {
    if (isXyz) return t('своя карта по ссылке');
    if (format == 'tif') return t('растр');
    final s = shapes();
    final parts = [
      if (s.points.isNotEmpty) plural(s.points.length, 'точка', 'точки', 'точек'),
      if (s.lines.isNotEmpty) plural(s.lines.length, 'линия', 'линии', 'линий'),
      if (s.polygons.isNotEmpty) plural(s.polygons.length, 'полигон', 'полигона', 'полигонов'),
    ];
    return parts.isEmpty ? t('нет объектов') : parts.join(' · ');
  }

  LayerShapes? _shapes;
  LayerShapes shapes() => _shapes ??= _parse(d['data']);

  static LatLng? _ll(Object? c) =>
      c is List && c.length >= 2 && c[0] is num && c[1] is num ? LatLng((c[1] as num).toDouble(), (c[0] as num).toDouble()) : null;
  static List<LatLng> _line(Object? c) => c is List ? [for (final p in c) ?_ll(p)] : const [];

  static LayerShapes _parse(Object? fc) {
    final out = LayerShapes();
    void geom(Object? g) {
      if (g is! Map) return;
      final c = g['coordinates'];
      switch (g['type']) {
        case 'Point':
          final p = _ll(c);
          if (p != null) out.points.add(p);
        case 'MultiPoint':
          if (c is List) out.points.addAll([for (final p in c) ?_ll(p)]);
        case 'LineString':
          final l = _line(c);
          if (l.length >= 2) out.lines.add(l);
        case 'MultiLineString':
          if (c is List) out.lines.addAll([for (final l in c) _line(l)].where((l) => l.length >= 2));
        case 'Polygon':
          if (c is List && c.isNotEmpty) out.polygons.add([for (final r in c) _line(r)]);
        case 'MultiPolygon':
          if (c is List) out.polygons.addAll([for (final p in c) if (p is List && p.isNotEmpty) [for (final r in p) _line(r)]]);
        case 'GeometryCollection':
          for (final x in (g['geometries'] as List?) ?? const []) {
            geom(x);
          }
      }
    }

    if (fc is Map) {
      for (final f in (fc['features'] as List?) ?? const []) {
        if (f is Map) geom(f['geometry']);
      }
    }
    return out;
  }

  /// Все вершины слоя — для «показать слой»
  List<LatLng> extent() {
    final b = bounds;
    if (b != null) return [b.sw, b.ne];
    final s = shapes();
    return [...s.points, for (final l in s.lines) ...l, for (final p in s.polygons) ...p.first];
  }
}

/// Слои проекта на этом телефоне: проектные (у проекта id) и мои личные карты.
/// email — мой адрес (у личных карт в поле author — email владельца).
List<MapLayer> layersOf(List<Obj> layers, String? projectId, String? email) => [
      for (final o in layers)
        if ((o.data['scope'] == 'personal' && (email == null || '${o.data['author'] ?? ''}'.toLowerCase() == email)) ||
            (projectId != null && o.data['project'] == projectId))
          MapLayer(o),
    ];

// ---------- Профили опробования ----------

const profileColor = Color(0xFF0969DA);
const pickedColor = Color(0xFF1E9650);

class ProfileLine {
  ProfileLine(this.no, this.line, this.m, this.points);
  final int no;
  final List<LatLng> line;
  final num m;
  final List<LatLng> points; // пикеты: points[k] — в k·step м от начала
}

class Profiles {
  Profiles(this.azimuth, this.spacing, this.step, this.lines);
  final num azimuth, spacing, step;
  final List<ProfileLine> lines;

  static Profiles? of(Obj? project) {
    final p = project?.data['profiles'];
    if (p is! Map || p['lines'] is! List) return null;
    LatLng? ll(Object? c) => c is List && c.length >= 2 ? LatLng((c[0] as num).toDouble(), (c[1] as num).toDouble()) : null;
    final lines = <ProfileLine>[
      for (final l in p['lines'] as List)
        if (l is Map && l['no'] is num)
          ProfileLine(
            (l['no'] as num).toInt(),
            [for (final c in (l['line'] as List?) ?? const []) ?ll(c)],
            (l['m'] as num?) ?? 0,
            [for (final c in (l['points'] as List?) ?? const []) ?ll(c)],
          ),
    ];
    if (lines.isEmpty) return null;
    return Profiles((p['azimuth'] as num?) ?? 0, (p['spacing'] as num?) ?? 0, (p['step'] as num?) ?? 0, lines);
  }

  ProfileLine? find(int? no) => no == null ? null : lines.where((l) => l.no == no).firstOrNull;
  LatLng? picket(int? no, int? k) {
    final l = find(no);
    return l == null || k == null || k < 0 || k >= l.points.length ? null : l.points[k];
  }

  int get total => lines.fold(0, (s, l) => s + l.points.length);

  /// «П-3» или «П-3 · ПК 12 · 240 м»
  String label(int no, [int? k]) {
    final name = t('П-{n}', {'n': no});
    return k == null ? name : '$name · ${t('ПК {k} · {m} м', {'k': k, 'm': fmtM(k * step)})}';
  }

  /// Порог «точка на пикете»: не дальше max(25 м, step/2)
  double get nearM => math.max(25, step / 2).toDouble();

  /// Отобранные пикеты: ключи "no:k" (у записей проекта profileNo и picket)
  Set<String> done(Iterable<Map<String, dynamic>> records) => {
        for (final r in records)
          if (r['profileNo'] is num && r['picket'] is num && picket((r['profileNo'] as num).toInt(), (r['picket'] as num).toInt()) != null)
            '${(r['profileNo'] as num).toInt()}:${(r['picket'] as num).toInt()}',
      };

  /// Первый свободный пикет: профили по номеру, пикеты по порядку
  ({int no, int k})? next(Set<String> done) {
    final sorted = [...lines]..sort((a, b) => a.no.compareTo(b.no));
    for (final l in sorted) {
      for (var k = 0; k < l.points.length; k++) {
        if (!done.contains('${l.no}:$k')) return (no: l.no, k: k);
      }
    }
    return null;
  }

  /// Ближайший пикет к точке
  ({int no, int k, double d})? nearest(double lat, double lon) {
    ({int no, int k, double d})? best;
    for (final l in lines) {
      for (var k = 0; k < l.points.length; k++) {
        final d = planarM(l.points[k], lat, lon);
        if (best == null || d < best.d) best = (no: l.no, k: k, d: d);
      }
    }
    return best;
  }

  double? distanceTo(int? no, int? k, double lat, double lon) {
    final p = picket(no, k);
    return p == null ? null : planarM(p, lat, lon);
  }
}

String fmtM(num v) => v == v.roundToDouble() ? '${v.round()}' : v.toStringAsFixed(1);

/// Расстояние как на сайте (lib/profiles.js): плоская формула, kx = 111320·cos φ, ky = 110574
double planarM(LatLng a, double lat, double lon) {
  final kx = 111320 * math.cos((a.latitude + lat) / 2 * math.pi / 180);
  const ky = 110574.0;
  final dx = (lon - a.longitude) * kx;
  final dy = (lat - a.latitude) * ky;
  return math.sqrt(dx * dx + dy * dy);
}
