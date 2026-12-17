import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import '../theme.dart';

/// Цвета замеров по элементам (S — слоистость, J — трещины, L — линейность…)
Color elementColor(String? el) {
  final e = el ?? '';
  if (e.startsWith('S')) return const Color(0xFF1E9650);
  if (e.startsWith('J')) return const Color(0xFF2F6FDB);
  if (e == 'F') return const Color(0xFFCF222E);
  if (e == 'V') return const Color(0xFFD97706);
  if (e == 'L') return const Color(0xFF8250DF);
  return const Color(0xFF57606A);
}

/// Стереосетка Шмидта (равноплощадная, нижняя полусфера): плоскости — дугами,
/// их полюса — точками, линейности (L) — точками по азимуту/углу погружения.
/// az — азимут падения, dip — угол падения (как в записи сайта).
class Stereonet extends StatelessWidget {
  const Stereonet({super.key, required this.measurements, this.size = 130});
  final List<Map<String, dynamic>> measurements;
  final double size;

  @override
  Widget build(BuildContext context) {
    final g = Gn.of(context);
    return SizedBox(
      width: size,
      height: size,
      child: CustomPaint(painter: _NetPainter(measurements, g, Theme.of(context).textTheme.labelSmall!)),
    );
  }
}

class _NetPainter extends CustomPainter {
  _NetPainter(this.ms, this.g, this.label);
  final List<Map<String, dynamic>> ms;
  final Gn g;
  final TextStyle label;

  static const _rad = math.pi / 180;

  /// Вектор (север, восток, вниз) → точка проекции
  Offset? _project(double n, double e, double d, double r, Offset c) {
    if (d < 0) {
      n = -n;
      e = -e;
      d = -d;
    }
    final plunge = math.asin(d.clamp(-1.0, 1.0));
    final trend = math.atan2(e, n);
    final rr = r * math.sqrt2 * math.sin((math.pi / 2 - plunge) / 2);
    return c + Offset(rr * math.sin(trend), -rr * math.cos(trend));
  }

  (double, double, double) _vec(double trendDeg, double plungeDeg) {
    final t = trendDeg * _rad, p = plungeDeg * _rad;
    return (math.cos(p) * math.cos(t), math.cos(p) * math.sin(t), math.sin(p));
  }

  @override
  void paint(Canvas canvas, Size size) {
    final r = size.width / 2 - 8;
    final c = Offset(size.width / 2, size.height / 2);
    final frame = Paint()
      ..color = g.tx
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.4;
    canvas.drawCircle(c, r, Paint()..color = g.sf);
    canvas.drawCircle(c, r, frame);
    // Крестик в центре и метка севера
    final thin = Paint()
      ..color = g.bd
      ..strokeWidth = 1;
    canvas.drawLine(c + const Offset(-4, 0), c + const Offset(4, 0), thin);
    canvas.drawLine(c + const Offset(0, -4), c + const Offset(0, 4), thin);
    final tp = TextPainter(
      text: TextSpan(text: 'N', style: label.copyWith(color: g.tx, fontSize: 9, fontWeight: FontWeight.w700)),
      textDirection: TextDirection.ltr,
    )..layout();
    tp.paint(canvas, c + Offset(-tp.width / 2, -r - tp.height - 0));

    for (final m in ms) {
      final az = (m['az'] as num?)?.toDouble();
      final dip = (m['dip'] as num?)?.toDouble();
      if (az == null || dip == null) continue;
      final color = elementColor(m['el'] as String?);
      final dot = Paint()..color = color;
      if (m['el'] == 'L') {
        final (n, e, d) = _vec(az, dip);
        canvas.drawCircle(_project(n, e, d, r, c)!, 3, dot);
        continue;
      }
      // Плоскость: простирание (горизонтально) и линия падения
      final (sn, se, sd) = _vec(az - 90, 0);
      final (dn, de, dd) = _vec(az, dip);
      final path = Path();
      for (var i = 0; i <= 60; i++) {
        final t = i * math.pi / 60;
        final p = _project(math.cos(t) * sn + math.sin(t) * dn, math.cos(t) * se + math.sin(t) * de, math.cos(t) * sd + math.sin(t) * dd, r, c)!;
        i == 0 ? path.moveTo(p.dx, p.dy) : path.lineTo(p.dx, p.dy);
      }
      canvas.drawPath(
        path,
        Paint()
          ..color = color
          ..style = PaintingStyle.stroke
          ..strokeWidth = 1.6,
      );
      // Полюс плоскости
      final (pn, pe, pd) = _vec(az + 180, 90 - dip);
      canvas.drawCircle(_project(pn, pe, pd, r, c)!, 2.6, dot);
    }
  }

  @override
  bool shouldRepaint(covariant _NetPainter old) => old.ms != ms || old.g != g;
}
