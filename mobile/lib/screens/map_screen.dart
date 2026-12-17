import 'dart:convert';
import 'dart:io';
import 'dart:math' as math;

import 'package:flutter_map/flutter_map.dart';
import 'package:latlong2/latlong.dart';
import 'package:material_ui/material_ui.dart';
import '../i18n.dart';

import '../config.dart';
import '../local_db.dart';
import '../location.dart';
import '../map_layers.dart';
import '../main.dart';
import '../model.dart';
import '../record_types.dart';
import '../sync.dart';
import '../theme.dart';
import '../widgets/adaptive.dart';
import '../widgets/area_sketch.dart';
import '../widgets/gn_map.dart';
import '../widgets/ui.dart';
import 'home_screen.dart';
import 'record_form_screen.dart';
import 'record_view_screen.dart';
import 'shell.dart';

/// Карта (макет MobMap): подложка как на сайте, район работ, точки записей, «где я».
/// Просмотренные с интернетом участки кэшируются и видны без сети.
class MapScreen extends StatefulWidget {
  const MapScreen({super.key});

  @override
  State<MapScreen> createState() => _MapScreenState();
}

class _MapScreenState extends State<MapScreen> {
  SketchPoint? _selected;
  Fix? _me;
  bool _locating = false;
  final _map = MapController();
  String? _shownProject; // чтобы при смене проекта карта заново вписала район
  bool _showPoints = true; // слои (панель планшета)
  bool _showArea = true;
  bool _showProfiles = true;
  // Слои с сайта, включённые/выключенные на этом телефоне (на сайт не уходит): id → вкл.
  Map<String, bool> _layerOn = {};
  // Картинки растров: id файла → файл в папке приложения (null — не скачался)
  final Map<String, File?> _rasterFiles = {};

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      final app = AppScope.of(context);
      final raw = await app.db.getMeta('map_layers_on');
      if (raw != null && mounted) {
        try {
          setState(() => _layerOn = Map<String, bool>.from(jsonDecode(raw) as Map));
        } catch (_) {}
      }
      // Карту, добавленную на сайте, подтянуть сразу, а не через 2 минуты
      if (app.signedIn) app.sync.run();
    });
  }

  bool _isOn(MapLayer l) => _layerOn[l.id] ?? l.visibleByDefault;

  Future<void> _setOn(MapLayer l, bool on) async {
    setState(() => _layerOn = {..._layerOn, l.id: on});
    await AppScope.of(context).db.setMeta('map_layers_on', jsonEncode(_layerOn));
  }

  /// Скачать картинки видимых растров (один раз; дальше — из папки приложения)
  void _loadRasters(List<MapLayer> layers) {
    final app = AppScope.of(context);
    for (final l in layers) {
      final id = l.image;
      if (!l.isRaster || id == null || _rasterFiles.containsKey(id) || !_isOn(l)) continue;
      _rasterFiles[id] = null;
      app.sync.files.local(id).then((f) {
        if (!mounted) return;
        setState(() => f == null ? _rasterFiles.remove(id) : _rasterFiles[id] = f);
      });
    }
  }

  /// Нажатие рядом с пикетом (до 16 пкс) — карточка пикета: создать пробу или открыть запись
  bool _tapPicket(LatLng ll, Profiles? pr, List<Obj> records, Set<String> picked) {
    if (pr == null || !_showProfiles) return false;
    final n = pr.nearest(ll.latitude, ll.longitude);
    if (n == null) return false;
    final mPerPx = 156543.03 * math.cos(ll.latitude * math.pi / 180) / math.pow(2, _map.camera.zoom);
    if (n.d > 16 * mPerPx) return false;
    final taken = records.where((r) => r.data['profileNo'] == n.no && r.data['picket'] == n.k).firstOrNull;
    showModalBottomSheet<void>(
      context: context,
      builder: (c) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 4, 20, 16),
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text(pr.label(n.no, n.k), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
            const SizedBox(height: 4),
            Text(taken == null ? t('Пикет не отобран') : t('Отобран: {id}', {'id': taken.id}), style: TextStyle(color: Gn.of(c).mu)),
            const SizedBox(height: 14),
            FilledButton(
              style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(48)),
              onPressed: () {
                Navigator.pop(c);
                if (taken != null) {
                  Navigator.push(context, MaterialPageRoute(builder: (_) => RecordViewScreen(ws: taken.ws, id: taken.id)));
                } else {
                  openNewRecord(context, picket: (no: n.no, k: n.k));
                }
              },
              child: Text(taken == null ? t('Создать пробу здесь') : t('Открыть запись')),
            ),
          ]),
        ),
      ),
    );
    return true;
  }

  Future<void> _locate() async {
    setState(() => _locating = true);
    try {
      final f = await Locator.locate();
      if (!mounted) return;
      setState(() => _me = f);
      _map.move(LatLng(f.lat, f.lon), math.max(_map.camera.zoom, 14));
    } on LocationError catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    } finally {
      if (mounted) setState(() => _locating = false);
    }
  }

  void _fit(Obj? project, List<SketchPoint> points, Fix? me) {
    final pts = GnMap.extent(project, points, me);
    final fit = GnMap.fitFor(pts, const EdgeInsets.fromLTRB(40, 140, 40, 120));
    if (fit != null) {
      _map.fitCamera(fit);
    } else if (pts.isNotEmpty) {
      _map.move(pts.first, 14);
    }
  }

  Future<void> _pickBasemap(List<MapLayer> custom) async {
    final app = AppScope.of(context);
    final id = await showModalBottomSheet<String>(
      context: context,
      builder: (c) => SafeArea(
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Padding(padding: const EdgeInsets.fromLTRB(20, 0, 20, 8), child: Text(t('Подложка'), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700))),
          for (final b in Basemap.all)
            ListTile(
              leading: const Icon(Icons.layers_outlined),
              title: Text(basemapName(b)),
              subtitle: Text(b.attribution, style: const TextStyle(fontSize: 11)),
              trailing: app.basemap == b.id ? Icon(Icons.check, color: Gn.of(c).act) : null,
              onTap: () => Navigator.pop(c, b.id),
            ),
          // Свои карты XYZ с сайта («Мои карты»)
          for (final l in custom)
            ListTile(
              leading: const Icon(Icons.map_outlined),
              title: Text(l.name),
              subtitle: Text(l.personal ? t('Только я') : t('Карта проекта'), style: const TextStyle(fontSize: 11)),
              trailing: app.basemap == 'xyz:${l.id}' ? Icon(Icons.check, color: Gn.of(c).act) : null,
              onTap: () => Navigator.pop(c, 'xyz:${l.id}'),
            ),
        ]),
      ),
    );
    if (id != null) app.setBasemap(id);
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final g = Gn.of(context);
    return ListenableBuilder(
      listenable: Listenable.merge([app.sync, app, app.tracker]),
      builder: (context, _) => FutureBuilder(
        future: Future.wait([app.db.list('project'), app.db.list('record'), app.db.list('layer')]),
        builder: (context, snap) {
          if (!snap.hasData) return const Center(child: CircularProgressIndicator());
          final projects = snap.data![0];
          final project = currentProjectOf(app, projects);
          final records = snap.data![1].where((r) => project != null && r.ws == project.ws && r.data['project'] == project.id).toList();
          final points = SketchPoint.of(records);
          // Слои с сайта: проекта и мои личные; свои карты XYZ — в выборе подложки
          final all = layersOf(snap.data![2], project?.id, app.email);
          final custom = all.where((l) => l.isXyz && (l.url ?? '').isNotEmpty).toList();
          final siteLayers = all.where((l) => !l.isXyz).toList();
          _loadRasters(siteLayers);
          final vectors = [for (final l in siteLayers) if (l.isVector && _isOn(l)) l];
          final rasters = [
            for (final l in siteLayers)
              if (l.isRaster && _isOn(l) && _rasterFiles[l.image] != null) (layer: l, file: _rasterFiles[l.image]!),
          ];
          final profiles = Profiles.of(project);
          final picked = profiles?.done(records.map((r) => r.data)) ?? const <String>{};
          // Маршруты проекта: трек, а без трека — линия по точкам (пунктир). Идущая запись — живой трек.
          final tracks = <GnTrack>[
            for (final r in records.where((r) => isRoute(r.data)))
              if (app.tracker.isFor(r.ws, r.id))
                GnTrack(app.tracker.line)
              else if (routeLine(r.data, routePoints(records, r.id)).length >= 2)
                GnTrack(routeLine(r.data, routePoints(records, r.id)), dashed: lineOf(r.data['track']).length < 2),
          ];
          final offline = app.sync.state == SyncState.offline;
          final me = _me ?? Locator.recent;
          final key = project == null ? '' : '${project.ws}/${project.id}';
          if (_shownProject != null && _shownProject != key) {
            WidgetsBinding.instance.addPostFrameCallback((_) => _fit(project, points, me));
          }
          _shownProject = key;
          final basemap = Basemap.byId(app.basemap, custom);
          final wide = isWide(context);
          return Stack(children: [
            Positioned.fill(
              child: GnMap(
                controller: _map,
                project: _showArea ? project : null,
                points: _showPoints ? points : const [],
                tracks: _showPoints ? tracks : const [],
                me: app.tracker.active && app.tracker.lastFix != null ? app.tracker.lastFix : me,
                selected: _selected,
                basemap: basemap,
                layers: vectors,
                rasters: rasters,
                profiles: _showProfiles ? profiles : null,
                picked: picked,
                padding: wide ? const EdgeInsets.fromLTRB(340, 40, 40, 40) : const EdgeInsets.fromLTRB(40, 140, 40, 120),
                onTapPoint: (p) => setState(() => _selected = p),
                onTapLatLng: (ll) => _tapPicket(ll, profiles, records, picked),
                onTapMap: () => setState(() => _selected = null),
              ),
            ),
            if (wide)
              // Планшет (TabMap): панель проекта, подложек и слоёв слева
              Positioned(
                left: 14,
                top: 14,
                bottom: 14,
                width: 300,
                child: SafeArea(child: _sidePanel(context, projects, project, points, basemap, offline, custom, siteLayers, profiles, picked)),
              )
            else
            SafeArea(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(12, 8, 12, 0),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Row(children: [
                    Expanded(
                      child: GnCard(
                        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                        onTap: projects.isEmpty
                            ? null
                            : () async {
                                final p = await pickProject(context, projects);
                                if (p != null) {
                                  await app.setCurrentProject(p.ws, p.id);
                                  setState(() => _selected = null);
                                }
                              },
                        child: Row(children: [
                          Icon(Icons.folder_outlined, size: 20, color: g.mu),
                          const SizedBox(width: 8),
                          Expanded(child: Text(project == null ? t('Проект не выбран') : projectTitle(project), maxLines: 1, overflow: TextOverflow.ellipsis)),
                          Icon(Icons.expand_more, size: 20, color: g.mu),
                        ]),
                      ),
                    ),
                    const SizedBox(width: 8),
                    const ProfileButton(),
                  ]),
                  const SizedBox(height: 8),
                  Wrap(spacing: 8, runSpacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: [
                    GnChip(label: basemap.id.startsWith('xyz:') ? basemap.name : basemapName(basemap), icon: Icons.layers_outlined, trailing: Icons.expand_more, onTap: () => _pickBasemap(custom)),
                    if (siteLayers.isNotEmpty || profiles != null)
                      GnChip(
                        label: t('Слои {n}', {'n': siteLayers.where(_isOn).length + (profiles != null && _showProfiles ? 1 : 0)}),
                        icon: Icons.stacked_line_chart,
                        trailing: Icons.expand_more,
                        onTap: () => _layersSheet(siteLayers, profiles, picked),
                      ),
                    Pill(plural(points.length, 'точка', 'точки', 'точек')),
                    if (offline) Pill(t('Офлайн'), tone: PillTone.warn, icon: Icons.cloud_off_outlined),
                  ]),
                  if (offline)
                    Padding(
                      padding: const EdgeInsets.only(top: 6),
                      child: Text(t('Офлайн — видны участки, которые уже открывали с интернетом'),
                          style: TextStyle(fontSize: 12, color: g.wn, fontWeight: FontWeight.w600)),
                    ),
                ]),
              ),
            ),
            Positioned(
              right: 12,
              bottom: _selected == null ? 24 : 200,
              child: Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                _RoundButton(icon: Icons.fit_screen_outlined, onTap: () => _fit(project, points, me), tooltip: t('Весь район')),
                const SizedBox(height: 10),
                _RoundButton(icon: _locating ? null : Icons.my_location, onTap: _locating ? null : _locate),
                const SizedBox(height: 10),
                FilledButton.icon(
                  onPressed: () => openNewRecord(context),
                  icon: const Icon(Icons.add),
                  label: Text(t('Точка')),
                ),
              ]),
            ),
            if (_selected != null)
              Positioned(left: wide ? null : 0, right: wide ? 14 : 0, bottom: wide ? 14 : 0, width: wide ? 340 : null, child: _PointCard(point: _selected!, project: project, me: me, onClose: () => setState(() => _selected = null))),
          ]);
        },
      ),
    );
  }

  /// Слои с сайта и профили: включить / выключить, показать на карте
  List<Widget> _layerRows(List<MapLayer> layers, Profiles? profiles, Set<String> picked, void Function(VoidCallback) refresh) {
    final g = Gn.of(context);
    Widget row(Color color, String title, String sub, bool on, ValueChanged<bool> set, {VoidCallback? zoom}) => Padding(
          padding: const EdgeInsets.symmetric(vertical: 4),
          child: Row(children: [
            Container(width: 12, height: 12, decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(3))),
            const SizedBox(width: 10),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(title, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w600)),
                if (sub.isNotEmpty) Text(sub, style: TextStyle(fontSize: 12, color: g.mu)),
              ]),
            ),
            if (zoom != null) IconButton(onPressed: zoom, icon: const Icon(Icons.center_focus_strong_outlined, size: 20), tooltip: t('Показать')),
            Switch(value: on, onChanged: set),
          ]),
        );
    return [
      if (profiles != null)
        row(profileColor, t('Профили опробования'), t('отобрано {n} из {total}', {'n': picked.length, 'total': profiles.total}), _showProfiles, (v) {
          setState(() => _showProfiles = v);
          refresh(() {});
        }),
      for (final l in layers)
        row(l.format == 'tif' ? const Color(0xFF8B949E) : l.color, l.name, l.summary(), _isOn(l), (v) {
          _setOn(l, v);
          refresh(() {});
        }, zoom: () {
          final pts = l.extent();
          if (pts.length >= 2) _map.fitCamera(CameraFit.bounds(bounds: LatLngBounds.fromPoints(pts), padding: const EdgeInsets.all(40), maxZoom: 17));
        }),
    ];
  }

  Future<void> _layersSheet(List<MapLayer> layers, Profiles? profiles, Set<String> picked) => showModalBottomSheet<void>(
        context: context,
        isScrollControlled: true,
        builder: (c) => StatefulBuilder(
          builder: (c, refresh) => SafeArea(
            child: ConstrainedBox(
              constraints: BoxConstraints(maxHeight: MediaQuery.of(c).size.height * .7),
              child: ListView(shrinkWrap: true, padding: const EdgeInsets.fromLTRB(20, 0, 12, 12), children: [
                Text(t('Слои'), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
                const SizedBox(height: 4),
                Text(t('Карты добавляются на сайте — в приложении они появляются после синхронизации.'), style: TextStyle(fontSize: 12, color: Gn.of(c).mu)),
                const SizedBox(height: 8),
                ..._layerRows(layers, profiles, picked, refresh),
              ]),
            ),
          ),
        ),
      );

  Widget _sidePanel(BuildContext context, List<Obj> projects, Obj? project, List<SketchPoint> points, Basemap basemap, bool offline, List<MapLayer> custom, List<MapLayer> siteLayers, Profiles? profiles, Set<String> picked) {
    final app = AppScope.of(context);
    final g = Gn.of(context);
    final km2 = project == null ? null : projectKm2(project);
    Widget layer(Color color, String title, String sub, bool on, ValueChanged<bool> set) => Padding(
          padding: const EdgeInsets.symmetric(vertical: 4),
          child: Row(children: [
            Container(width: 12, height: 12, decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(3))),
            const SizedBox(width: 10),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(title, style: const TextStyle(fontWeight: FontWeight.w600)),
                if (sub.isNotEmpty) Text(sub, style: TextStyle(fontSize: 12, color: g.mu)),
              ]),
            ),
            Switch(value: on, onChanged: set),
          ]),
        );
    return Material(
      color: g.sf,
      elevation: 3,
      shadowColor: Colors.black26,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16), side: BorderSide(color: g.bd)),
      clipBehavior: Clip.antiAlias,
      child: ListView(padding: const EdgeInsets.all(14), children: [
        H2(t('Проект')),
        const SizedBox(height: 8),
        OutlinedButton(
          style: OutlinedButton.styleFrom(alignment: Alignment.centerLeft, padding: const EdgeInsets.symmetric(horizontal: 12)),
          onPressed: projects.isEmpty
              ? null
              : () async {
                  final p = await pickProject(context, projects);
                  if (p != null) {
                    await app.setCurrentProject(p.ws, p.id);
                    setState(() => _selected = null);
                  }
                },
          child: Row(children: [
            Expanded(child: Text(project == null ? t('Проект не выбран') : projectTitle(project), maxLines: 1, overflow: TextOverflow.ellipsis)),
            const Icon(Icons.expand_more, size: 20),
          ]),
        ),
        if (offline) ...[
          const SizedBox(height: 10),
          Text(t('Офлайн — видны участки, которые уже открывали с интернетом'), style: TextStyle(fontSize: 12, color: g.wn, fontWeight: FontWeight.w600)),
        ],
        const SizedBox(height: 16),
        H2(t('Подложка')),
        const SizedBox(height: 8),
        GridView.count(
          crossAxisCount: 2,
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          mainAxisSpacing: 8,
          crossAxisSpacing: 8,
          childAspectRatio: 3.2,
          children: [
            for (final b in [Basemap.scheme, Basemap.satellite, Basemap.topo, Basemap.geology])
              GnChip(label: basemapName(b), on: basemap.id == b.id, onTap: () => app.setBasemap(b.id)),
            for (final l in custom) GnChip(label: l.name, on: basemap.id == 'xyz:${l.id}', onTap: () => app.setBasemap('xyz:${l.id}')),
          ],
        ),
        const SizedBox(height: 16),
        H2(t('Слои проекта')),
        const SizedBox(height: 4),
        layer(const Color(0xFF1E9650), t('Записи'), plural(points.length, 'точка', 'точки', 'точек'), _showPoints, (v) => setState(() => _showPoints = v)),
        layer(areaColor, t('Район работ'), km2 == null ? t('не задан') : fmtKm2(km2), _showArea, (v) => setState(() => _showArea = v)),
        if (siteLayers.isNotEmpty || profiles != null) ...[
          const SizedBox(height: 12),
          H2(t('Слои с сайта')),
          const SizedBox(height: 4),
          ..._layerRows(siteLayers, profiles, picked, (_) {}),
        ],
      ]),
    );
  }
}

class _RoundButton extends StatelessWidget {
  const _RoundButton({required this.icon, this.onTap, this.tooltip});
  final IconData? icon;
  final VoidCallback? onTap;
  final String? tooltip;

  @override
  Widget build(BuildContext context) {
    final g = Gn.of(context);
    return Material(
      color: g.sf,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12), side: BorderSide(color: g.bd)),
      child: InkWell(
        borderRadius: BorderRadius.circular(12),
        onTap: onTap,
        child: SizedBox(
          width: 44,
          height: 44,
          child: icon == null
              ? const Padding(padding: EdgeInsets.all(12), child: CircularProgressIndicator(strokeWidth: 2))
              : Icon(icon, color: const Color(0xFF2F6FDB)),
        ),
      ),
    );
  }
}

/// Карточка выбранной точки (низ экрана)
class _PointCard extends StatelessWidget {
  const _PointCard({required this.point, required this.project, required this.me, required this.onClose});
  final SketchPoint point;
  final Obj? project;
  final Fix? me;
  final VoidCallback onClose;

  @override
  Widget build(BuildContext context) {
    final g = Gn.of(context);
    final r = point.record;
    final d = r.data;
    final date = recordDate(d);
    final inArea = inProjectArea(project, point.lat, point.lon);
    final ms = recordMeasurements(d);
    final dist = me == null ? null : distanceM(me!.lat, me!.lon, point.lat, point.lon);
    return Container(
      decoration: BoxDecoration(
        color: g.sf,
        borderRadius: const BorderRadius.vertical(top: Radius.circular(20)),
        border: Border(top: BorderSide(color: g.bd)),
        boxShadow: [BoxShadow(color: Colors.black.withValues(alpha: .1), blurRadius: 16)],
      ),
      padding: const EdgeInsets.fromLTRB(16, 14, 8, 16),
      child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          TypeBadge(d['type'] as String?),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('${r.id} · ${typeShort(d['type'])}', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 16)),
              Text([recordLine(d), if (date != null) fmtTime(date)].where((s) => s.isNotEmpty).join(' · '),
                  maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 13, color: g.mu)),
            ]),
          ),
          IconButton(onPressed: onClose, icon: const Icon(Icons.close)),
        ]),
        const SizedBox(height: 8),
        Wrap(spacing: 8, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: [
          if (inArea == true) Pill(t('в районе'), tone: PillTone.ok),
          if (inArea == false) Pill(t('вне района'), tone: PillTone.danger),
          if (ms.isNotEmpty) Text(measurementText(ms.first), style: TextStyle(fontSize: 12, color: g.mu)),
          if (dist != null) Text(dist < 1000 ? t('{x} м от вас', {'x': dist.round()}) : t('{x} км от вас', {'x': fmtNum(dist / 1000)}), style: TextStyle(fontSize: 12, color: g.mu)),
        ]),
        const SizedBox(height: 12),
        Padding(
          padding: const EdgeInsets.only(right: 8),
          child: FilledButton(
            style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(48)),
            onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => RecordViewScreen(ws: r.ws, id: r.id))),
            child: Text(t('Открыть')),
          ),
        ),
      ]),
    );
  }
}

/// Открыть вкладку «Карта»
void goMap(BuildContext context) => Shell.goTab(context, 2);
