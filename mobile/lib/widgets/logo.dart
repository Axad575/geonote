import 'package:material_ui/material_ui.dart';

/// Знак Geo-Note: градиентный квадрат с тремя волнами (как в канвасе, страница «Логотип»)
class GnLogo extends StatelessWidget {
  const GnLogo({super.key, this.size = 72});
  final double size;

  @override
  Widget build(BuildContext context) => Container(
        width: size,
        height: size,
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(size * .25),
          gradient: const LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: [Color(0xFF34D3C8), Color(0xFF1E9650), Color(0xFF15803D)],
            stops: [0, .55, 1],
          ),
        ),
        child: CustomPaint(painter: _Waves()),
      );
}

class _Waves extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final k = size.width / 260;
    final paint = Paint()
      ..color = Colors.white
      ..style = PaintingStyle.stroke
      ..strokeWidth = 14 * k
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;
    // Пути из SVG знака: M x y C … C …
    const waves = [
      [40, 92, 70, 104, 100, 98, 130, 86, 160, 76, 190, 90, 220, 102],
      [40, 138, 70, 142, 100, 126, 130, 119, 160, 116, 190, 136, 220, 140],
      [40, 179, 70, 172, 100, 156, 130, 159, 160, 164, 190, 182, 220, 171],
    ];
    for (final w in waves) {
      final p = Path()
        ..moveTo(w[0] * k, w[1] * k)
        ..cubicTo(w[2] * k, w[3] * k, w[4] * k, w[5] * k, w[6] * k, w[7] * k)
        ..cubicTo(w[8] * k, w[9] * k, w[10] * k, w[11] * k, w[12] * k, w[13] * k);
      canvas.drawPath(p, paint);
    }
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}
