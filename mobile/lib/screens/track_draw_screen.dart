import 'package:latlong2/latlong.dart';
import 'package:material_ui/material_ui.dart';

import '../i18n.dart';
import '../local_db.dart';
import '../main.dart';
import '../record_types.dart';
import '../theme.dart';
import '../widgets/area_sketch.dart';
import '../widgets/gn_map.dart';
import '../widgets/ui.dart';

/// «Нарисовать на карте» (TrackDialog на сайте): нажатия по карте ставят вершины трека.
/// Результат — [[lat, lon]…] в WGS 84, пустой список — трека нет; null — отмена.
class TrackDrawScreen extends StatefulWidget {
  const TrackDrawScreen({super.key, required this.initial, this.project, this.points = const [], this.title});
  final List<List<double>> initial;
  final Obj? project;
  final List<SketchPoint> points;
  final String? title;

  @override
  State<TrackDrawScreen> createState() => _TrackDrawScreenState();
}

class _TrackDrawScreenState extends State<TrackDrawScreen> {
  late List<List<double>> _line = [...widget.initial];

  void _add(LatLng ll) => setState(() => _line.add([(ll.latitude * 1e6).round() / 1e6, (ll.longitude * 1e6).round() / 1e6]));

  @override
  Widget build(BuildContext context) {
    final g = Gn.of(context);
    final app = AppScope.of(context);
    final m = lineLengthM(_line);
    return Scaffold(
      appBar: AppBar(
        titleSpacing: 0,
        title: Text(widget.title ?? t('Трек маршрута'), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
        actions: [
          TextButton(
            onPressed: _line.length == 1 ? null : () => Navigator.pop(context, _line),
            child: Text(t('Применить')),
          ),
        ],
      ),
      body: Stack(children: [
        Positioned.fill(
          child: GnMap(
            key: const ValueKey('track-draw'),
            project: widget.project,
            points: widget.points,
            // Охват считается один раз при открытии — по району, точкам и начальному треку
            tracks: [GnTrack(_line)],
            vertices: _line,
            basemap: Basemap.byId(app.basemap),
            onTapLatLng: _add,
          ),
        ),
        Positioned(
          left: 12,
          right: 12,
          top: 12,
          child: GnCard(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
            child: Text(t('Нажимайте по карте, чтобы поставить вершины трека по порядку'), style: TextStyle(fontSize: 13, color: g.mu)),
          ),
        ),
      ]),
      bottomNavigationBar: BottomBar(children: [
        Expanded(
          child: Text(
            _line.length >= 2 ? '${t('Длина: {d}', {'d': distanceText(m)})} · ${t('вершин: {n}', {'n': _line.length})}' : t('вершин: {n}', {'n': _line.length}),
            style: TextStyle(fontSize: 13, color: g.mu),
          ),
        ),
        IconButton(
          tooltip: t('Убрать последнюю'),
          onPressed: _line.isEmpty ? null : () => setState(() => _line.removeLast()),
          icon: const Icon(Icons.undo),
        ),
        IconButton(
          tooltip: t('Очистить'),
          onPressed: _line.isEmpty ? null : () => setState(() => _line = []),
          icon: const Icon(Icons.delete_outline),
        ),
      ]),
    );
  }
}
