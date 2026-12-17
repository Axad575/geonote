import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:material_ui/material_ui.dart';

import 'i18n.dart';
import 'model.dart';

// Зарисовки — тот же формат, что на сайте (lib/sketch.js), чтобы рисунок открывался и там, и тут.
// В записи: sketches: [{ id, kind, title, file, photo? }], сам рисунок — JSON-файл:
// { v: 1, w, h, bg: { type: "blank" | "grid" | "photo", photo? }, shapes: [...] }
// Фигуры: pen { pts: [[x, y, p]] } · line / arrow { a, b } · poly { pts } · text { x, y, text, size }
// calib { a, b, m } · scalebar { x, y, u } · north { x, y, rot } · sample { x, y, label }
// attitude { x, y, m, el, az, dip } — у всех id, c (цвет), w (толщина).

const sketchKinds = {'outcrop': 'Обнажение', 'section': 'Разрез', 'plan': 'План', 'detail': 'Деталь'};
const sketchColors = ['#1f2328', '#cf222e', '#0969da', '#1a7f37', '#8a5a2b', '#bf8700'];
const sketchWidths = [2, 4, 8];
const paper = (w: 1600.0, h: 1200.0);
const gridStep = 40.0;

int _seq = 0;
String sketchUid([String p = 'sh']) => '$p${DateTime.now().millisecondsSinceEpoch.toRadixString(36)}${(_seq++).toRadixString(36)}';

Map<String, dynamic> emptySketchDoc({Map<String, dynamic>? bg, double w = 1600, double h = 1200}) =>
    {'v': 1, 'w': w, 'h': h, 'bg': bg ?? {'type': 'grid'}, 'shapes': <Map<String, dynamic>>[]};

Color hexColor(Object? c) {
  final s = '${c ?? '#1f2328'}'.replaceFirst('#', '');
  return Color(int.tryParse(s.length == 6 ? 'ff$s' : s, radix: 16) ?? 0xff1f2328);
}

double _n(Object? v) => (v as num?)?.toDouble() ?? 0;
Offset _pt(Object? v) => v is List && v.length >= 2 ? Offset(_n(v[0]), _n(v[1])) : Offset.zero;

double textSize(num w) => 14 + w * 4.0;
double markSize(num w) => 10 + w * 3.0;
double northSize(num w) => 60 + w * 8.0;
double scalebarHeight(num w) => 6 + w * 2.0;
double attitudeSize(num w) => 56 + w * 10.0;

Map<String, dynamic>? calibOf(List shapes) => shapes.cast<Map>().where((s) => s['t'] == 'calib').firstOrNull?.cast<String, dynamic>();
Map<String, dynamic>? northOf(List shapes) => shapes.cast<Map>().where((s) => s['t'] == 'north').firstOrNull?.cast<String, dynamic>();

/// Единиц листа в одном метре
double? unitsPerMeter(Map? calib) {
  if (calib == null || !(_n(calib['m']) > 0)) return null;
  final d = (_pt(calib['b']) - _pt(calib['a'])).distance;
  return d > 0 ? d / _n(calib['m']) : null;
}

/// Круглая длина линейки (1 · 2 · 5 × 10ⁿ м) около пятой части ширины листа
({double m, int segs}) scalebarLength(double upm, double sheetW) {
  final target = sheetW * 0.2 / upm;
  final p = math.pow(10, (math.log(target) / math.ln10).floor()).toDouble();
  final lead = [5, 2, 1].firstWhere((k) => k * p <= target * 1.0001, orElse: () => 1);
  return (m: double.parse((lead * p).toStringAsPrecision(3)), segs: lead == 2 ? 4 : 5);
}

String formatLength(double m, Map u) {
  String n(double x) => double.parse(x.toStringAsPrecision(3)).toString().replaceFirst(RegExp(r'\.0$'), '').replaceAll('.', ',');
  if (m >= 1000) return '${n(m / 1000)} ${u['km'] ?? 'km'}';
  if (m >= 1) return '${n(m)} ${u['m'] ?? 'm'}';
  if (m >= 0.01) return '${n(m * 100)} ${u['cm'] ?? 'cm'}';
  return '${n(m * 1000)} ${u['mm'] ?? 'mm'}';
}

/// Подписи единиц на языке автора (scalebar.u)
Map<String, String> unitLabels() => L.lang == Lang.ru ? {'m': 'м', 'cm': 'см', 'mm': 'мм', 'km': 'км'} : {'m': 'm', 'cm': 'cm', 'mm': 'mm', 'km': 'km'};

/// Вид структурного элемента для условного знака (elementKind на сайте)
String elementKind(String? el) {
  final e = el ?? '';
  if (e == 'S0') return 'bedding';
  if (e.startsWith('S')) return 'foliation';
  if (e.startsWith('J')) return 'joint';
  if (e == 'F') return 'fault';
  if (e == 'V') return 'vein';
  return 'lineation';
}

// ---------- Попадание (ластик) ----------

double _segDist(Offset p, Offset a, Offset b) {
  final d = b - a;
  final l2 = d.dx * d.dx + d.dy * d.dy;
  final t = l2 == 0 ? 0.0 : (((p - a).dx * d.dx + (p - a).dy * d.dy) / l2).clamp(0.0, 1.0);
  return (p - (a + d * t)).distance;
}

bool hitShape(Map s, Offset p, double radius, {double? upm, double sheetW = 1600}) {
  final w = _n(s['w']);
  final r = radius + w / 2;
  switch (s['t']) {
    case 'pen' || 'poly':
      final pts = (s['pts'] as List).map(_pt).toList();
      if (pts.length == 1) return (p - pts.first).distance <= r;
      for (var i = 1; i < pts.length; i++) {
        if (_segDist(p, pts[i - 1], pts[i]) <= r) return true;
      }
      return false;
    case 'line' || 'arrow' || 'calib':
      return _segDist(p, _pt(s['a']), _pt(s['b'])) <= r;
    case 'north':
      return (p - Offset(_n(s['x']), _n(s['y']))).distance <= northSize(w) / 2 + radius;
    case 'attitude':
      return (p - Offset(_n(s['x']), _n(s['y']))).distance <= attitudeSize(w) * 0.6 + radius;
    case 'sample':
      final z = markSize(w);
      final o = Offset(_n(s['x']), _n(s['y']));
      return p.dx >= o.dx - z - radius && p.dx <= o.dx + z + '${s['label']}'.length * textSize(w) * 0.5 + radius && (p.dy - o.dy).abs() <= z + radius;
    case 'scalebar':
      if (upm == null) return false;
      final len = scalebarLength(upm, sheetW).m * upm;
      final o = Offset(_n(s['x']), _n(s['y']));
      return p.dx >= o.dx - radius && p.dx <= o.dx + len + radius && p.dy >= o.dy - textSize(w) - radius && p.dy <= o.dy + scalebarHeight(w) + radius;
    case 'text':
      final size = _n(s['size']);
      final lines = '${s['text']}'.split('\n');
      final tw = lines.map((l) => l.length).reduce(math.max) * size * 0.6;
      final o = Offset(_n(s['x']), _n(s['y']));
      return p.dx >= o.dx - radius && p.dx <= o.dx + tw + radius && p.dy >= o.dy - size - radius && p.dy <= o.dy - size + lines.length * size * 1.25 + radius;
  }
  return false;
}

// ---------- Рисование ----------

/// Рисует лист зарисовки в координатах документа (w × h); снаружи масштабируется FittedBox
class SketchPainter extends CustomPainter {
  SketchPainter(this.doc, {this.photo, this.editing = false, this.measurements, this.extra = const [], this.font});
  final Map<String, dynamic> doc;
  final ui.Image? photo;
  final bool editing;
  final List<Map<String, dynamic>>? measurements; // свежие значения замеров записи
  final List<Map<String, dynamic>> extra; // фигура, которую сейчас рисуют
  final TextStyle? font; // шрифт подписей (из темы приложения)

  @override
  void paint(Canvas canvas, Size size) {
    final w = _n(doc['w']), h = _n(doc['h']);
    canvas.scale(size.width / w, size.height / h);
    final rect = Rect.fromLTWH(0, 0, w, h);
    canvas.clipRect(rect);
    canvas.drawRect(rect, Paint()..color = Colors.white);
    final bg = (doc['bg'] as Map?) ?? {};
    if (bg['type'] == 'grid') {
      final thin = Paint()
        ..color = const Color(0xFFC9D6E3)
        ..strokeWidth = 1;
      final thick = Paint()
        ..color = const Color(0xFF9FB3C8)
        ..strokeWidth = 2;
      for (var x = 0.0, i = 0; x <= w; x += gridStep, i++) {
        canvas.drawLine(Offset(x, 0), Offset(x, h), i % 5 == 0 ? thick : thin);
      }
      for (var y = 0.0, i = 0; y <= h; y += gridStep, i++) {
        canvas.drawLine(Offset(0, y), Offset(w, y), i % 5 == 0 ? thick : thin);
      }
    } else if (bg['type'] == 'photo' && photo != null) {
      // Фото «cover» по листу, как preserveAspectRatio slice
      final iw = photo!.width.toDouble(), ih = photo!.height.toDouble();
      final k = math.max(w / iw, h / ih);
      final src = Rect.fromCenter(center: Offset(iw / 2, ih / 2), width: w / k, height: h / k);
      canvas.drawImageRect(photo!, src, rect, Paint()..filterQuality = FilterQuality.medium);
    }
    final shapes = [...((doc['shapes'] as List?) ?? []).cast<Map>(), ...extra];
    final upm = unitsPerMeter(calibOf(shapes));
    final north = northOf(shapes);
    final meas = {for (final m in measurements ?? const <Map<String, dynamic>>[]) m['id']: m};
    for (final s in shapes) {
      _shape(canvas, s, upm: upm, sheetW: w, north: north == null ? null : _n(north['rot']), meas: meas);
    }
  }

  void _shape(Canvas canvas, Map s, {double? upm, required double sheetW, double? north, required Map meas}) {
    final c = hexColor(s['c']);
    final w = _n(s['w']);
    final stroke = Paint()
      ..color = c
      ..style = PaintingStyle.stroke
      ..strokeWidth = w
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;
    switch (s['t']) {
      case 'pen':
        final pts = (s['pts'] as List).map(_pt).toList();
        if (pts.isEmpty) return;
        if (pts.length == 1) {
          canvas.drawCircle(pts.first, w / 2, Paint()..color = c);
          return;
        }
        final path = Path()..moveTo(pts.first.dx, pts.first.dy);
        for (var i = 1; i < pts.length - 1; i++) {
          final m = (pts[i] + pts[i + 1]) / 2;
          path.quadraticBezierTo(pts[i].dx, pts[i].dy, m.dx, m.dy);
        }
        path.lineTo(pts.last.dx, pts.last.dy);
        canvas.drawPath(path, stroke);
      case 'poly':
        final pts = (s['pts'] as List).map(_pt).toList();
        if (pts.length > 1) canvas.drawPath(Path()..addPolygon(pts, false), stroke);
      case 'line':
        canvas.drawLine(_pt(s['a']), _pt(s['b']), stroke);
      case 'arrow':
        final a = _pt(s['a']), b = _pt(s['b']);
        canvas.drawLine(a, b, stroke);
        _arrowHead(canvas, a, b, w, stroke);
      case 'text':
        final size = _n(s['size']);
        final lines = '${s['text']}'.split('\n');
        for (var i = 0; i < lines.length; i++) {
          _text(canvas, lines[i], Offset(_n(s['x']), _n(s['y']) + i * size * 1.25), size, c, anchor: 'start', baseline: true, halo: false);
        }
      case 'calib':
        if (!editing) return;
        final a = _pt(s['a']), b = _pt(s['b']);
        final p = Paint()
          ..color = const Color(0xFF0969DA)
          ..strokeWidth = 3
          ..style = PaintingStyle.stroke;
        _dashed(canvas, a, b, p);
        final n = Offset(-(b - a).dy, (b - a).dx) / ((b - a).distance == 0 ? 1 : (b - a).distance) * 10;
        canvas.drawLine(a - n, a + n, p);
        canvas.drawLine(b - n, b + n, p);
      case 'scalebar':
        if (upm == null) return;
        final sb = scalebarLength(upm, sheetW);
        final len = sb.m * upm;
        final hgt = scalebarHeight(w);
        final fs = textSize(w) * 0.75;
        final o = Offset(_n(s['x']), _n(s['y']));
        canvas.drawRect(Rect.fromLTWH(o.dx - 3, o.dy - 3, len + 6, hgt + 6), Paint()..color = Colors.white.withValues(alpha: .7));
        final seg = len / sb.segs;
        for (var i = 0; i < sb.segs; i++) {
          final r = Rect.fromLTWH(o.dx + i * seg, o.dy, seg, hgt);
          canvas.drawRect(r, Paint()..color = i.isOdd ? Colors.white : c);
          canvas.drawRect(r, Paint()
            ..color = c
            ..style = PaintingStyle.stroke
            ..strokeWidth = 1.5);
        }
        _text(canvas, '0', Offset(o.dx, o.dy - fs * 0.35), fs, c, anchor: 'middle', baseline: true);
        _text(canvas, formatLength(sb.m, (s['u'] as Map?) ?? unitLabels()), Offset(o.dx + len, o.dy - fs * 0.35), fs, c, anchor: 'middle', baseline: true);
      case 'north':
        final len = northSize(w), hw = len * 0.22, fs = textSize(w);
        final o = Offset(_n(s['x']), _n(s['y']));
        final rot = _n(s['rot']);
        canvas.save();
        canvas.translate(o.dx, o.dy);
        canvas.rotate(rot * math.pi / 180);
        final left = Path()
          ..moveTo(0, -len / 2)
          ..lineTo(-hw, len / 2)
          ..lineTo(0, len * 0.28)
          ..close();
        final right = Path()
          ..moveTo(0, -len / 2)
          ..lineTo(hw, len / 2)
          ..lineTo(0, len * 0.28)
          ..close();
        final edge = Paint()
          ..color = c
          ..style = PaintingStyle.stroke
          ..strokeWidth = 1.5
          ..strokeJoin = StrokeJoin.round;
        canvas.drawPath(left, Paint()..color = c);
        canvas.drawPath(left, edge);
        canvas.drawPath(right, Paint()..color = Colors.white);
        canvas.drawPath(right, edge);
        canvas.restore();
        final off = len / 2 + fs * 0.75;
        final rad = rot * math.pi / 180;
        _text(canvas, 'N', Offset(o.dx + math.sin(rad) * off, o.dy - math.cos(rad) * off + fs * 0.35), fs, c, anchor: 'middle', baseline: true, bold: true);
      case 'sample':
        final z = markSize(w), fs = textSize(w) * 0.8;
        final o = Offset(_n(s['x']), _n(s['y']));
        final tri = Path()
          ..moveTo(o.dx, o.dy - z)
          ..lineTo(o.dx + z * 0.87, o.dy + z / 2)
          ..lineTo(o.dx - z * 0.87, o.dy + z / 2)
          ..close();
        canvas.drawPath(tri, Paint()..color = c);
        canvas.drawPath(tri, Paint()
          ..color = Colors.white
          ..style = PaintingStyle.stroke
          ..strokeWidth = 2);
        _text(canvas, '${s['label'] ?? ''}', Offset(o.dx + z, o.dy + fs * 0.35), fs, c, anchor: 'start', baseline: true, bold: true);
      case 'attitude':
        _attitude(canvas, s, c, w, north, meas);
    }
  }

  // Знак залегания: условный знак по азимуту падения с поворотом по стрелке севера и подписью
  void _attitude(Canvas canvas, Map s, Color c, double w, double? north, Map meas) {
    final fresh = meas[s['m']] as Map?;
    final src = fresh != null && fresh['az'] is num && fresh['dip'] is num ? fresh : s;
    if (src['az'] is! num || src['dip'] is! num) return;
    final az = _n(src['az']), dipV = _n(src['dip']);
    final el = src['el'] as String?;
    final kind = elementKind(el);
    final len = attitudeSize(w), fs = textSize(w) * 0.75, half = len / 2, tick = len * 0.3;
    final sw = 1.5 + w * 0.6;
    final p = Offset(_n(s['x']), _n(s['y']));
    Offset dirOf(double deg) => Offset(math.sin(deg * math.pi / 180), -math.cos(deg * math.pi / 180));
    Offset at(Offset q, Offset u, double k) => q + u * k;
    final d = (north ?? 0) + az;
    final uD = dirOf(d), uS = dirOf(d - 90);
    final line = Paint()
      ..color = c
      ..style = PaintingStyle.stroke
      ..strokeWidth = sw
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;
    final label = '${el ?? ''} ${az.round().toString().padLeft(3, '0')}/${dipV.round()}'.trim();
    void put(Offset u, double dist) {
      final q = at(p, u, dist);
      final anchor = u.dx > 0.35 ? 'start' : u.dx < -0.35 ? 'end' : 'middle';
      final dy = u.dx.abs() > 0.35 ? fs * 0.35 : u.dy > 0 ? fs * 0.8 : -fs * 0.1;
      _text(canvas, label, Offset(q.dx, q.dy + dy), fs, c, anchor: anchor, baseline: true, bold: true);
    }

    final dip = dipV.round();
    if (kind == 'lineation') {
      final b = at(p, uD, half), a0 = at(p, uD, -half);
      canvas.drawLine(a0, b, line);
      _arrowHead(canvas, a0, b, w, line);
      if (dip == 0) _arrowHead(canvas, b, a0, w, line);
      put(uD, half + fs * 0.4);
      return;
    }
    if (dip == 0 && kind == 'bedding') {
      final r = len * 0.22;
      canvas.drawCircle(p, r, line);
      canvas.drawLine(p - Offset(r, 0), p + Offset(r, 0), line);
      canvas.drawLine(p - Offset(0, r), p + Offset(0, r), line);
      put(const Offset(1, 0), r + fs * 0.4);
      return;
    }
    final vertical = dip >= 90;
    final s0 = at(p, uS, -half), s1 = at(p, uS, half);
    if (kind == 'vein') {
      canvas.drawLine(at(s0, uD, len * 0.05), at(s1, uD, len * 0.05), line);
      canvas.drawLine(at(s0, uD, -len * 0.05), at(s1, uD, -len * 0.05), line);
    } else {
      canvas.drawLine(s0, s1, kind == 'fault' ? (Paint.from(line)..strokeWidth = sw * 1.9) : line);
    }
    final ends = vertical ? [at(p, uD, tick), at(p, uD, -tick)] : [at(p, uD, tick)];
    for (final e in ends) {
      if (kind == 'foliation') {
        final tri = Path()
          ..moveTo(at(p, uS, -len * 0.1).dx, at(p, uS, -len * 0.1).dy)
          ..lineTo(e.dx, e.dy)
          ..lineTo(at(p, uS, len * 0.1).dx, at(p, uS, len * 0.1).dy)
          ..close();
        canvas.drawPath(tri, Paint()..color = c);
        continue;
      }
      canvas.drawLine(p, e, line);
      if (kind == 'joint') canvas.drawLine(at(e, uS, -len * 0.09), at(e, uS, len * 0.09), line);
      if (kind == 'fault') _arrowHead(canvas, p, e, w * 0.6, line);
    }
    vertical ? put(uS, half + fs * 0.4) : put(uD, tick + fs * 0.5);
  }

  void _arrowHead(Canvas canvas, Offset a, Offset b, double w, Paint paint) {
    final ang = math.atan2(b.dy - a.dy, b.dx - a.dx);
    final len = 10 + w * 3;
    Offset p(double da) => Offset(b.dx - len * math.cos(ang + da), b.dy - len * math.sin(ang + da));
    canvas.drawPath(Path()..addPolygon([p(0.45), b, p(-0.45)], false), paint);
  }

  void _dashed(Canvas canvas, Offset a, Offset b, Paint p) {
    final d = (b - a).distance;
    if (d == 0) return;
    final u = (b - a) / d;
    for (var t = 0.0; t < d; t += 14) {
      canvas.drawLine(a + u * t, a + u * math.min(t + 8, d), p);
    }
  }

  /// Подпись с белой обводкой (читается поверх фото). baseline — y задаёт линию шрифта, как в SVG
  void _text(Canvas canvas, String text, Offset at, double size, Color c, {required String anchor, bool baseline = false, bool bold = false, bool halo = true}) {
    TextPainter tp(Paint? fg, Color? color) => TextPainter(
          text: TextSpan(
            text: text,
            style: (font ?? const TextStyle()).copyWith(fontSize: size, fontWeight: bold ? FontWeight.w600 : FontWeight.w400, foreground: fg, color: color, height: 1, letterSpacing: 0),
          ),
          textDirection: TextDirection.ltr,
        )..layout();
    final fill = tp(null, c);
    final dx = anchor == 'middle' ? -fill.width / 2 : anchor == 'end' ? -fill.width : 0.0;
    final dy = baseline ? -fill.computeDistanceToActualBaseline(TextBaseline.alphabetic) : 0.0;
    final o = at + Offset(dx, dy);
    if (halo) {
      tp(Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = size * 0.2
        ..strokeJoin = StrokeJoin.round
        ..color = Colors.white, null)
          .paint(canvas, o);
    }
    fill.paint(canvas, o);
  }

  @override
  bool shouldRepaint(covariant SketchPainter old) => true;
}

String sketchKindName(Object? kind) => sketchKinds.containsKey(kind) ? t(sketchKinds[kind]!) : t('Зарисовка');

/// Подпись замера для выбора знака залегания: «S0 045/32 · Слоистость»
String measurementLabel(Map<String, dynamic> m) => '${measurementText(m)} · ${elementName(m['el'] as String?)}';
