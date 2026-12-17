import 'dart:io';
import 'dart:math' as math;

import 'package:flutter_map/flutter_map.dart';
import 'package:http/io_client.dart';
import 'package:http/retry.dart';
import 'package:latlong2/latlong.dart';
import 'package:material_ui/material_ui.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

import '../i18n.dart';
import '../local_db.dart';
import '../location.dart';
import '../map_layers.dart';
import 'area_sketch.dart';

/// Подложки — те же, что на сайте (lib/basemap-store.js)
class Basemap {
  const Basemap(this.id, this.name, this.url, this.attribution, {this.maxNativeZoom = 19, this.overlay, this.opacity = .5});
  final String id, name, url, attribution;
  final int maxNativeZoom;
  final Basemap? overlay; // геология и свои карты рисуются поверх схемы
  final double opacity; // прозрачность верхнего слоя, если есть overlay

  /// Своя карта XYZ с сайта («Мои карты») — поверх схемы, как на сайте
  static Basemap custom(MapLayer l) => Basemap('xyz:${l.id}', l.name, l.url ?? '', l.name, overlay: scheme, opacity: l.opacity);

  static const scheme = Basemap('scheme', 'Схема', 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', '© OpenStreetMap');
  static const satellite = Basemap('satellite', 'Спутник',
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', 'Esri, Maxar, Earthstar Geographics');
  static const topo = Basemap('topo', 'Топо', 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', '© OpenTopoMap (CC-BY-SA), © OpenStreetMap',
      maxNativeZoom: 17);
  static const geology = Basemap('geology', 'Геология', 'https://tiles.macrostrat.org/carto/{z}/{x}/{y}.png', '© Macrostrat, © OpenStreetMap',
      maxNativeZoom: 5, overlay: scheme);

  static const all = [topo, scheme, satellite, geology];
  static Basemap byId(String? id, [List<MapLayer> custom = const []]) {
    if (id != null && id.startsWith('xyz:')) {
      final l = custom.where((x) => 'xyz:${x.id}' == id && (x.url ?? '').isNotEmpty).firstOrNull;
      if (l != null) return Basemap.custom(l);
    }
    return all.where((b) => b.id == id).firstOrNull ?? topo;
  }
}

/// Цвет контура района — как на всех картах сайта (AREA_COLOR)
const areaColor = Color(0xFFBF3989);

/// Кэш тайлов: просмотренные участки остаются доступны без сети (до 2 ГБ)
///
/// Загрузка: один HTTP-клиент на все карты — не больше 6 соединений на сервер (OSM и
/// OpenTopoMap отказывают, если их засыпать запросами при масштабировании), таймауты и
/// повторы с паузой при отказе (429, 5xx) или обрыве связи.
class TileCache {
  static NetworkTileProvider? _provider;

  static final _http = RetryClient(
    IOClient(HttpClient()
      ..maxConnectionsPerHost = 6
      ..connectionTimeout = const Duration(seconds: 12)
      ..idleTimeout = const Duration(seconds: 30)),
    retries: 4,
    when: (r) => r.statusCode == 429 || r.statusCode >= 500,
    whenError: (e, st) => true,
    delay: (i) => Duration(milliseconds: 500 * (i + 1)),
  );

  static Future<void> init() async {
    final dir = await getApplicationSupportDirectory();
    _provider = NetworkTileProvider(
      httpClient: _http,
      // Ответ-ошибку сервера не показывать картинкой (у OSM это «Access blocked») — повторим позже
      attemptDecodeOfHttpErrorResponses: false,
      silenceExceptions: true,
      cachingProvider: BuiltInMapCachingProvider.getOrCreateInstance(
        cacheDirectory: p.join(dir.path, 'tiles'),
        maxCacheSize: 2000000000,
      ),
    );
  }

  // Кэш не подготовлен (ошибка папки, тесты) — без кэша
  static TileProvider get provider =>
      _provider ??= NetworkTileProvider(httpClient: _http, silenceExceptions: true, cachingProvider: const DisabledMapCachingProvider());

  /// Размер кэша, байт (для настроек)
  static Future<int> sizeBytes() async {
    final dir = Directory(p.join((await getApplicationSupportDirectory()).path, 'tiles'));
    if (!await dir.exists()) return 0;
    var total = 0;
    await for (final f in dir.list(recursive: true)) {
      if (f is File) total += await f.length();
    }
    return total;
  }
}

/// Линия на карте: трек маршрута (сплошной) или линия по точкам (пунктир)
class GnTrack {
  const GnTrack(this.line, {this.color = trackColor, this.dashed = false, this.width = 4});
  final List<List<double>> line; // [[lat, lon]…]
  final Color color;
  final bool dashed;
  final double width;
}

/// Цвет трека маршрута — как на картах сайта
const trackColor = Color(0xFFCF222E);

/// Карта Geo-Note: подложка, район работ проекта, точки записей, треки, «где я»
class GnMap extends StatefulWidget {
  const GnMap({
    super.key,
    this.project,
    this.points = const [],
    this.me,
    this.selected,
    this.onTapPoint,
    this.onTapMap,
    this.interactive = true,
    this.basemap = Basemap.topo,
    this.controller,
    this.padding = const EdgeInsets.all(40),
    this.tracks = const [],
    this.onTapLatLng,
    this.vertices = const [],
    this.layers = const [],
    this.rasters = const [],
    this.profiles,
    this.picked = const {},
    this.onTapPicket,
  });

  /// Векторные слои с сайта (видимые)
  final List<MapLayer> layers;

  /// Растры с сайта: слой и картинка (уже скачанная в папку приложения)
  final List<({MapLayer layer, File file})> rasters;

  /// Профили опробования проекта; picked — отобранные пикеты "no:k"
  final Profiles? profiles;
  final Set<String> picked;
  final void Function(int no, int k)? onTapPicket;

  final Obj? project;
  final List<SketchPoint> points;
  final Fix? me;
  final SketchPoint? selected;
  final ValueChanged<SketchPoint>? onTapPoint;
  final VoidCallback? onTapMap;
  final bool interactive;
  final Basemap basemap;
  final MapController? controller;
  final EdgeInsets padding;
  final List<GnTrack> tracks;

  /// Нажатие по карте с координатами (рисование трека)
  final ValueChanged<LatLng>? onTapLatLng;

  /// Вершины редактируемой линии — маленькие кружки
  final List<List<double>> vertices;

  /// Всё, что надо показать: район, точки, треки, «где я»
  static List<LatLng> extent(Obj? project, List<SketchPoint> points, Fix? me, [List<GnTrack> tracks = const []]) => [
        for (final r in areaRings(project)) ...r.map((o) => LatLng(o.dy, o.dx)),
        for (final pt in points) LatLng(pt.lat, pt.lon),
        for (final tr in tracks) ...tr.line.map((p) => LatLng(p[0], p[1])),
        if (me != null) LatLng(me.lat, me.lon),
      ];

  static CameraFit? fitFor(List<LatLng> pts, EdgeInsets padding) {
    if (pts.isEmpty) return null;
    if (pts.length == 1) return null;
    final b = LatLngBounds.fromPoints(pts);
    // Одна точка или очень маленький охват — не приближать до упора
    return CameraFit.bounds(bounds: b, padding: padding, maxZoom: 16);
  }

  @override
  State<GnMap> createState() => _GnMapState();
}

class _GnMapState extends State<GnMap> {
  // Пока пальцы двигают карту, плитки запрашиваются не чаще раза в 150 мс (и в конце жеста):
  // промежуточные уровни масштаба не забивают очередь загрузки. У каждого слоя каждой карты —
  // свой преобразователь (в нём таймер).
  final _throttleUnder = TileUpdateTransformers.throttle(const Duration(milliseconds: 150));
  final _throttleMain = TileUpdateTransformers.throttle(const Duration(milliseconds: 150));
  final _throttleOver = TileUpdateTransformers.throttle(const Duration(milliseconds: 150));

  @override
  Widget build(BuildContext context) {
    final w = widget;
    final pts = GnMap.extent(w.project, w.points, w.me, w.tracks);
    final fit = GnMap.fitFor(pts, w.padding);
    final center = pts.isNotEmpty ? pts.first : const LatLng(41.31, 69.24); // по умолчанию — Ташкент
    final rings = areaRings(w.project);
    final dark = Theme.of(context).brightness == Brightness.dark;
    final base = w.basemap.overlay ?? w.basemap;

    return FlutterMap(
      mapController: w.controller,
      options: MapOptions(
        initialCenter: center,
        initialZoom: pts.length == 1 ? 14 : 10,
        initialCameraFit: fit,
        minZoom: 2,
        maxZoom: 19,
        backgroundColor: dark ? const Color(0xFF1B2220) : const Color(0xFFEEF1E8),
        interactionOptions: InteractionOptions(flags: w.interactive ? InteractiveFlag.all & ~InteractiveFlag.rotate : InteractiveFlag.none),
        onTap: (_, ll) {
          w.onTapLatLng?.call(ll);
          w.onTapMap?.call();
        },
      ),
      children: [
        // Подложка из крупных плиток (уровень на 2 меньше, по 1024 пкс): их в 16 раз меньше и они
        // обычно уже в кэше — при масштабировании вместо пустых квадратов видна размытая карта,
        // пока грузятся резкие плитки
        if (w.interactive)
          TileLayer(
            urlTemplate: base.url,
            maxNativeZoom: base.maxNativeZoom,
            tileDimension: 1024,
            zoomOffset: -2,
            keepBuffer: 4,
            panBuffer: 0,
            userAgentPackageName: 'uz.geonote.geonote',
            tileProvider: TileCache.provider,
            tileDisplay: const TileDisplay.instantaneous(),
            tileUpdateTransformer: _throttleUnder,
            evictErrorTileStrategy: EvictErrorTileStrategy.notVisibleRespectMargin,
          ),
        TileLayer(
          urlTemplate: base.url,
          maxNativeZoom: base.maxNativeZoom,
          keepBuffer: 4,
          panBuffer: 1,
          userAgentPackageName: 'uz.geonote.geonote',
          tileProvider: TileCache.provider,
          tileDisplay: const TileDisplay.fadeIn(duration: Duration(milliseconds: 120)),
          tileUpdateTransformer: _throttleMain,
          // Плитка не скачалась — при следующем показе скачать снова (по умолчанию так и остаётся пустой)
          evictErrorTileStrategy: EvictErrorTileStrategy.notVisibleRespectMargin,
        ),
        if (w.basemap.overlay != null)
          Opacity(
            opacity: w.basemap.opacity,
            child: TileLayer(
              urlTemplate: w.basemap.url,
              maxNativeZoom: w.basemap.maxNativeZoom,
              keepBuffer: 4,
              panBuffer: 1,
              userAgentPackageName: 'uz.geonote.geonote',
              tileProvider: TileCache.provider,
              tileUpdateTransformer: _throttleOver,
              evictErrorTileStrategy: EvictErrorTileStrategy.notVisibleRespectMargin,
            ),
          ),
        // Растры с сайта (GeoTIFF, сканы, MBTiles) — картинкой по границам
        if (w.rasters.isNotEmpty)
          OverlayImageLayer(overlayImages: [
            for (final r in w.rasters)
              OverlayImage(
                bounds: LatLngBounds(r.layer.bounds!.sw, r.layer.bounds!.ne),
                imageProvider: FileImage(r.file),
                opacity: r.layer.opacity,
              ),
          ]),
        // Векторные слои с сайта
        for (final l in w.layers) ..._vectorLayer(l),
        // Профили опробования: линии и пикеты; отобранные — зелёные
        if (w.profiles != null) ..._profileLayers(w.profiles!, w.picked, w.onTapPicket),
        if (rings.isNotEmpty)
          PolygonLayer(polygons: [
            for (final r in rings)
              Polygon(
                points: [for (final o in r) LatLng(o.dy, o.dx)],
                color: areaColor.withValues(alpha: .08),
                borderColor: areaColor,
                borderStrokeWidth: 2.5,
                pattern: const StrokePattern.dotted(spacingFactor: 2),
              ),
          ]),
        if (w.tracks.any((tr) => tr.line.length >= 2))
          PolylineLayer(polylines: [
            for (final tr in w.tracks)
              if (tr.line.length >= 2)
                Polyline(
                  points: [for (final p in tr.line) LatLng(p[0], p[1])],
                  color: tr.color,
                  strokeWidth: tr.width,
                  borderColor: Colors.white.withValues(alpha: .8),
                  borderStrokeWidth: 1.5,
                  pattern: tr.dashed ? StrokePattern.dashed(segments: const [10, 8]) : const StrokePattern.solid(),
                ),
          ]),
        if (w.vertices.isNotEmpty)
          CircleLayer(circles: [
            for (final v in w.vertices)
              CircleMarker(point: LatLng(v[0], v[1]), radius: 5, color: Colors.white, borderColor: trackColor, borderStrokeWidth: 2.5),
          ]),
        MarkerLayer(markers: [
          for (final pt in w.points)
            Marker(
              point: LatLng(pt.lat, pt.lon),
              width: 44,
              height: 44,
              child: GestureDetector(
                onTap: w.onTapPoint == null ? null : () => w.onTapPoint!(pt),
                child: _PointMarker(point: pt, selected: w.selected?.record.id == pt.record.id && w.selected?.record.ws == pt.record.ws),
              ),
            ),
          if (w.me != null)
            Marker(
              point: LatLng(w.me!.lat, w.me!.lon),
              width: 40,
              height: 40,
              child: const _MeMarker(),
            ),
        ]),
        if (w.interactive)
          Align(
            alignment: Alignment.bottomLeft,
            child: Container(
              margin: const EdgeInsets.all(4),
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
              color: Colors.white.withValues(alpha: .7),
              child: Text(w.basemap.attribution, style: const TextStyle(fontSize: 9, color: Color(0xFF333333))),
            ),
          ),
      ],
    );
  }
}

List<Widget> _vectorLayer(MapLayer l) {
  final s = l.shapes();
  final c = l.color;
  final a = l.opacity;
  return [
    if (s.polygons.isNotEmpty)
      PolygonLayer(polygons: [
        for (final p in s.polygons)
          if (p.first.length >= 3)
            Polygon(
              points: p.first,
              holePointsList: p.length > 1 ? p.sublist(1) : null,
              color: c.withValues(alpha: .15 * a),
              borderColor: c.withValues(alpha: a),
              borderStrokeWidth: l.weight * .8,
            ),
      ]),
    if (s.lines.isNotEmpty)
      PolylineLayer(polylines: [
        for (final line in s.lines) Polyline(points: line, color: c.withValues(alpha: a), strokeWidth: l.weight),
      ]),
    if (s.points.isNotEmpty)
      CircleLayer(circles: [
        for (final p in s.points)
          CircleMarker(point: p, radius: 4.5, color: c.withValues(alpha: a), borderColor: Colors.white, borderStrokeWidth: 1.5),
      ]),
  ];
}

List<Widget> _profileLayers(Profiles pr, Set<String> picked, void Function(int no, int k)? onTap) => [
      PolylineLayer(polylines: [
        for (final l in pr.lines)
          if (l.line.length >= 2) Polyline(points: l.line, color: profileColor, strokeWidth: 2),
      ]),
      // Пикетов может быть до 20 000 — кружки рисуются одним слоем
      CircleLayer(circles: [
        for (final l in pr.lines)
          for (var k = 0; k < l.points.length; k++)
            CircleMarker(
              point: l.points[k],
              radius: picked.contains('${l.no}:$k') ? 4 : 3,
              color: picked.contains('${l.no}:$k') ? pickedColor : profileColor,
              borderColor: Colors.white,
              borderStrokeWidth: 1,
            ),
      ]),
    ];

class _PointMarker extends StatelessWidget {
  const _PointMarker({required this.point, required this.selected});
  final SketchPoint point;
  final bool selected;

  @override
  Widget build(BuildContext context) {
    final r = selected ? 9.0 : 7.0;
    return CustomPaint(painter: _PointPainter(point.color, point.az, r, selected));
  }
}

class _PointPainter extends CustomPainter {
  _PointPainter(this.color, this.az, this.r, this.selected);
  final Color color;
  final double? az, r;
  final bool selected;

  @override
  void paint(Canvas canvas, Size size) {
    final o = size.center(Offset.zero);
    if (az != null) {
      // Штрих простирания (перпендикулярно падению), как знак залегания
      final a = (az! - 90) * math.pi / 180;
      final v = Offset(math.sin(a), -math.cos(a)) * 16;
      canvas.drawLine(o - v, o + v, Paint()
        ..color = color
        ..strokeWidth = 3
        ..strokeCap = StrokeCap.round);
    }
    if (selected) canvas.drawCircle(o, 20, Paint()..color = color.withValues(alpha: .25));
    canvas.drawCircle(o, r! + 2, Paint()..color = Colors.white);
    canvas.drawCircle(o, r!, Paint()..color = color);
  }

  @override
  bool shouldRepaint(covariant _PointPainter old) => old.selected != selected || old.color != color;
}

class _MeMarker extends StatelessWidget {
  const _MeMarker();

  @override
  Widget build(BuildContext context) => Container(
        decoration: BoxDecoration(color: const Color(0xFF2F6FDB).withValues(alpha: .18), shape: BoxShape.circle),
        alignment: Alignment.center,
        child: Container(
          width: 16,
          height: 16,
          decoration: BoxDecoration(color: const Color(0xFF2F6FDB), shape: BoxShape.circle, border: Border.all(color: Colors.white, width: 2.5)),
        ),
      );
}

/// Название подложки на текущем языке
String basemapName(Basemap b) => t(b.name);
