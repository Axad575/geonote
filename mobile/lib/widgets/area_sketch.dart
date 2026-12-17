import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import '../local_db.dart';
import '../theme.dart';

/// Точка записи на схеме
class SketchPoint {
  SketchPoint(this.record, this.lat, this.lon, this.color, {this.az});
  final Obj record;
  final double lat, lon;
  final Color color;
  final double? az; // азимут падения — рисуем штрих простирания, как на картах сайта

  static List<SketchPoint> of(List<Obj> records) {
    final out = <SketchPoint>[];
    for (final r in records) {
      final c = r.data['coords'];
      if (c is! Map || c['lat'] is! num || c['lon'] is! num) continue;
      final ms = (r.data['measurements'] as List?) ?? [];
      final planar = ms.cast<Map>().where((m) => m['el'] != 'L' && m['az'] is num).firstOrNull;
      out.add(SketchPoint(r, (c['lat'] as num).toDouble(), (c['lon'] as num).toDouble(), typeColor(r.data['type'] as String?),
          az: r.data['type'] == 'attitude' ? (planar?['az'] as num?)?.toDouble() : null));
    }
    return out;
  }
}

/// Контуры района (кольца [lon, lat]) из project.area.geometry
List<List<Offset>> areaRings(Obj? project) {
  final g = (project?.data['area'] as Map?)?['geometry'];
  if (g is! Map) return [];
  List<Offset> ring(Object r) => (r as List).map((p) => Offset(((p as List)[0] as num).toDouble(), (p[1] as num).toDouble())).toList();
  if (g['type'] == 'Polygon') return [(g['coordinates'] as List).first as Object].map(ring).toList();
  if (g['type'] == 'MultiPolygon') return (g['coordinates'] as List).map((p) => ring((p as List).first as Object)).toList();
  return [];
}

/// Схема без подложки: район работ пунктиром и точки записей. Работает без сети.
class AreaSketch extends StatelessWidget {
  const AreaSketch({super.key, this.project, this.points = const [], this.onTapPoint, this.selected, this.me, this.dense = false});
  final Obj? project;
  final List<SketchPoint> points;
  final ValueChanged<SketchPoint>? onTapPoint;
  final SketchPoint? selected;
  final Offset? me; // (lon, lat) — где я
  final bool dense; // миниатюра в карточке проекта

  @override
  Widget build(BuildContext context) {
    final g = Gn.of(context);
    final rings = areaRings(project);
    return LayoutBuilder(builder: (context, box) {
      final size = Size(box.maxWidth, box.maxHeight);
      final proj = _Projection.fit(size, [for (final r in rings) ...r, for (final p in points) Offset(p.lon, p.lat), ?me], dense ? 6 : 28);
      return GestureDetector(
        onTapUp: onTapPoint == null
            ? null
            : (d) {
                SketchPoint? best;
                var bestDist = 28.0;
                for (final p in points) {
                  final dist = (proj.toScreen(p.lon, p.lat) - d.localPosition).distance;
                  if (dist < bestDist) {
                    best = p;
                    bestDist = dist;
                  }
                }
                if (best != null) onTapPoint!(best);
              },
        child: CustomPaint(
          size: size,
          painter: _SketchPainter(g, proj, rings, points, selected, me, dense),
        ),
      );
    });
  }
}

class _Projection {
  _Projection(this.k, this.kx, this.cLon, this.cLat, this.center);
  final double k, kx, cLon, cLat;
  final Offset center;

  Offset toScreen(double lon, double lat) => center + Offset((lon - cLon) * kx * k, (cLat - lat) * k);

  /// Вписать точки в размер с полями pad (равноугольно у центра района)
  static _Projection fit(Size size, List<Offset> pts, double pad) {
    final center = Offset(size.width / 2, size.height / 2);
    if (pts.isEmpty) return _Projection(1, 1, 0, 0, center);
    var minLon = pts.first.dx, maxLon = minLon, minLat = pts.first.dy, maxLat = minLat;
    for (final p in pts) {
      minLon = math.min(minLon, p.dx);
      maxLon = math.max(maxLon, p.dx);
      minLat = math.min(minLat, p.dy);
      maxLat = math.max(maxLat, p.dy);
    }
    final cLat = (minLat + maxLat) / 2, cLon = (minLon + maxLon) / 2;
    final kx = math.cos(cLat * math.pi / 180);
    // Не меньше ~500 м по каждой оси, чтобы одна точка не растягивалась на весь экран
    final w = math.max((maxLon - minLon) * kx, .005), h = math.max(maxLat - minLat, .005);
    final k = math.min((size.width - pad * 2) / w, (size.height - pad * 2) / h);
    return _Projection(k, kx, cLon, cLat, center);
  }
}

class _SketchPainter extends CustomPainter {
  _SketchPainter(this.g, this.proj, this.rings, this.points, this.selected, this.me, this.dense);
  final Gn g;
  final _Projection proj;
  final List<List<Offset>> rings;
  final List<SketchPoint> points;
  final SketchPoint? selected;
  final Offset? me;
  final bool dense;

  @override
  void paint(Canvas canvas, Size size) {
    canvas.drawRect(Offset.zero & size, Paint()..color = g.map);
    // Условные «горизонтали» — только для вида, это не рельеф
    if (!dense) {
      final iso = Paint()
        ..color = g.mapl.withValues(alpha: .55)
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1;
      for (var i = 1; i < 8; i++) {
        final path = Path();
        for (var x = 0.0; x <= size.width; x += 6) {
          final y = size.height * i / 8 + math.sin(x / size.width * math.pi * 2.2 + i * 1.7) * size.height * .05 + math.sin(x / size.width * math.pi * 5 + i) * size.height * .015;
          x == 0 ? path.moveTo(x, y) : path.lineTo(x, y);
        }
        canvas.drawPath(path, iso);
      }
    }
    const areaColor = Color(0xFF166534);
    for (final r in rings) {
      if (r.length < 3) continue;
      final path = Path()..addPolygon([for (final p in r) proj.toScreen(p.dx, p.dy)], true);
      canvas.drawPath(path, Paint()..color = areaColor.withValues(alpha: .12));
      _dashed(canvas, path, Paint()
        ..color = areaColor
        ..style = PaintingStyle.stroke
        ..strokeWidth = dense ? 1.2 : 2);
    }
    for (final p in points) {
      final o = proj.toScreen(p.lon, p.lat);
      final isSel = selected?.record.id == p.record.id && selected?.record.ws == p.record.ws;
      if (p.az != null) {
        final a = (p.az! - 90) * math.pi / 180;
        final v = Offset(math.sin(a), -math.cos(a)) * 14;
        canvas.drawLine(o - v, o + v, Paint()
          ..color = p.color
          ..strokeWidth = 3
          ..strokeCap = StrokeCap.round);
      }
      if (isSel) canvas.drawCircle(o, 16, Paint()..color = p.color.withValues(alpha: .25));
      canvas.drawCircle(o, dense ? 3.5 : (isSel ? 9 : 7), Paint()..color = Colors.white);
      canvas.drawCircle(o, dense ? 2.5 : (isSel ? 7 : 5.5), Paint()..color = p.color);
    }
    if (me != null) {
      final o = proj.toScreen(me!.dx, me!.dy);
      canvas.drawCircle(o, 18, Paint()..color = const Color(0xFF2F6FDB).withValues(alpha: .18));
      canvas.drawCircle(o, 8, Paint()..color = Colors.white);
      canvas.drawCircle(o, 6, Paint()..color = const Color(0xFF2F6FDB));
    }
  }

  void _dashed(Canvas canvas, Path path, Paint paint) {
    for (final m in path.computeMetrics()) {
      var d = 0.0;
      while (d < m.length) {
        canvas.drawPath(m.extractPath(d, math.min(d + 6, m.length)), paint);
        d += 10;
      }
    }
  }

  @override
  bool shouldRepaint(covariant _SketchPainter old) => true;
}
