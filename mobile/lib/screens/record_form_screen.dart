import 'dart:async';

import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';
import 'package:latlong2/latlong.dart';
import 'package:material_ui/material_ui.dart';
import '../i18n.dart';

import '../app_state.dart';
import '../config.dart';
import '../local_db.dart';
import '../location.dart';
import '../main.dart';
import '../model.dart';
import '../record_types.dart';
import '../tracking.dart';
import '../map_layers.dart';
import '../theme.dart';
import '../files.dart';
import '../sketch.dart';
import '../widgets/area_sketch.dart';
import '../widgets/gn_map.dart';
import '../widgets/media.dart';
import '../widgets/stereonet.dart';
import 'sketch_screen.dart';
import 'track_draw_screen.dart';
import '../widgets/ui.dart';
import 'home_screen.dart';
import 'record_view_screen.dart';

/// Новая запись: в текущем проекте (или выбранном), нужного типа. true — запись сохранена.
/// route — следующая точка этого маршрута (проект и номер точки подставляются, как на сайте).
Future<bool> openNewRecord(BuildContext context, {String? type, Obj? project, String? summary, Obj? route, ({int no, int k})? picket}) async {
  final app = AppScope.of(context);
  final projects = await app.db.list('project');
  if (!context.mounted) return false;
  final p = route == null ? project ?? currentProjectOf(app, projects) : projects.where((x) => x.ws == route.ws && x.id == route.data['project']).firstOrNull;
  if (p == null) {
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(t('Нет проекта — создайте его на сайте app.geonote.uz'))));
    return false;
  }
  return await Navigator.push<bool>(
        context,
        MaterialPageRoute(builder: (_) => RecordFormScreen(ws: p.ws, project: p, type: route != null ? 'outcrop' : (picket != null ? 'sample' : type), summary: summary, route: route, picket: picket)),
      ) ??
      false;
}

/// Форма записи (макет MobNew). Разделы — по типу записи, как на сайте (lib/record-types.js):
/// обнажение, замер (прибор, склонение, средние), образец, скважина (бурение, разрез),
/// маршрут (сведения, трек GPS, точки). Сохраняется на телефоне, на сервер — при синхронизации.
/// Поля, которых форма не знает, не теряются.
class RecordFormScreen extends StatefulWidget {
  const RecordFormScreen({super.key, required this.ws, this.record, this.project, this.type, this.summary, this.route, this.picket});
  final String ws;
  final Obj? record;
  final Obj? project;
  final String? type;
  /// Текст быстрой записи с главной — в «Описание»
  final String? summary;
  /// Новая точка этого маршрута
  final Obj? route;
  /// Новая проба на пикете профиля опробования (координаты — пикета)
  final ({int no, int k})? picket;

  @override
  State<RecordFormScreen> createState() => _RecordFormScreenState();
}

class _RecordFormScreenState extends State<RecordFormScreen> with TickerProviderStateMixin {
  late final Map<String, dynamic> _data;
  late String _type;
  late String _date;
  String? _projectId;
  String? _id;
  Map<String, dynamic>? _coords;
  bool _coordsChanged = false; // координаты заменены GPS или вручную
  int? _profileNo; // профиль опробования и пикет (lib/map_layers.dart Profiles)
  int? _picket;
  late List<Map<String, dynamic>> _rocks;
  late List<Map<String, dynamic>> _ms;
  late List<Map<String, dynamic>> _samples;
  late List<Map<String, dynamic>> _photos;
  late List<Map<String, dynamic>> _sketches;
  bool _busyMedia = false;
  final _place = TextEditingController();
  final _unit = TextEditingController();
  final _contacts = TextEditingController();
  final _summary = TextEditingController();
  List<Obj> _projects = [];
  List<Obj> _records = []; // записи пространства — маршруты, точки, номера
  bool _locating = false;
  bool _dirty = false;
  bool _saving = false;
  /// Черновик уже записан на телефон (для записи трека нового маршрута)
  bool _stored = false;
  late TabController _tabs;

  // Замер
  String? _instrument;
  String _azRef = 'magnetic';
  final _decl = TextEditingController();
  bool _remembered = false;

  // Скважина
  String? _drillMethod;
  String? _endDate;
  final _wellNo = TextEditingController();
  final _rig = TextEditingController();
  final _diameter = TextEditingController();
  final _incl = TextEditingController();
  final _wellAz = TextEditingController();
  final _depthPlan = TextEditingController();
  final _depth = TextEditingController();
  final _waterFound = TextEditingController();
  final _waterLevel = TextEditingController();
  late List<Map<String, dynamic>> _intervals;
  int? _badInterval;

  // Маршрут
  final _routeNo = TextEditingController();
  final _crew = TextEditingController();
  final _goal = TextEditingController();
  final _weather = TextEditingController();
  final _trackKm = TextEditingController();
  late List<List<double>> _track;
  /// Строки точек: {id, recId, type, lat, lon, rock, interval}
  List<Map<String, dynamic>> _points = [];
  bool _pointsLoaded = false;

  // Точка маршрута
  String? _routeId;
  final _routePoint = TextEditingController();
  final _interval = TextEditingController();

  List<TextEditingController> get _controllers => [
        _place, _unit, _contacts, _summary, _decl, _wellNo, _rig, _diameter, _incl, _wellAz, _depthPlan, _depth, _waterFound,
        _waterLevel, _routeNo, _crew, _goal, _weather, _trackKm, _routePoint, _interval,
      ];

  bool get _isNew => widget.record == null;
  bool get _route => _type == 'route';
  bool get _well => _type == 'well';
  bool get _special => _well || _route;
  List<String> get _tabKeys => ['station', ...layoutOf(_type)];

  @override
  void initState() {
    super.initState();
    _data = Map<String, dynamic>.from(widget.record?.data ?? {});
    _type = _data['type'] as String? ?? widget.type ?? 'outcrop';
    _date = _data['date'] as String? ?? nowLocal();
    _projectId = _data['project'] as String? ?? widget.project?.id;
    _id = widget.record?.id;
    _coords = _data['coords'] == null ? null : Map<String, dynamic>.from(_data['coords'] as Map);
    _profileNo = (_data['profileNo'] as num?)?.toInt() ?? widget.picket?.no;
    _picket = (_data['picket'] as num?)?.toInt() ?? widget.picket?.k;
    _rocks = recordRocks(_data);
    _ms = recordMeasurements(_data);
    _samples = recordSamples(_data);
    _photos = ((_data['photos'] as List?) ?? []).map((x) => Map<String, dynamic>.from(x as Map)).toList();
    _sketches = ((_data['sketches'] as List?) ?? []).map((x) => Map<String, dynamic>.from(x as Map)).toList();
    _place.text = localText(_data['place']);
    _unit.text = localText(_data['unit']);
    _contacts.text = localText(_data['contacts']);
    _summary.text = widget.summary ?? localText(_data['summary']);
    // Замер
    _instrument = instruments.containsKey(_data['instrument']) ? _data['instrument'] as String : null;
    _azRef = _data['azRef'] == 'true' ? 'true' : 'magnetic';
    _decl.text = _numText(_data['declination']);
    // Скважина
    _drillMethod = drillMethods.containsKey(_data['drillMethod']) ? _data['drillMethod'] as String : null;
    _endDate = _data['endDate'] as String?;
    _wellNo.text = '${_data['wellNo'] ?? ''}';
    _rig.text = localText(_data['rig']);
    _diameter.text = _numText(_data['diameter']);
    _incl.text = _numText(_data['incl']);
    _wellAz.text = _numText(_data['wellAz']);
    _depthPlan.text = _numText(_data['depthPlan']);
    _depth.text = _numText(_data['depth']);
    _waterFound.text = _numText(_data['waterFound']);
    _waterLevel.text = _numText(_data['waterLevel']);
    _intervals = recordIntervals(_data);
    // Маршрут
    _routeNo.text = '${_data['routeNo'] ?? ''}';
    _crew.text = localText(_data['crew']);
    _goal.text = localText(_data['goal']);
    _weather.text = localText(_data['weather']);
    _trackKm.text = _numText(_data['trackKm']);
    _track = lineOf(_data['track']);
    // Точка маршрута
    _routeId = (_data['routeId'] as String?) ?? widget.route?.id;
    _routePoint.text = _numText(_data['routePoint']);
    _interval.text = localText(_data['interval']);
    for (final c in _controllers) {
      c.addListener(() => _dirty = true);
    }
    if ((widget.summary ?? '').isNotEmpty) _dirty = true;
    _tabs = TabController(length: _tabKeys.length, vsync: this);
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  String _numText(Object? v) => v is num ? fmtNum(v, 3) : '';
  double? _n(String s) => double.tryParse(s.trim().replaceAll(',', '.').replaceAll('−', '-').replaceAll(' ', ''));

  Future<void> _load() async {
    final app = AppScope.of(context);
    final projects = await app.db.list('project', where: 'o.ws = ?', args: [widget.ws]);
    final records = await app.db.list('record', where: 'o.ws = ?', args: [widget.ws]);
    final id = _id ?? await app.db.nextRecordId(widget.ws);
    final att = _isNew && _type == 'attitude' ? await app.attitudeDefaults() : null;
    if (!mounted) return;
    setState(() {
      _projects = projects;
      _records = records;
      _id = id;
      if (_route && _isNew) _routeNo.text = '';
      if (_route && !_pointsLoaded) {
        _points = [for (final p in routePoints(records, id)) _rowFromRecord(p)];
        _pointsLoaded = true;
      }
      if (widget.route != null && _isNew && _routePoint.text.isEmpty) _routePoint.text = '${nextPointNo(records, widget.route!.id)}';
      if (att != null) _applyAttitudeDefaults(att);
    });
    _dirty = (widget.summary ?? '').isNotEmpty;
    final pk = widget.picket == null ? null : Profiles.of(_project)?.picket(widget.picket!.no, widget.picket!.k);
    if (_isNew && pk != null) {
      setState(() => _setCoordsTo(pk));
    } else if (_isNew && !_route) {
      final recent = Locator.recent;
      if (recent != null) {
        setState(() {
          _coords = recent.toCoords();
          _coordsChanged = true;
        });
      }
      _locate(silent: recent != null);
    }
  }

  void _applyAttitudeDefaults(Map<String, dynamic> att) {
    if (instruments.containsKey(att['instrument'])) _instrument = att['instrument'] as String;
    _azRef = att['azRef'] == 'true' ? 'true' : 'magnetic';
    if (att['declination'] is num) _decl.text = _numText(att['declination']);
    _remembered = true;
  }

  Map<String, dynamic> _rowFromRecord(Obj p) {
    final c = p.data['coords'] as Map?;
    return {
      'id': 'rp${p.id}',
      'recId': p.id,
      'type': p.data['type'] ?? 'outcrop',
      'lat': (c?['lat'] as num?)?.toDouble(),
      'lon': (c?['lon'] as num?)?.toDouble(),
      'rock': localText(p.data['rock']),
      'interval': localText(p.data['interval']),
    };
  }

  @override
  void dispose() {
    _tabs.dispose();
    for (final c in _controllers) {
      c.dispose();
    }
    super.dispose();
  }

  Obj? get _project => _projects.where((p) => p.id == _projectId).firstOrNull ?? widget.project;
  List<Obj> get _others => _records.where((r) => r.id != _id).toList();
  List<Obj> get _projectRoutes => _others.where((r) => isRoute(r.data) && r.data['project'] == _projectId).toList()
    ..sort((a, b) => '${b.data['date']}'.compareTo('${a.data['date']}'));
  Obj? get _parentRoute => _routeId == null ? null : _others.where((r) => r.id == _routeId).firstOrNull ?? widget.route;
  String get _suggestedNo => nextRouteNo(_others, _projectId);

  void _snack(String t) => ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(t)));

  Future<void> _locate({bool silent = false}) async {
    setState(() => _locating = true);
    try {
      final f = await Locator.locate();
      if (mounted) {
        setState(() {
          _coords = f.toCoords();
          _coordsChanged = true;
          _dirty = true;
        });
      }
    } on LocationError catch (e) {
      if (mounted && !silent) _snack(e.message);
    } finally {
      if (mounted) setState(() => _locating = false);
    }
  }

  // ---------- Сохранение ----------

  /// Трек формы; пока по этому маршруту идёт запись — трек из записи GPS
  List<List<double>> get _liveTrack {
    final tr = AppScope.of(context).tracker;
    return _id != null && tr.isFor(widget.ws, _id!) ? tr.line : _track;
  }

  List<List<double>> get _pointsLine => [
        for (final r in _points)
          if (r['lat'] is double && r['lon'] is double) [r['lat'] as double, r['lon'] as double]
      ];

  /// Проверка как на сайте. null — всё верно, иначе — текст ошибки
  String? _validate(bool draft) {
    if (_projectId == null) return t('Выберите проект');
    if (_route) {
      final track = _liveTrack;
      final hasLength = track.length >= 2 || _pointsLine.length >= 2 || (_n(_trackKm.text) ?? 0) > 0;
      if (!draft && !hasLength) return t('Добавьте хотя бы две точки с координатами, трек или длину маршрута.');
      final bad = _points.indexWhere((r) => r['lat'] is! double || r['lon'] is! double);
      if (!draft && bad >= 0) return t('Точка {p}: укажите координаты.', {'p': pointLabel(bad + 1)});
    }
    if (_type == 'attitude' && _decl.text.trim().isNotEmpty) {
      final d = _n(_decl.text);
      if (d == null || d.abs() > 30) return t('Магнитное склонение — число от −30 до +30°.');
    }
    if (_well) {
      final j = badInterval(_intervals);
      if (j >= 0) {
        setState(() => _badInterval = j);
        return t('Интервал № {n}: глубина «от» должна быть меньше «до», интервалы не должны перекрываться.', {'n': j + 1});
      }
    }
    return null;
  }

  Map<String, dynamic> _collect(AppState app, {required bool draft}) {
    final rocks = _rocks.where((x) => localText(x['name']).isNotEmpty || x['share'] != null).toList();
    final first = rocks.isEmpty ? <String, dynamic>{} : {for (final k in rockFields) k: rocks.first[k]};
    final attitude = _type == 'attitude';
    final track = _route ? thinLine(_liveTrack) : <List<double>>[];
    final byPoints = _route ? _pointsLine : <List<double>>[];
    final start = track.isNotEmpty ? track.first : (byPoints.isNotEmpty ? byPoints.first : null);
    final intervals = _well ? ([..._intervals]..sort((a, b) => ((a['from'] as num?) ?? 0).compareTo((b['from'] as num?) ?? 0))) : <Map<String, dynamic>>[];
    final incl = _n(_incl.text);
    final data = <String, dynamic>{
      ..._data,
      'type': _type,
      'date': _date,
      'project': _projectId,
      'author': _data['author'] ?? app.email,
      // Координаты маршрута — начало трека (или первая точка)
      'coords': _route ? (start == null ? null : {'lat': start[0], 'lon': start[1], 'acc': null, 'alt': null}) : _coords,
      // Координаты с GPS — в WGS 84; введённые на сайте в СК-42 сохраняются как были
      'datum': _route || _coordsChanged ? 'wgs84' : (_data['datum'] ?? 'wgs84'),
      'coordsSrc': _route || _coordsChanged ? null : _data['coordsSrc'],
      'place': _place.text.trim(),
      'measurements': _ms,
      'samples': [
        for (final s in _samples) {...s, 'from': _well ? s['from'] : null, 'to': _well ? s['to'] : null}
      ],
      'unit': _unit.text.trim(),
      'contacts': _contacts.text.trim(),
      'summary': _summary.text.trim(),
      'draft': draft,
      // Маршрут
      'track': track.length >= 2 ? track : null,
      'trackKm': _route ? (track.length >= 2 ? kmOf(track) : byPoints.length >= 2 ? kmOf(byPoints) : _n(_trackKm.text)) : null,
      'routeNo': _route ? (_routeNo.text.trim().isEmpty ? _suggestedNo : _routeNo.text.trim()) : null,
      'endDate': _route || _well ? _endDate : null,
      'crew': _route ? _crew.text.trim() : null,
      'goal': _route ? _goal.text.trim() : null,
      'weather': _route ? _weather.text.trim() : null,
      // Профиль опробования и пикет (как на сайте; у маршрута — нет)
      'profileNo': !_route && _profileNo != null && _picket != null ? _profileNo : null,
      'picket': !_route && _profileNo != null && _picket != null ? _picket : null,
      // Точка маршрута
      'routeId': !_route ? _routeId : null,
      'routePoint': !_route && _routeId != null ? (_n(_routePoint.text)?.round() ?? nextPointNo(_others, _routeId!)) : null,
      'interval': !_route && _routeId != null ? _interval.text.trim() : null,
      // Замер
      'instrument': attitude ? _instrument : null,
      'declination': attitude ? _n(_decl.text) : null,
      'azRef': attitude ? _azRef : null,
      // Скважина
      'wellNo': _well && _wellNo.text.trim().isNotEmpty ? _wellNo.text.trim() : null,
      'drillMethod': _well ? _drillMethod : null,
      'rig': _well ? _rig.text.trim() : null,
      'diameter': _well ? _n(_diameter.text) : null,
      'incl': _well ? incl : null,
      'wellAz': _well && incl != 90 ? _n(_wellAz.text) : null,
      'depthPlan': _well ? _n(_depthPlan.text) : null,
      'depth': _well ? _n(_depth.text) : null,
      'waterFound': _well ? _n(_waterFound.text) : null,
      'waterLevel': _well ? _n(_waterLevel.text) : null,
      'intervals': intervals,
      'layers': _well ? intervals.length : null,
      'photos': _photos,
      'sketches': _sketches,
    };
    if (_well) {
      data['rocks'] = <Map<String, dynamic>>[];
      data['rock'] = intervalsSummary(intervals);
      data['details'] = <String, dynamic>{};
    } else if (!_route) {
      data['rocks'] = rocks;
      data['rock'] = rocks.map((x) => localText(x['name'])).where((s) => s.isNotEmpty).join(' · ');
      if ((data['rock'] as String).isEmpty) data['rock'] = null;
      data['details'] = first;
    }
    return data;
  }

  /// Записать на телефон: саму запись и (у маршрута) его точки
  Future<Map<String, dynamic>> _persist(AppState app, {required bool draft}) async {
    final data = _collect(app, draft: draft);
    await app.db.saveLocal('record', widget.ws, _id!, data, opId: app.sync.newOpId());
    if (_route) await _savePoints(app, data, draft);
    if (_type == 'attitude') {
      await app.saveAttitudeDefaults({'instrument': _instrument, 'azRef': _azRef, 'declination': _n(_decl.text)});
    }
    _stored = true;
    return data;
  }

  /// Точки маршрута — обычные записи с routeId / routePoint / interval (как на сайте)
  Future<void> _savePoints(AppState app, Map<String, dynamic> route, bool draft) async {
    final kept = <String>{};
    for (var i = 0; i < _points.length; i++) {
      final row = _points[i];
      final n = i + 1;
      final lat = row['lat'] as double?, lon = row['lon'] as double?;
      final c = lat != null && lon != null ? {'lat': lat, 'lon': lon, 'acc': row['acc'], 'alt': row['alt']} : null;
      final recId = row['recId'] as String?;
      final rec = recId == null ? null : await app.db.get('record', widget.ws, recId);
      if (rec != null) {
        kept.add(rec.id);
        final d = Map<String, dynamic>.from(rec.data);
        final old = d['coords'] as Map?;
        final moved = c != null && (old == null || (old['lat'] as num).toStringAsFixed(6) != lat!.toStringAsFixed(6) || (old['lon'] as num).toStringAsFixed(6) != lon!.toStringAsFixed(6));
        final changed = d['routePoint'] != n || localText(d['interval']) != row['interval'] || d['routeId'] != _id || moved;
        if (!changed) continue;
        d['routeId'] = _id;
        d['routePoint'] = n;
        d['interval'] = '${row['interval'] ?? ''}'.trim();
        if (moved) {
          d['coords'] = {...c, 'alt': old?['alt'] ?? c['alt']};
          d['coordsSrc'] = null;
          d['datum'] = 'wgs84';
        }
        await app.db.saveLocal('record', widget.ws, rec.id, d, opId: app.sync.newOpId());
      } else {
        final id = await app.db.nextRecordId(widget.ws);
        final rock = '${row['rock'] ?? ''}'.trim();
        await app.db.saveLocal(
          'record',
          widget.ws,
          id,
          {
            'type': row['type'] ?? 'outcrop',
            'date': row['date'] ?? route['date'],
            'project': route['project'],
            'author': route['author'],
            'coords': c,
            'coordsSrc': null,
            'datum': 'wgs84',
            'place': '',
            'rocks': rock.isEmpty ? [] : [{'id': 'rk${DateTime.now().microsecondsSinceEpoch}', 'name': rock, 'share': null}],
            'rock': rock.isEmpty ? null : rock,
            'details': <String, dynamic>{},
            'measurements': [],
            'samples': [],
            'photos': [],
            'sketches': [],
            'unit': '',
            'contacts': '',
            'summary': '',
            'routeId': _id,
            'routePoint': n,
            'interval': '${row['interval'] ?? ''}'.trim(),
            'draft': draft || c == null,
          },
          opId: app.sync.newOpId(),
        );
        row['recId'] = id;
        kept.add(id);
      }
    }
    // Убранные из списка точки остаются обычными записями
    final all = await app.db.list('record', where: 'o.ws = ?', args: [widget.ws]);
    for (final p in routePoints(all, _id!)) {
      if (kept.contains(p.id)) continue;
      await app.db.saveLocal('record', widget.ws, p.id, {...p.data, 'routeId': null, 'routePoint': null}, opId: app.sync.newOpId());
    }
  }

  Future<void> _save({required bool draft}) async {
    if (_saving || _id == null) return;
    final err = _validate(draft);
    if (err != null) return _snack(err);
    setState(() => _saving = true);
    final app = AppScope.of(context);
    try {
      await _persist(app, draft: draft);
      await app.setCurrentProject(widget.ws, _projectId!);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
    app.sync.soon();
    if (!mounted) return;
    _dirty = false;
    final nav = Navigator.of(context);
    nav.pop(true);
    if (_isNew && !draft) {
      nav.push(MaterialPageRoute(builder: (_) => RecordViewScreen(ws: widget.ws, id: _id!)));
    }
    _snack(draft ? t('Черновик {x} сохранён', {'x': _id}) : t('Запись {x} сохранена', {'x': _id}));
  }

  void _change(VoidCallback f) => setState(() {
        f();
        _dirty = true;
      });

  /// Смена типа — меняются и вкладки (разделы свои у каждого типа)
  void _setType(String ty) {
    if (ty == _type) return;
    final old = _tabs;
    setState(() {
      _type = ty;
      _dirty = true;
      _tabs = TabController(length: _tabKeys.length, vsync: this);
      if (_route && !_pointsLoaded && _id != null) {
        _points = [for (final p in routePoints(_records, _id!)) _rowFromRecord(p)];
        _pointsLoaded = true;
      }
    });
    WidgetsBinding.instance.addPostFrameCallback((_) => old.dispose());
    if (ty == 'attitude' && _instrument == null && _decl.text.isEmpty) {
      AppScope.of(context).attitudeDefaults().then((att) {
        if (att != null && mounted) setState(() => _applyAttitudeDefaults(att));
      });
    }
  }

  // ---------- Вкладки ----------

  String _tabTitle(String k) => switch (k) {
        'station' => _route ? t('Маршрут') : t('Станция'),
        'rock' => _rocks.isEmpty ? t('Породы') : t('Породы {n}', {'n': _rocks.length}),
        'measurements' => _ms.isEmpty ? t('Замеры') : t('Замеры {n}', {'n': _ms.length}),
        'samples' => _samples.isEmpty ? t('Образцы') : t('Образцы {n}', {'n': _samples.length}),
        'photos' => _mediaTitle(),
        'summary' => _route ? t('Итоги') : t('Описание'),
        'well' => t('Бурение'),
        'lithology' => _intervals.isEmpty ? t('Разрез') : t('Разрез {n}', {'n': _intervals.length}),
        'track' => _points.isEmpty ? t('Трек и точки') : t('Трек и точки {n}', {'n': _points.length}),
        _ => k,
      };

  Widget _tabBody(String k) => switch (k) {
        'station' => _station(),
        'rock' => _tabList(_rocksTabItems()),
        'measurements' => _tabList(_measurementsTabItems()),
        'samples' => _samplesTab(),
        'photos' => _tabList(_mediaTabItems()),
        'summary' => _description(),
        'well' => _tabList(_wellItems()),
        'lithology' => _tabList(_lithologyItems()),
        'track' => _trackTab(),
        _ => const SizedBox(),
      };

  @override
  Widget build(BuildContext context) {
    final g = Gn.of(context);
    final keys = _tabKeys;
    return PopScope(
      canPop: !_dirty,
      onPopInvokedWithResult: (didPop, _) async {
        if (didPop) return;
        final leave = await showDialog<bool>(
          context: context,
          builder: (c) => AlertDialog(
            title: Text(t('Выйти без сохранения?')),
            content: Text(t('Изменения в записи пропадут.')),
            actions: [
              TextButton(onPressed: () => Navigator.pop(c, false), child: Text(t('Остаться'))),
              TextButton(onPressed: () => Navigator.pop(c, true), child: Text(t('Выйти'), style: TextStyle(color: Gn.of(c).dg))),
            ],
          ),
        );
        if (leave == true && context.mounted) {
          _dirty = false;
          Navigator.pop(context, _stored);
        }
      },
      child: Scaffold(
        appBar: AppBar(
          titleSpacing: 0,
          title: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(_isNew ? (widget.route != null ? t('Новая точка маршрута') : t('Новая запись')) : _id!, style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
            Text(
              [if (_id != null && _isNew) _id!, typeName(_type), if (_project != null) projectTitle(_project!)].join(' · '),
              style: TextStyle(fontSize: 12, color: g.mu, fontWeight: FontWeight.w400),
            ),
          ]),
          bottom: TabBar(
            key: ValueKey('tabs-$_type'),
            controller: _tabs,
            isScrollable: true,
            tabAlignment: TabAlignment.start,
            labelColor: g.tx,
            unselectedLabelColor: g.mu,
            indicatorColor: g.ac,
            dividerColor: g.bd,
            labelStyle: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
            tabs: [for (final k in keys) Tab(text: _tabTitle(k))],
          ),
        ),
        bottomNavigationBar: BottomBar(children: [
          Expanded(
            flex: 2,
            child: OutlinedButton(onPressed: _saving ? null : () => _save(draft: true), child: Text(t('Черновик'))),
          ),
          Expanded(
            flex: 3,
            child: FilledButton(onPressed: _saving ? null : () => _save(draft: false), child: Text(_route ? t('Сохранить маршрут') : t('Сохранить запись'))),
          ),
        ]),
        body: TabBarView(
          key: ValueKey('views-$_type'),
          controller: _tabs,
          children: [for (final k in keys) _tabBody(k)],
        ),
      ),
    );
  }

  // ---------- Станция ----------

  // Телефон — по одной вкладке, планшет — «Станция» в две колонки (макет TabNew)
  bool get _wideForm => MediaQuery.sizeOf(context).width >= 900;

  Widget _tabList(List<Widget> children) => ListView(padding: const EdgeInsets.all(16), children: children);

  Widget _station() {
    if (!_wideForm || _route) return _tabList(_stationItems());
    final lat = (_coords?['lat'] as num?)?.toDouble(), lon = (_coords?['lon'] as num?)?.toDouble();
    final here = lat == null || lon == null
        ? <SketchPoint>[]
        : [SketchPoint(Obj(entity: 'record', ws: widget.ws, id: _id ?? '', version: 0, data: {'type': _type}), lat, lon, typeColor(_type))];
    return SingleChildScrollView(
      padding: const EdgeInsets.all(20),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Expanded(
          flex: 3,
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            ..._stationItems(),
            if (!_special) ...[const SizedBox(height: 16), ..._rocksTabItems(), const SizedBox(height: 12), ..._measurementsTabItems()],
          ]),
        ),
        const SizedBox(width: 16),
        Expanded(
          flex: 2,
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(14),
              child: SizedBox(
                height: 240,
                child: GnMap(
                  key: ValueKey('${lat}_$lon'),
                  project: _project,
                  points: here,
                  interactive: false,
                  basemap: Basemap.byId(AppScope.of(context).basemap),
                  padding: const EdgeInsets.all(24),
                ),
              ),
            ),
            const SizedBox(height: 12),
            GnCard(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: _mediaTabItems())),
          ]),
        ),
      ]),
    );
  }

  Widget _projectAndType() => Row(children: [
        Expanded(
          child: FormSelect(
            label: t('Проект'),
            value: _project == null ? '—' : projectTitle(_project!),
            onTap: widget.route != null
                ? null
                : () async {
                    final p = await pickProject(context, _projects);
                    if (p != null) {
                      _change(() {
                        _projectId = p.id;
                        _profileNo = null;
                        _picket = null;
                        // Маршрут другого проекта — точка отвязывается
                        if (_parentRoute != null && _parentRoute!.data['project'] != p.id) {
                          _routeId = null;
                          _routePoint.text = '';
                        }
                      });
                    }
                  },
          ),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: FormSelect(
            label: t('Тип'),
            value: typeShort(_type),
            dot: typeColor(_type),
            // Тип маршрута с точками и точки маршрута не меняем — связи потеряются
            onTap: (!_isNew && _type == 'route') || widget.route != null ? null : _pickType,
          ),
        ),
      ]);

  List<Widget> _stationItems() {
    final date = DateTime.tryParse(_date);
    if (_route) {
      final end = DateTime.tryParse(_endDate ?? '');
      final dur = durationText(_date, _endDate);
      return <Widget>[
        _projectAndType(),
        const SizedBox(height: 12),
        Row(children: [
          Expanded(child: FormSelect(label: t('Начало'), value: date == null ? _date : fmtDateTime(date), onTap: () => _pickDate(_date, (v) => _date = v))),
          const SizedBox(width: 10),
          Expanded(
            child: FormSelect(
              label: t('Окончание'),
              value: end == null ? '—' : fmtDateTime(end),
              onTap: () => _pickDate(_endDate ?? _date, (v) => _endDate = v),
              onClear: _endDate == null ? null : () => _change(() => _endDate = null),
            ),
          ),
        ]),
        if (dur != null) Padding(padding: const EdgeInsets.only(top: 6), child: Text(t('Продолжительность: {x}', {'x': dur}), style: TextStyle(fontSize: 12, color: Gn.of(context).mu))),
        const SizedBox(height: 12),
        _field(_routeNo, t('Номер маршрута'), hint: _suggestedNo),
        _field(_crew, t('Исполнители'), hint: t('Кто прошёл маршрут')),
        _field(_weather, t('Погода и условия'), hint: t('ясно, +14 °C, снег на склонах')),
        _field(_goal, t('Цель и задачи'), hint: t('Что нужно проследить, закартировать, опробовать'), lines: 2),
        _label(t('Место, привязка')),
        TextField(controller: _place, minLines: 2, maxLines: 5, decoration: InputDecoration(hintText: t('Район маршрута, привязка к местности'))),
      ];
    }
    return <Widget>[
      _coordsCard(),
      const SizedBox(height: 12),
      _projectAndType(),
      const SizedBox(height: 12),
      FormSelect(label: _well ? t('Начало бурения') : t('Дата и время'), value: date == null ? _date : fmtDateTime(date), onTap: () => _pickDate(_date, (v) => _date = v)),
      const SizedBox(height: 12),
      _label(t('Место, привязка')),
      TextField(controller: _place, minLines: 2, maxLines: 5, decoration: InputDecoration(hintText: t('Правый борт сая, 300 м выше моста…'))),
      if (Profiles.of(_project) != null) ...[const SizedBox(height: 12), _picketCard(Profiles.of(_project)!)],
      if (_projectRoutes.isNotEmpty || _routeId != null) ...[const SizedBox(height: 12), _routePointCard()],
    ];
  }

  // ---------- Профиль опробования ----------

  void _setCoordsTo(LatLng p) {
    _coords = {'lat': double.parse(p.latitude.toStringAsFixed(6)), 'lon': double.parse(p.longitude.toStringAsFixed(6)), 'acc': null, 'alt': null};
    _coordsChanged = true;
  }

  String _dist(double m) => m < 1000 ? '${m.round()} ${unitM()}' : '${fmtNum(m / 1000, 2)} ${unitKm()}';

  /// Профиль и пикет: выбор, «Координаты пикета», подсказки (как на сайте, RecordForm)
  Widget _picketCard(Profiles pr) {
    final g = Gn.of(context);
    final lat = (_coords?['lat'] as num?)?.toDouble(), lon = (_coords?['lon'] as num?)?.toDouble();
    final line = pr.find(_profileNo);
    final pk = pr.picket(_profileNo, _picket);
    final d = lat == null || lon == null || pk == null ? null : pr.distanceTo(_profileNo, _picket, lat, lon);
    final taken = pk == null
        ? null
        : _others
            .where((r) => r.data['project'] == _projectId && r.data['profileNo'] == _profileNo && r.data['picket'] == _picket)
            .firstOrNull;
    final near = line == null && lat != null && lon != null ? pr.nearest(lat, lon) : null;
    Widget hint(String text, {Color? color}) => Padding(padding: const EdgeInsets.only(top: 8), child: Text(text, style: TextStyle(fontSize: 12, color: color ?? g.mu)));
    return GnCard(
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        H2(t('Профиль опробования')),
        const SizedBox(height: 10),
        Row(children: [
          Expanded(
            child: FormSelect(
              label: t('Профиль'),
              value: line == null ? '—' : '${pr.label(line.no)} · ${fmtM(line.m)} ${unitM()}',
              onTap: () => _pickProfile(pr),
              onClear: line == null ? null : () => _change(() {
                    _profileNo = null;
                    _picket = null;
                  }),
            ),
          ),
          if (line != null) ...[
            const SizedBox(width: 10),
            Expanded(
              child: FormSelect(
                label: t('Пикет'),
                value: _picket == null ? '—' : t('ПК {k} · {m} м', {'k': _picket, 'm': fmtM(_picket! * pr.step)}),
                onTap: () => _pickPicket(pr, line),
              ),
            ),
          ],
        ]),
        if (pk != null) ...[
          const SizedBox(height: 10),
          OutlinedButton.icon(onPressed: () => _change(() => _setCoordsTo(pk)), icon: const Icon(Icons.place_outlined, size: 18), label: Text(t('Координаты пикета'))),
        ],
        if (taken != null) hint(t('На этом пикете уже есть запись {id}.', {'id': taken.id}), color: g.wn),
        if (d != null)
          hint(d > pr.nearM ? t('Точка в {d} от пикета — проверьте координаты или выберите другой пикет.', {'d': _dist(d)}) : t('Точка в {d} от пикета.', {'d': _dist(d)}),
              color: d > pr.nearM ? g.dg : null),
        if (line == null && near != null && near.d <= pr.nearM)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Row(children: [
              Expanded(child: Text(t('Ближайший пикет: {p}, {d}.', {'p': '${pr.label(near.no)} · ${t('ПК {k}', {'k': near.k})}', 'd': _dist(near.d)}), style: TextStyle(fontSize: 12, color: g.mu))),
              TextButton(onPressed: () => _change(() {
                    _profileNo = near.no;
                    _picket = near.k;
                  }), child: Text(t('Привязать'))),
            ]),
          )
        else if (line == null)
          hint(t('Если проба взята на профиле, выберите профиль и пикет — запись отметится в ходе опробования.')),
      ]),
    );
  }

  Future<void> _pickProfile(Profiles pr) async {
    final no = await showModalBottomSheet<int>(
      context: context,
      isScrollControlled: true,
      builder: (c) => SafeArea(
        child: ConstrainedBox(
          constraints: BoxConstraints(maxHeight: MediaQuery.of(c).size.height * .7),
          child: ListView(shrinkWrap: true, children: [
            for (final l in [...pr.lines]..sort((a, b) => a.no.compareTo(b.no)))
              ListTile(
                leading: const Icon(Icons.timeline, color: profileColor),
                title: Text('${pr.label(l.no)} · ${fmtM(l.m)} ${unitM()}'),
                subtitle: Text(plural(l.points.length, 'пикет', 'пикета', 'пикетов')),
                trailing: _profileNo == l.no ? Icon(Icons.check, color: Gn.of(c).act) : null,
                onTap: () => Navigator.pop(c, l.no),
              ),
          ]),
        ),
      ),
    );
    if (no == null || no == _profileNo) return;
    _change(() {
      _profileNo = no;
      _picket = null;
    });
  }

  Future<void> _pickPicket(Profiles pr, ProfileLine line) async {
    // Кем заняты пикеты этого профиля
    final busy = <int, String>{
      for (final r in _others)
        if (r.data['project'] == _projectId && r.data['profileNo'] == line.no && r.data['picket'] is num) (r.data['picket'] as num).toInt(): r.id,
    };
    final k = await showModalBottomSheet<int>(
      context: context,
      isScrollControlled: true,
      builder: (c) => SafeArea(
        child: ConstrainedBox(
          constraints: BoxConstraints(maxHeight: MediaQuery.of(c).size.height * .7),
          child: ListView.builder(
            shrinkWrap: true,
            itemCount: line.points.length,
            itemBuilder: (c, k) => ListTile(
              dense: true,
              leading: Icon(busy.containsKey(k) ? Icons.check_circle : Icons.circle_outlined, size: 18, color: busy.containsKey(k) ? pickedColor : profileColor),
              title: Text([t('ПК {k} · {m} м', {'k': k, 'm': fmtM(k * pr.step)}), if (busy.containsKey(k)) busy[k]].join(' · ')),
              trailing: _picket == k ? Icon(Icons.check, color: Gn.of(c).act) : null,
              onTap: () => Navigator.pop(c, k),
            ),
          ),
        ),
      ),
    );
    if (k == null) return;
    _change(() {
      _picket = k;
      // Координат ещё нет — ставим пикета
      final pk = pr.picket(_profileNo, k);
      if (_coords == null && pk != null) _setCoordsTo(pk);
    });
  }

  Widget _coordsCard() {
    final g = Gn.of(context);
    final app = AppScope.of(context);
    final lat = (_coords?['lat'] as num?)?.toDouble(), lon = (_coords?['lon'] as num?)?.toDouble();
    final inArea = lat == null || lon == null ? null : inProjectArea(_project, lat, lon);
    return GnCard(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Expanded(child: H2(_well ? t('Устье скважины') : t('Координаты'))),
          if (inArea == true) Pill(t('в районе работ'), tone: PillTone.ok, icon: Icons.check),
          if (inArea == false) Pill(t('вне района'), tone: PillTone.danger),
        ]),
        const SizedBox(height: 10),
        Text(
          lat == null || lon == null ? (_locating ? t('Ищем спутники…') : t('Координаты не определены')) : '${fmtLat(lat, app.coordFormat)}  ${fmtLon(lon, app.coordFormat)}',
          style: monoStyle.copyWith(fontSize: lat == null ? 15 : 19, fontWeight: FontWeight.w700, color: lat == null ? g.mu : g.tx),
        ),
        const SizedBox(height: 4),
        Text(
          [
            if (_coords?['acc'] is num) '±${(_coords!['acc'] as num).round()} ${unitM()}',
            if (_coords != null) 'WGS 84',
            if (_coords?['alt'] is num) t('высота {x} ${unitM()}', {'x': (_coords!['alt'] as num).round()}),
            if (_coords != null && _data['datum'] == 'sk42' && !_coordsChanged) t('введены в СК-42'),
          ].join(' · '),
          style: TextStyle(fontSize: 12, color: g.mu),
        ),
        const SizedBox(height: 12),
        Row(children: [
          Expanded(
            child: OutlinedButton.icon(
              onPressed: _locating ? null : _locate,
              icon: _locating ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.my_location, size: 18),
              label: Text(_locating ? t('Ищем…') : t('Обновить')),
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: OutlinedButton.icon(onPressed: _manualCoords, icon: Icon(Icons.edit_location_alt_outlined, size: 18), label: Text(t('Вручную'))),
          ),
        ]),
      ]),
    );
  }

  /// Точка маршрута: привязка к маршруту проекта, номер и описание интервала (как на сайте)
  Widget _routePointCard() {
    final g = Gn.of(context);
    final route = _parentRoute;
    final n = _n(_routePoint.text)?.round();
    return GnCard(
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        H2(t('Точка маршрута')),
        const SizedBox(height: 10),
        FormSelect(
          label: t('Маршрут'),
          value: route == null ? t('— не в маршруте —') : '${routeLabel(route)} · ${route.id}',
          onTap: widget.route != null ? null : _pickRoute,
          onClear: route == null || widget.route != null ? null : () => _change(() {
                _routeId = null;
                _routePoint.text = '';
              }),
        ),
        if (route != null) ...[
          const SizedBox(height: 10),
          Row(children: [
            SizedBox(
              width: 120,
              child: TextField(
                controller: _routePoint,
                keyboardType: TextInputType.number,
                inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                decoration: InputDecoration(labelText: t('Номер точки'), hintText: '${nextPointNo(_others, route.id)}'),
                onChanged: (_) => setState(() {}),
              ),
            ),
            const SizedBox(width: 12),
            Expanded(child: Text(n == null ? '' : '${routeLabel(route)} · ${pointLabel(n)}', style: TextStyle(color: g.mu))),
          ]),
          const SizedBox(height: 10),
          TextField(
            controller: _interval,
            minLines: 2,
            maxLines: 5,
            decoration: InputDecoration(
              labelText: n == 1 ? t('Путь от начала маршрута до точки') : t('Интервал от предыдущей точки'),
              hintText: t('Что видно по пути: породы, контакты, высыпки, коренные выходы'),
            ),
          ),
        ],
      ]),
    );
  }

  Future<void> _pickRoute() async {
    final routes = _projectRoutes;
    final picked = await showModalBottomSheet<String>(
      context: context,
      builder: (c) => SafeArea(
        child: ListView(shrinkWrap: true, children: [
          ListTile(title: Text(t('— не в маршруте —')), onTap: () => Navigator.pop(c, '')),
          for (final r in routes)
            ListTile(
              leading: TypeBadge('route', size: 30),
              title: Text('${routeLabel(r)} · ${r.id}'),
              subtitle: Text('${r.data['date'] ?? ''}'.split('T').first),
              onTap: () => Navigator.pop(c, r.id),
            ),
        ]),
      ),
    );
    if (picked == null) return;
    _change(() {
      _routeId = picked.isEmpty ? null : picked;
      _routePoint.text = picked.isEmpty ? '' : '${nextPointNo(_others, picked)}';
    });
  }

  Widget _label(String t) => Padding(
        padding: const EdgeInsets.only(bottom: 6),
        child: Text(t, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: Gn.of(context).mu)),
      );

  Widget _field(TextEditingController c, String label, {String? hint, int lines = 1, bool number = false, bool enabled = true}) => Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: TextField(
          controller: c,
          enabled: enabled,
          minLines: lines,
          maxLines: lines == 1 ? 1 : lines + 3,
          keyboardType: number ? const TextInputType.numberWithOptions(decimal: true, signed: true) : null,
          style: number ? monoStyle.copyWith(fontSize: 16) : null,
          decoration: InputDecoration(labelText: label, hintText: hint),
        ),
      );

  Future<void> _pickType() async {
    final ty = await showModalBottomSheet<String>(
      context: context,
      builder: (c) => SafeArea(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          for (final ty in creatableTypes)
            ListTile(leading: TypeBadge(ty, size: 30), title: Text(typeName(ty)), selected: ty == _type, onTap: () => Navigator.pop(c, ty)),
        ]),
      ),
    );
    if (ty != null) _setType(ty);
  }

  Future<void> _pickDate(String current, void Function(String) apply) async {
    final cur = DateTime.tryParse(current) ?? DateTime.now();
    final d = await showDatePicker(context: context, initialDate: cur, firstDate: DateTime(1990), lastDate: DateTime(2100));
    if (d == null || !mounted) return;
    final tm = await showTimePicker(context: context, initialTime: TimeOfDay.fromDateTime(cur));
    final dt = DateTime(d.year, d.month, d.day, tm?.hour ?? cur.hour, tm?.minute ?? cur.minute);
    _change(() => apply('${dt.year}-${two(dt.month)}-${two(dt.day)}T${two(dt.hour)}:${two(dt.minute)}'));
  }

  /// Ввод координат WGS 84; null — отмена, {'clear': true} — очистить
  Future<Map<String, dynamic>?> _coordsSheet(Map<String, dynamic>? cur, {bool altitude = true}) {
    final lat = TextEditingController(text: cur?['lat']?.toString() ?? '');
    final lon = TextEditingController(text: cur?['lon']?.toString() ?? '');
    final alt = TextEditingController(text: (cur?['alt'] as num?)?.round().toString() ?? '');
    return showModalBottomSheet<Map<String, dynamic>>(
      context: context,
      isScrollControlled: true,
      builder: (c) => Padding(
        padding: EdgeInsets.fromLTRB(20, 0, 20, 20 + MediaQuery.viewInsetsOf(c).bottom),
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text(t('Координаты WGS 84, градусы'), style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
          const SizedBox(height: 14),
          Row(children: [
            Expanded(child: TextField(controller: lat, keyboardType: TextInputType.numberWithOptions(decimal: true, signed: true), decoration: InputDecoration(labelText: t('Широта')))),
            const SizedBox(width: 10),
            Expanded(child: TextField(controller: lon, keyboardType: TextInputType.numberWithOptions(decimal: true, signed: true), decoration: InputDecoration(labelText: t('Долгота')))),
          ]),
          if (altitude) ...[
            const SizedBox(height: 10),
            TextField(controller: alt, keyboardType: TextInputType.numberWithOptions(signed: true), decoration: InputDecoration(labelText: t('Высота, м (необязательно)'))),
          ],
          const SizedBox(height: 16),
          Row(children: [
            Expanded(child: OutlinedButton(onPressed: () => Navigator.pop(c, {'clear': true}), child: Text(t('Очистить')))),
            const SizedBox(width: 10),
            Expanded(
              child: FilledButton(
                onPressed: () {
                  final a = _n(lat.text), b = _n(lon.text);
                  if (a == null || b == null || a.abs() > 90 || b.abs() > 180) return;
                  Navigator.pop(c, {'lat': a, 'lon': b, 'acc': null, 'alt': _n(alt.text)});
                },
                child: Text(t('Готово')),
              ),
            ),
          ]),
        ]),
      ),
    );
  }

  Future<void> _manualCoords() async {
    final res = await _coordsSheet(_coords);
    if (res == null) return;
    _change(() {
      _coords = res['clear'] == true ? null : res;
      _coordsChanged = true;
    });
  }

  // ---------- Породы ----------

  List<Widget> _rocksTabItems() {
    final g = Gn.of(context);
    final total = _rocks.fold<double>(0, (a, x) => a + ((x['share'] as num?)?.toDouble() ?? 0));
    return <Widget>[
      GnCard(
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          H2(_rocks.length > 1 ? t('Породы') : t('Порода'),
              trailing: total > 0 ? Text(t('сумма {x}%', {'x': total.round()}), style: TextStyle(fontSize: 12, color: total.round() == 100 ? g.mu : g.wn)) : null),
          if (_rocks.isNotEmpty) ...[const SizedBox(height: 10), RockBar(rocks: _rocks)],
          const SizedBox(height: 6),
          for (var i = 0; i < _rocks.length; i++)
            InkWell(
              onTap: () => _editRock(i),
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 8),
                child: Row(children: [
                  Container(width: 14, height: 14, decoration: BoxDecoration(color: rockColors[i % rockColors.length], borderRadius: BorderRadius.circular(3))),
                  const SizedBox(width: 10),
                  Expanded(child: Text(localText(_rocks[i]['name']).isEmpty ? t('без названия') : localText(_rocks[i]['name']), style: TextStyle(fontWeight: FontWeight.w500))),
                  Flexible(child: Text(rockDetails(_rocks[i]), maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 12, color: g.mu))),
                  const SizedBox(width: 8),
                  Text(_rocks[i]['share'] is num ? '${(_rocks[i]['share'] as num).round()}%' : '', style: const TextStyle(fontWeight: FontWeight.w700)),
                ]),
              ),
            ),
          const SizedBox(height: 6),
          FilledButton.tonalIcon(
            style: FilledButton.styleFrom(backgroundColor: g.acs, foregroundColor: g.act, minimumSize: const Size.fromHeight(48)),
            onPressed: () => _editRock(null),
            icon: const Icon(Icons.add),
            label: Text(t('Добавить породу')),
          ),
        ]),
      ),
    ];
  }

  Future<void> _editRock(int? i) async {
    final x = i == null ? <String, dynamic>{'id': 'rk${DateTime.now().millisecondsSinceEpoch}'} : Map<String, dynamic>.from(_rocks[i]);
    final name = TextEditingController(text: localText(x['name']));
    final share = TextEditingController(text: x['share'] is num ? '${(x['share'] as num).round()}' : '');
    final color = TextEditingController(text: localText(x['color']));
    final minerals = TextEditingController(text: localText(x['minerals']));
    final alteration = TextEditingController(text: localText(x['alteration']));
    final fossils = TextEditingController(text: localText(x['fossils']));
    String? grain = grains.containsKey(x['grain']) ? x['grain'] as String : null;
    String? texture = textures.containsKey(x['texture']) ? x['texture'] as String : null;
    String? weathering = weatherings.containsKey(x['weathering']) ? x['weathering'] as String : null;
    final res = await showModalBottomSheet<Map<String, dynamic>>(
      context: context,
      isScrollControlled: true,
      builder: (c) => StatefulBuilder(
        builder: (c, set) => Padding(
          padding: EdgeInsets.fromLTRB(20, 0, 20, 20 + MediaQuery.viewInsetsOf(c).bottom),
          child: SingleChildScrollView(
            child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Text(i == null ? t('Новая порода') : t('Порода'), style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
              const SizedBox(height: 14),
              Row(children: [
                Expanded(flex: 3, child: TextField(controller: name, autofocus: i == null, decoration: InputDecoration(labelText: t('Название')))),
                const SizedBox(width: 10),
                Expanded(
                  child: TextField(
                    controller: share,
                    keyboardType: TextInputType.number,
                    inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                    decoration: InputDecoration(labelText: t('Доля, %')),
                  ),
                ),
              ]),
              const SizedBox(height: 10),
              TextField(controller: color, decoration: InputDecoration(labelText: t('Цвет'))),
              const SizedBox(height: 10),
              _dropdown(t('Зернистость'), grains, grain, (v) => set(() => grain = v)),
              const SizedBox(height: 10),
              _dropdown(t('Текстура'), textures, texture, (v) => set(() => texture = v)),
              const SizedBox(height: 10),
              TextField(controller: minerals, decoration: InputDecoration(labelText: t('Минералы'))),
              const SizedBox(height: 10),
              _dropdown(t('Выветривание'), weatherings, weathering, (v) => set(() => weathering = v)),
              const SizedBox(height: 10),
              TextField(controller: alteration, decoration: InputDecoration(labelText: t('Изменения, жилы'))),
              const SizedBox(height: 10),
              TextField(controller: fossils, decoration: InputDecoration(labelText: t('Ископаемые'))),
              const SizedBox(height: 16),
              _sheetButtons(c, i != null, () => {
                    ...x,
                    'name': name.text.trim(),
                    'share': int.tryParse(share.text)?.clamp(0, 100),
                    'color': color.text.trim(),
                    'grain': grain,
                    'texture': texture,
                    'minerals': minerals.text.trim(),
                    'weathering': weathering,
                    'alteration': alteration.text.trim(),
                    'fossils': fossils.text.trim(),
                  }),
            ]),
          ),
        ),
      ),
    );
    _applyRow(_rocks, i, res);
  }

  /// Удалить / Готово внизу листа
  Widget _sheetButtons(BuildContext c, bool canDelete, Map<String, dynamic>? Function() done) => Row(children: [
        if (canDelete) ...[
          Expanded(child: OutlinedButton(onPressed: () => Navigator.pop(c, {'_delete': true}), child: Text(t('Удалить'), style: TextStyle(color: Gn.of(c).dg)))),
          const SizedBox(width: 10),
        ],
        Expanded(
          child: FilledButton(
            onPressed: () {
              final v = done();
              if (v != null) Navigator.pop(c, v);
            },
            child: Text(t('Готово')),
          ),
        ),
      ]);

  void _applyRow(List<Map<String, dynamic>> list, int? i, Map<String, dynamic>? res) {
    if (res == null) return;
    _change(() {
      if (res['_delete'] == true) {
        list.removeAt(i!);
      } else if (i == null) {
        list.add(res);
      } else {
        list[i] = res;
      }
    });
  }

  Widget _dropdown(String label, Map<String, String> items, String? value, ValueChanged<String?> onChanged, {String empty = '—'}) => DropdownButtonFormField<String?>(
        key: ValueKey('$label-$value'),
        initialValue: value,
        isExpanded: true,
        decoration: InputDecoration(labelText: label),
        items: [
          DropdownMenuItem<String?>(value: null, child: Text(empty)),
          for (final e in items.entries) DropdownMenuItem<String?>(value: e.key, child: Text(t(e.value), overflow: TextOverflow.ellipsis)),
        ],
        onChanged: onChanged,
      );

  // ---------- Замеры ----------

  /// Прибор, какие азимуты записаны, склонение (AttitudeSetup на сайте)
  Widget _attitudeSetup() {
    final g = Gn.of(context);
    final magnetic = _azRef == 'magnetic';
    final d = _n(_decl.text);
    final sample = _ms.map((m) => m['az']).whereType<num>().firstOrNull ?? 45;
    final ok = d != null && d.abs() <= 30;
    final hint = !magnetic
        ? t('Поправка уже введена в компас — азимуты сохраняются как есть, склонение записывается для справки.')
        : ok && d != 0
            ? t('Пример: {m}° магн. → {t}° ист. На странице записи появится столбец истинных азимутов.', {'m': pad3(sample), 't': pad3(trueAz(sample, d)!)})
            : t('Восточное склонение — со знаком «+», западное — «−».');
    return GnCard(
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        H2(t('Прибор и склонение')),
        const SizedBox(height: 12),
        _dropdown(t('Прибор'), instruments, _instrument, (v) => _change(() => _instrument = v), empty: t('— выберите —')),
        const SizedBox(height: 12),
        _label(t('Азимуты записаны')),
        Segmented(
          items: [t('магнитные'), t('истинные')],
          index: _azRef == 'true' ? 1 : 0,
          onChanged: (k) => _change(() => _azRef = azRefs.keys.elementAt(k)),
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _decl,
          keyboardType: const TextInputType.numberWithOptions(decimal: true, signed: true),
          style: monoStyle.copyWith(fontSize: 16),
          onChanged: (_) => setState(() {}),
          decoration: InputDecoration(
            labelText: magnetic ? t('Магнитное склонение, °') : t('Склонение (для справки), °'),
            hintText: '+5,2',
            errorText: _decl.text.trim().isNotEmpty && !ok ? t('Магнитное склонение — число от −30 до +30°.') : null,
          ),
        ),
        const SizedBox(height: 8),
        Text(hint, style: TextStyle(fontSize: 12, color: g.mu)),
        if (_remembered && _isNew) Text(t('Прибор и склонение подставлены из прошлого замера.'), style: TextStyle(fontSize: 12, color: g.mu)),
      ]),
    );
  }

  List<Widget> _measurementsTabItems() {
    final g = Gn.of(context);
    final decl = _n(_decl.text);
    final showTrue = _type == 'attitude' && needsTrueAz({'azRef': _azRef, 'declination': decl});
    final stats = statsByElement(_ms);
    return <Widget>[
      if (_type == 'attitude') ...[_attitudeSetup(), const SizedBox(height: 12)],
      GnCard(
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          H2(t('Замеры · {n}', {'n': _ms.length})),
          if (_ms.isNotEmpty) ...[
            const SizedBox(height: 10),
            Center(child: Stereonet(measurements: _ms, size: 160)),
          ],
          const SizedBox(height: 6),
          for (var i = 0; i < _ms.length; i++)
            InkWell(
              onTap: () => _editMeasurement(i),
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 8),
                child: Row(children: [
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                    decoration: BoxDecoration(color: g.dv, borderRadius: BorderRadius.circular(6)),
                    child: Text('${_ms[i]['el'] ?? ''}', style: monoStyle.copyWith(fontSize: 12, color: elementColor(_ms[i]['el'] as String?), fontWeight: FontWeight.w700)),
                  ),
                  const SizedBox(width: 10),
                  Text(measurementText(_ms[i]).split(' ').last.replaceAll('/', ' / '), style: monoStyle.copyWith(fontSize: 16, fontWeight: FontWeight.w700, color: g.tx)),
                  if (showTrue && _ms[i]['az'] is num) ...[
                    const SizedBox(width: 8),
                    Text(t('ист. {x}', {'x': pad3(trueAz(_ms[i]['az'] as num, decl)!)}), style: monoStyle.copyWith(fontSize: 12, color: g.mu)),
                  ],
                  const SizedBox(width: 10),
                  Expanded(child: Text(elementName(_ms[i]['el'] as String?), maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 13, color: g.mu))),
                  if (_ms[i]['quality'] != null) Text(label(qualities, _ms[i]['quality']), style: TextStyle(fontSize: 12, color: g.mu)),
                ]),
              ),
            ),
          const SizedBox(height: 6),
          OutlinedButton.icon(
            style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(48)),
            onPressed: () => _editMeasurement(null),
            icon: const Icon(Icons.add),
            label: Text(t('Добавить замер')),
          ),
        ]),
      ),
      if (stats.isNotEmpty && _type == 'attitude') ...[const SizedBox(height: 12), MeasureStatsCard(stats: stats)],
      const SizedBox(height: 10),
      Text(t('Азимут — азимут падения, угол — угол падения. Для линейности (L) — азимут и угол погружения.'), style: TextStyle(fontSize: 12, color: g.mu)),
    ];
  }

  Future<void> _editMeasurement(int? i) async {
    final m = i == null ? <String, dynamic>{'id': 'm${DateTime.now().millisecondsSinceEpoch}', 'el': _ms.isEmpty ? 'S0' : _ms.last['el'], 'quality': 'good', 'note': ''} : Map<String, dynamic>.from(_ms[i]);
    var el = (m['el'] as String?) ?? 'S0';
    var quality = (m['quality'] as String?) ?? 'good';
    final az = TextEditingController(text: m['az'] is num ? '${(m['az'] as num).round()}' : '');
    final dip = TextEditingController(text: m['dip'] is num ? '${(m['dip'] as num).round()}' : '');
    final note = TextEditingController(text: localText(m['note']));
    String? error;
    final res = await showModalBottomSheet<Map<String, dynamic>>(
      context: context,
      isScrollControlled: true,
      builder: (c) => StatefulBuilder(
        builder: (c, set) => Padding(
          padding: EdgeInsets.fromLTRB(20, 0, 20, 20 + MediaQuery.viewInsetsOf(c).bottom),
          child: SingleChildScrollView(
            child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Text(i == null ? t('Новый замер') : t('Замер'), style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
              const SizedBox(height: 12),
              Text(t('Элемент'), style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: Gn.of(c).mu)),
              const SizedBox(height: 6),
              GridView.count(
                crossAxisCount: 3,
                shrinkWrap: true,
                physics: const NeverScrollableScrollPhysics(),
                mainAxisSpacing: 6,
                crossAxisSpacing: 6,
                childAspectRatio: 2.3,
                children: [
                  for (final e in [...elements, if (!elements.contains(el)) el]) _ElementButton(code: e, on: el == e, onTap: () => set(() => el = e)),
                ],
              ),
              const SizedBox(height: 12),
              Row(children: [
                Expanded(
                  child: TextField(
                    controller: az,
                    autofocus: i == null,
                    keyboardType: TextInputType.number,
                    inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                    style: monoStyle.copyWith(fontSize: 20, fontWeight: FontWeight.w700),
                    decoration: InputDecoration(labelText: t('Азимут, °')),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: TextField(
                    controller: dip,
                    keyboardType: TextInputType.number,
                    inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                    style: monoStyle.copyWith(fontSize: 20, fontWeight: FontWeight.w700),
                    decoration: InputDecoration(labelText: t('Угол, °')),
                  ),
                ),
              ]),
              const SizedBox(height: 12),
              Segmented(
                items: qualities.values.map(t).toList(),
                index: qualities.keys.toList().indexOf(quality).clamp(0, 2),
                onChanged: (k) => set(() => quality = qualities.keys.elementAt(k)),
              ),
              const SizedBox(height: 10),
              TextField(controller: note, decoration: InputDecoration(labelText: t('Примечание'))),
              if (error != null) ...[const SizedBox(height: 8), Text(error!, style: TextStyle(color: Gn.of(c).dg))],
              const SizedBox(height: 16),
              _sheetButtons(c, i != null, () {
                final a = int.tryParse(az.text), d = int.tryParse(dip.text);
                if (a == null || d == null || a > 360 || d > 90) {
                  set(() => error = t('Азимут 0–360°, угол 0–90°'));
                  return null;
                }
                return {...m, 'el': el, 'az': a % 360, 'dip': d, 'quality': quality, 'note': note.text.trim()};
              }),
            ]),
          ),
        ),
      ),
    );
    _applyRow(_ms, i, res);
  }

  // ---------- Образцы ----------

  Widget _samplesTab() {
    final g = Gn.of(context);
    return ListView(padding: const EdgeInsets.all(16), children: [
      GnCard(
        padding: EdgeInsets.zero,
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 14, 14, 6),
            child: H2(t('Образцы · {n}', {'n': _samples.length}),
                trailing: _samples.isEmpty ? null : Text(samplesCaption(_samples), style: TextStyle(fontSize: 12, color: g.mu))),
          ),
          for (var i = 0; i < _samples.length; i++)
            ListRow(
              onTap: () => _editSample(i),
              child: Row(children: [
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text('${_samples[i]['id'] ?? ''}', style: const TextStyle(fontWeight: FontWeight.w700)),
                    Text(
                      [
                        label(sampleKinds, _samples[i]['kind']),
                        label(sampleMethods, _samples[i]['method']),
                        if (_well && _samples[i]['from'] is num && _samples[i]['to'] is num) '${fmtNum(_samples[i]['from'], 2)}–${fmtNum(_samples[i]['to'], 2)} ${unitM()}',
                        if (_samples[i]['weight'] is num) '${fmtNum(_samples[i]['weight'])} ${unitKg()}',
                        if (_samples[i]['analysis'] != null && _samples[i]['analysis'] != 'none') label(analyses, _samples[i]['analysis']),
                      ].where((s) => s.isNotEmpty).join(' · '),
                      style: TextStyle(fontSize: 13, color: g.mu),
                    ),
                    if (localText(_samples[i]['lab']).isNotEmpty || localText(_samples[i]['result']).isNotEmpty)
                      Text([localText(_samples[i]['lab']), localText(_samples[i]['result'])].where((s) => s.isNotEmpty).join(' · '), style: const TextStyle(fontSize: 13)),
                  ]),
                ),
                if (_samples[i]['status'] != null) Pill(label(sampleStatuses, _samples[i]['status']), tone: _samples[i]['status'] == 'done' ? PillTone.ok : PillTone.neutral),
              ]),
            ),
          Padding(
            padding: const EdgeInsets.all(14),
            child: OutlinedButton.icon(
              style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(48)),
              onPressed: () => _editSample(null),
              icon: const Icon(Icons.add),
              label: Text(t('Добавить образец')),
            ),
          ),
        ]),
      ),
    ]);
  }

  /// Номер образца как на сайте: S-0143-A, S-0143-B…
  String _nextSampleId() {
    final base = 'S-${(_id ?? 'GN-0000').replaceFirst('GN-', '')}';
    for (var k = 0; k < 26; k++) {
      final cand = '$base-${String.fromCharCode(65 + k)}';
      if (!_samples.any((s) => s['id'] == cand)) return cand;
    }
    return '$base-${_samples.length + 1}';
  }

  Future<void> _editSample(int? i) async {
    // Как на сайте: у скважины — руда, керновая; глубина «от» — низ прошлого образца
    final s = i == null
        ? <String, dynamic>{
            'id': _nextSampleId(),
            'kind': _well ? 'ore' : 'rock',
            'method': _well ? 'core' : null,
            'analysis': 'none',
            'status': 'taken',
            if (_well && _samples.isNotEmpty) 'from': _samples.last['to'],
          }
        : Map<String, dynamic>.from(_samples[i]);
    final id = TextEditingController(text: '${s['id'] ?? ''}');
    final weight = TextEditingController(text: _numText(s['weight']));
    final length = TextEditingController(text: _numText(s['length']));
    final from = TextEditingController(text: _numText(s['from']));
    final to = TextEditingController(text: _numText(s['to']));
    final lab = TextEditingController(text: localText(s['lab']));
    final result = TextEditingController(text: localText(s['result']));
    final note = TextEditingController(text: localText(s['note']));
    String? kind = s['kind'] as String?, method = s['method'] as String?, analysis = s['analysis'] as String?, status = s['status'] as String?;
    TextField num(TextEditingController c, String l, [String? hint]) => TextField(
          controller: c,
          keyboardType: const TextInputType.numberWithOptions(decimal: true),
          decoration: InputDecoration(labelText: l, hintText: hint),
        );
    final res = await showModalBottomSheet<Map<String, dynamic>>(
      context: context,
      isScrollControlled: true,
      builder: (c) => StatefulBuilder(
        builder: (c, set) => Padding(
          padding: EdgeInsets.fromLTRB(20, 0, 20, 20 + MediaQuery.viewInsetsOf(c).bottom),
          child: SingleChildScrollView(
            child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Text(i == null ? t('Новый образец') : t('Образец'), style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
              const SizedBox(height: 14),
              TextField(controller: id, decoration: InputDecoration(labelText: t('Номер'))),
              const SizedBox(height: 10),
              Row(children: [
                Expanded(child: _dropdown(t('Вид'), sampleKinds, kind, (v) => set(() => kind = v))),
                const SizedBox(width: 10),
                Expanded(child: _dropdown(t('Способ отбора'), sampleMethods, method, (v) => set(() => method = v), empty: t('— выберите —'))),
              ]),
              const SizedBox(height: 10),
              Row(children: [
                Expanded(child: _dropdown(t('Анализ'), analyses, analysis, (v) => set(() => analysis = v))),
                const SizedBox(width: 10),
                Expanded(child: _dropdown(t('Состояние'), sampleStatuses, status, (v) => set(() => status = v))),
              ]),
              if (_well) ...[
                const SizedBox(height: 10),
                Row(children: [
                  Expanded(child: num(from, t('Глубина от, м'))),
                  const SizedBox(width: 10),
                  Expanded(child: num(to, t('Глубина до, м'))),
                ]),
              ],
              const SizedBox(height: 10),
              Row(children: [
                Expanded(child: num(weight, t('Масса, кг'), '1,5')),
                const SizedBox(width: 10),
                Expanded(child: num(length, t('Длина борозды, м'), method == 'channel' ? '1,0' : null)),
              ]),
              const SizedBox(height: 10),
              TextField(controller: lab, decoration: InputDecoration(labelText: t('Лаборатория'), hintText: t('Куда отправлен, номер заказа'))),
              const SizedBox(height: 10),
              TextField(controller: result, decoration: InputDecoration(labelText: t('Результат'), hintText: t('Au 2,4 г/т; шлиф № 112'))),
              const SizedBox(height: 10),
              TextField(controller: note, decoration: InputDecoration(labelText: t('Примечание'))),
              const SizedBox(height: 16),
              _sheetButtons(c, i != null, () => {
                    ...s,
                    'id': id.text.trim().isEmpty ? s['id'] : id.text.trim(),
                    'kind': kind,
                    'method': method,
                    'analysis': analysis,
                    'status': status,
                    'weight': _n(weight.text),
                    'length': _n(length.text),
                    'from': _well ? _n(from.text) : null,
                    'to': _well ? _n(to.text) : null,
                    'lab': lab.text.trim(),
                    'result': result.text.trim(),
                    'note': note.text.trim(),
                  }),
            ]),
          ),
        ),
      ),
    );
    _applyRow(_samples, i, res);
  }

  // ---------- Скважина: бурение ----------

  List<Widget> _wellItems() {
    final incl = _n(_incl.text);
    Widget pair(Widget a, Widget b) => Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Expanded(child: a), const SizedBox(width: 10), Expanded(child: b)]);
    final end = DateTime.tryParse(_endDate ?? '');
    return <Widget>[
      GnCard(
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          H2(t('Бурение')),
          const SizedBox(height: 12),
          pair(_field(_wellNo, t('Номер скважины'), hint: 'С-12'), _dropdown(t('Способ бурения'), drillMethods, _drillMethod, (v) => _change(() => _drillMethod = v), empty: t('— выберите —'))),
          _field(_rig, t('Станок / подрядчик'), hint: t('УКБ-200, буровой отряд № 3')),
          FormSelect(
            label: t('Окончание бурения'),
            value: end == null ? '—' : fmtDateTime(end),
            onTap: () => _pickDate(_endDate ?? _date, (v) => _endDate = v),
            onClear: _endDate == null ? null : () => _change(() => _endDate = null),
          ),
          const SizedBox(height: 12),
          pair(_field(_diameter, t('Диаметр, мм'), hint: '76', number: true), _field(_incl, t('Угол наклона, °'), hint: t('90 — вертикальная'), number: true)),
          _field(_wellAz, t('Азимут наклона, °'), number: true, enabled: !(incl == null || incl == 90)),
          pair(_field(_depthPlan, t('Проектная глубина, м'), number: true), _field(_depth, t('Фактическая глубина, м'), hint: t('по интервалам'), number: true)),
          pair(_field(_waterFound, t('Вода появилась, м'), number: true), _field(_waterLevel, t('Уровень установился, м'), number: true)),
        ]),
      ),
    ];
  }

  // ---------- Скважина: разрез ----------

  List<Widget> _lithologyItems() {
    final g = Gn.of(context);
    final sorted = [..._intervals.where((x) => x['from'] is num && x['to'] is num)]..sort((a, b) => (a['from'] as num).compareTo(b['from'] as num));
    return <Widget>[
      GnCard(
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          H2(t('Разрез скважины'), trailing: _intervals.isEmpty ? null : Text(t('{n} интерв.', {'n': _intervals.length}), style: TextStyle(fontSize: 12, color: g.mu))),
          const SizedBox(height: 10),
          if (_intervals.isEmpty)
            Text(t('Интервалов нет. Опишите разрез сверху вниз: глубина «от» и «до» в метрах.'), style: TextStyle(color: g.mu))
          else
            Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              if (sorted.isNotEmpty) ...[WellColumn(intervals: sorted, height: 52.0 * _intervals.length), const SizedBox(width: 12)],
              Expanded(
                child: Column(children: [
                  for (var i = 0; i < _intervals.length; i++)
                    InkWell(
                      onTap: () => _editInterval(i),
                      child: Container(
                        height: 52,
                        decoration: BoxDecoration(
                          border: Border(bottom: BorderSide(color: g.bd)),
                          color: _badInterval == i ? g.dgs : null,
                        ),
                        padding: const EdgeInsets.symmetric(horizontal: 4),
                        child: Row(children: [
                          SizedBox(
                            width: 96,
                            child: Text('${fmtNum(_intervals[i]['from'], 2)}–${fmtNum(_intervals[i]['to'], 2)} ${unitM()}',
                                style: monoStyle.copyWith(fontSize: 13, color: _badInterval == i ? g.dg : g.tx)),
                          ),
                          Expanded(
                            child: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.start, children: [
                              Text(localText(_intervals[i]['rock']).isEmpty ? '—' : localText(_intervals[i]['rock']), maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w600)),
                              if (localText(_intervals[i]['desc']).isNotEmpty || _intervals[i]['recovery'] is num)
                                Text(
                                  [localText(_intervals[i]['desc']), if (_intervals[i]['recovery'] is num) t('керн {x}%', {'x': (_intervals[i]['recovery'] as num).round()})]
                                      .where((s) => s.isNotEmpty)
                                      .join(' · '),
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(fontSize: 12, color: g.mu),
                                ),
                            ]),
                          ),
                        ]),
                      ),
                    ),
                ]),
              ),
            ]),
          const SizedBox(height: 12),
          OutlinedButton.icon(
            style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(48)),
            onPressed: () => _editInterval(null),
            icon: const Icon(Icons.add),
            label: Text(t('Интервал')),
          ),
          const SizedBox(height: 8),
          Text(t('Новый интервал начинается там, где кончился предыдущий. Колонка на странице скважины строится по этим интервалам.'), style: TextStyle(fontSize: 12, color: g.mu)),
        ]),
      ),
    ];
  }

  Future<void> _editInterval(int? i) async {
    final last = _intervals.isEmpty ? null : _intervals.last;
    final x = i == null
        ? <String, dynamic>{'id': 'iv${DateTime.now().millisecondsSinceEpoch}', 'from': last == null ? 0 : last['to'], 'to': null, 'rock': '', 'desc': '', 'recovery': null}
        : Map<String, dynamic>.from(_intervals[i]);
    final from = TextEditingController(text: _numText(x['from']));
    final to = TextEditingController(text: _numText(x['to']));
    final rock = TextEditingController(text: localText(x['rock']));
    final desc = TextEditingController(text: localText(x['desc']));
    final recovery = TextEditingController(text: _numText(x['recovery']));
    String? error;
    final res = await showModalBottomSheet<Map<String, dynamic>>(
      context: context,
      isScrollControlled: true,
      builder: (c) => StatefulBuilder(
        builder: (c, set) => Padding(
          padding: EdgeInsets.fromLTRB(20, 0, 20, 20 + MediaQuery.viewInsetsOf(c).bottom),
          child: SingleChildScrollView(
            child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Text(i == null ? t('Новый интервал') : t('Интервал № {n}', {'n': i + 1}), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
              const SizedBox(height: 14),
              Row(children: [
                Expanded(child: TextField(controller: from, keyboardType: const TextInputType.numberWithOptions(decimal: true), style: monoStyle.copyWith(fontSize: 18), decoration: InputDecoration(labelText: t('От, м')))),
                const SizedBox(width: 10),
                Expanded(
                  child: TextField(
                    controller: to,
                    autofocus: i == null,
                    keyboardType: const TextInputType.numberWithOptions(decimal: true),
                    style: monoStyle.copyWith(fontSize: 18),
                    decoration: InputDecoration(labelText: t('До, м')),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(child: TextField(controller: recovery, keyboardType: TextInputType.number, inputFormatters: [FilteringTextInputFormatter.digitsOnly], decoration: InputDecoration(labelText: t('Керн, %')))),
              ]),
              const SizedBox(height: 10),
              TextField(controller: rock, decoration: InputDecoration(labelText: t('Порода'))),
              const SizedBox(height: 6),
              SizedBox(
                height: 36,
                child: ListView(scrollDirection: Axis.horizontal, children: [
                  for (final s in wellRockSuggestions)
                    Padding(
                      padding: const EdgeInsets.only(right: 6),
                      child: ActionChip(label: Text(t(s), style: const TextStyle(fontSize: 12)), onPressed: () => set(() => rock.text = t(s))),
                    ),
                ]),
              ),
              const SizedBox(height: 10),
              TextField(controller: desc, minLines: 2, maxLines: 4, decoration: InputDecoration(labelText: t('Описание'), hintText: t('цвет, состав, включения, трещиноватость'))),
              if (error != null) ...[const SizedBox(height: 8), Text(error!, style: TextStyle(color: Gn.of(c).dg))],
              const SizedBox(height: 16),
              _sheetButtons(c, i != null, () {
                final f = _n(from.text), tt = _n(to.text);
                if (f == null || tt == null || f < 0 || tt <= f) {
                  set(() => error = t('Глубина «от» должна быть меньше «до»'));
                  return null;
                }
                return {...x, 'from': f, 'to': tt, 'rock': rock.text.trim(), 'desc': desc.text.trim(), 'recovery': _n(recovery.text)?.round().clamp(0, 100)};
              }),
            ]),
          ),
        ),
      ),
    );
    if (res == null) return;
    _applyRow(_intervals, i, res);
    setState(() => _badInterval = null);
  }

  // ---------- Маршрут: трек и точки ----------

  Widget _trackTab() {
    final app = AppScope.of(context);
    return ListenableBuilder(
      listenable: app.tracker,
      builder: (context, _) {
        final g = Gn.of(context);
        final track = _liveTrack;
        final ptsLine = _pointsLine;
        final points = <SketchPoint>[
          for (final r in _points)
            if (r['lat'] is double && r['lon'] is double)
              SketchPoint(Obj(entity: 'record', ws: widget.ws, id: '${r['id']}', version: 0, data: {'type': r['type']}), r['lat'] as double, r['lon'] as double, typeColor(r['type'] as String?)),
        ];
        final mine = _id != null && app.tracker.isFor(widget.ws, _id!);
        final line = track.length >= 2 ? track : ptsLine;
        return ListView(padding: const EdgeInsets.all(16), children: [
          ClipRRect(
            borderRadius: BorderRadius.circular(14),
            child: SizedBox(
              height: 240,
              child: GnMap(
                // Охват пересчитывается, когда трек или точки меняются заметно
                key: ValueKey('route-map-${line.length ~/ 25}-${points.length}'),
                project: _project,
                points: points,
                tracks: [if (line.length >= 2) GnTrack(line, dashed: track.length < 2)],
                me: mine ? app.tracker.lastFix : null,
                basemap: Basemap.byId(app.basemap),
                padding: const EdgeInsets.all(28),
              ),
            ),
          ),
          const SizedBox(height: 12),
          TrackerCard(ws: widget.ws, id: _id, onStart: _startTracking, onStop: () => setState(() => _endDate ??= nowLocal())),
          const SizedBox(height: 12),
          _pointsCard(),
          const SizedBox(height: 12),
          GnCard(
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              H2(t('Трек'),
                  trailing: track.length >= 2
                      ? Text('${t('Длина: {d}', {'d': distanceText(lineLengthM(track))})} · ${t('вершин: {n}', {'n': track.length})}', style: TextStyle(fontSize: 12, color: g.mu))
                      : null),
              const SizedBox(height: 8),
              Text(
                track.length >= 2
                    ? t('Длина маршрута считается по треку.')
                    : ptsLine.length >= 2
                        ? t('Длина по точкам: {d}', {'d': distanceText(lineLengthM(ptsLine))})
                        : t('Длина посчитается, когда будут две точки с координатами.'),
                style: TextStyle(fontSize: 13, color: g.mu),
              ),
              const SizedBox(height: 10),
              Row(children: [
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: _drawTrack,
                    icon: const Icon(Icons.gesture, size: 18),
                    label: Text(track.length >= 2 ? t('Изменить трек') : t('Нарисовать на карте')),
                  ),
                ),
                if (track.isNotEmpty) ...[
                  const SizedBox(width: 10),
                  OutlinedButton(onPressed: _clearTrack, child: Text(t('Очистить'), style: TextStyle(color: g.dg))),
                ],
              ]),
              if (track.length < 2 && ptsLine.length < 2) ...[
                const SizedBox(height: 12),
                _field(_trackKm, t('Длина вручную, км'), hint: t('если трека нет'), number: true),
              ],
            ]),
          ),
        ]);
      },
    );
  }

  /// Новый маршрут сначала записывается черновиком — трек GPS пишется прямо в него
  Future<void> _startTracking() async {
    final app = AppScope.of(context);
    if (_id == null) return;
    if (_projectId == null) return _snack(t('Выберите проект'));
    try {
      if (!_stored && _isNew || _dirty) {
        await _persist(app, draft: _isNew ? true : _data['draft'] == true);
        _dirty = false;
      }
      await app.tracker.start(widget.ws, _id!, label: _routeNo.text.trim().isEmpty ? _suggestedNo : _routeNo.text.trim());
      if (_isNew) _snack(t('Маршрут {x} сохранён черновиком — трек пишется в него', {'x': _id}));
    } on LocationError catch (e) {
      _snack(e.message);
    }
    if (mounted) setState(() {});
  }

  Future<void> _drawTrack() async {
    final app = AppScope.of(context);
    final res = await Navigator.push<List<List<double>>>(
      context,
      MaterialPageRoute(
        fullscreenDialog: true,
        builder: (_) => TrackDrawScreen(
          initial: _liveTrack,
          project: _project,
          points: [
            for (final r in _points)
              if (r['lat'] is double && r['lon'] is double)
                SketchPoint(Obj(entity: 'record', ws: widget.ws, id: '${r['id']}', version: 0, data: {'type': r['type']}), r['lat'] as double, r['lon'] as double, typeColor(r['type'] as String?)),
          ],
        ),
      ),
    );
    if (res == null || !mounted) return;
    _change(() => _track = res);
    if (_id != null && app.tracker.isFor(widget.ws, _id!)) app.tracker.replaceLine(res);
  }

  Future<void> _clearTrack() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text(t('Очистить трек?')),
        content: Text(t('Линия трека удалится. Точки маршрута останутся.')),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: Text(t('Отмена'))),
          TextButton(onPressed: () => Navigator.pop(c, true), child: Text(t('Очистить'), style: TextStyle(color: Gn.of(c).dg))),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    final app = AppScope.of(context);
    _change(() => _track = []);
    if (_id != null && app.tracker.isFor(widget.ws, _id!)) app.tracker.replaceLine([]);
  }

  Widget _pointsCard() {
    final g = Gn.of(context);
    double? prevLat, prevLon;
    final rows = <Widget>[];
    for (var i = 0; i < _points.length; i++) {
      final r = _points[i];
      final lat = r['lat'] as double?, lon = r['lon'] as double?;
      String dist = '';
      if (lat != null && lon != null) {
        if (prevLat != null) {
          dist = distanceText(distanceM(prevLat, prevLon!, lat, lon));
        } else if (i == 0) {
          dist = t('начало маршрута');
        }
        prevLat = lat;
        prevLon = lon;
      }
      rows.add(ListRow(
        onTap: () => _editPoint(i),
        child: Row(children: [
          SizedBox(width: 44, child: Text(pointLabel(i + 1), style: const TextStyle(fontWeight: FontWeight.w700))),
          Container(width: 10, height: 10, decoration: BoxDecoration(color: typeColor(r['type'] as String?), shape: BoxShape.circle)),
          const SizedBox(width: 8),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(
                [typeShort(r['type']), if ('${r['rock'] ?? ''}'.isNotEmpty) '${r['rock']}', if (r['recId'] != null) '${r['recId']}'].join(' · '),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(fontWeight: FontWeight.w500),
              ),
              Text(
                lat == null ? t('без координат') : [dist, if ('${r['interval'] ?? ''}'.isNotEmpty) '${r['interval']}'].where((s) => s.isNotEmpty).join(' · '),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(fontSize: 12, color: lat == null ? g.wn : g.mu),
              ),
            ]),
          ),
          Icon(Icons.chevron_right, color: g.mu),
        ]),
      ));
    }
    return GnCard(
      padding: EdgeInsets.zero,
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Padding(padding: const EdgeInsets.fromLTRB(14, 14, 14, 6), child: H2(t('Точки маршрута · {n}', {'n': _points.length}))),
        if (_points.isEmpty)
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 0, 14, 8),
            child: Text(t('Точек пока нет. Добавьте первую точку наблюдения — она получит номер Т-1.'), style: TextStyle(color: g.mu)),
          ),
        ...rows,
        Padding(
          padding: const EdgeInsets.fromLTRB(14, 10, 14, 6),
          child: Row(children: [
            Expanded(
              child: FilledButton.icon(
                onPressed: _locating ? null : _addPointHere,
                icon: _locating ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white)) : const Icon(Icons.add_location_alt_outlined, size: 18),
                label: Text(t('Точка здесь')),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(child: OutlinedButton.icon(onPressed: () => _editPoint(null), icon: const Icon(Icons.add, size: 18), label: Text(t('Точка')))),
          ]),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(14, 0, 14, 14),
          child: Text(t('Замеры, образцы, фото и зарисовки точки добавляются на её странице после сохранения маршрута.'), style: TextStyle(fontSize: 12, color: g.mu)),
        ),
      ]),
    );
  }

  /// Точка в текущем месте: координаты — из записи трека или свежий GPS
  Future<void> _addPointHere() async {
    final app = AppScope.of(context);
    Fix? fix = app.tracker.active && app.tracker.lastFix != null && DateTime.now().difference(app.tracker.lastFix!.at).inSeconds < 30 ? app.tracker.lastFix : Locator.recent;
    if (fix == null || DateTime.now().difference(fix.at).inSeconds > 30) {
      setState(() => _locating = true);
      try {
        fix = await Locator.locate();
      } on LocationError catch (e) {
        _snack(e.message);
        return;
      } finally {
        if (mounted) setState(() => _locating = false);
      }
    }
    final c = fix.toCoords();
    final row = {'id': 'rp${DateTime.now().microsecondsSinceEpoch}', 'recId': null, 'type': 'outcrop', 'lat': c['lat'], 'lon': c['lon'], 'acc': c['acc'], 'alt': c['alt'], 'rock': '', 'interval': '', 'date': nowLocal()};
    _change(() => _points.add(row));
    await _editPoint(_points.length - 1);
  }

  Future<void> _editPoint(int? i) async {
    final r = i == null
        ? <String, dynamic>{'id': 'rp${DateTime.now().microsecondsSinceEpoch}', 'recId': null, 'type': 'outcrop', 'lat': null, 'lon': null, 'rock': '', 'interval': '', 'date': nowLocal()}
        : Map<String, dynamic>.from(_points[i]);
    final rock = TextEditingController(text: '${r['rock'] ?? ''}');
    final interval = TextEditingController(text: '${r['interval'] ?? ''}');
    var type = '${r['type'] ?? 'outcrop'}';
    double? lat = r['lat'] as double?, lon = r['lon'] as double?;
    var locating = false;
    final n = (i ?? _points.length) + 1;
    final saved = r['recId'] != null;
    final res = await showModalBottomSheet<Map<String, dynamic>>(
      context: context,
      isScrollControlled: true,
      builder: (c) => StatefulBuilder(
        builder: (c, set) {
          final g = Gn.of(c);
          final app = AppScope.of(context);
          return Padding(
            padding: EdgeInsets.fromLTRB(20, 0, 20, 20 + MediaQuery.viewInsetsOf(c).bottom),
            child: SingleChildScrollView(
              child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Row(children: [
                  Expanded(child: Text(saved ? '${pointLabel(n)} · ${r['recId']}' : pointLabel(n), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700))),
                  if (i != null && i > 0) IconButton(tooltip: t('Поднять'), onPressed: () => Navigator.pop(c, {'_move': -1}), icon: const Icon(Icons.arrow_upward)),
                  if (i != null && i < _points.length - 1) IconButton(tooltip: t('Опустить'), onPressed: () => Navigator.pop(c, {'_move': 1}), icon: const Icon(Icons.arrow_downward)),
                ]),
                const SizedBox(height: 10),
                if (!saved) ...[
                  SizedBox(
                    height: 40,
                    child: ListView(scrollDirection: Axis.horizontal, children: [
                      for (final ty in creatableTypes.where((x) => x != 'route' && x != 'well'))
                        Padding(padding: const EdgeInsets.only(right: 6), child: GnChip(label: typeShort(ty), dot: typeColor(ty), on: type == ty, onTap: () => set(() => type = ty))),
                    ]),
                  ),
                  const SizedBox(height: 10),
                ],
                GnCard(
                  color: g.dv,
                  child: Row(children: [
                    Expanded(
                      child: Text(
                        lat == null || lon == null ? t('Координаты не определены') : '${fmtLat(lat!, app.coordFormat)}\n${fmtLon(lon!, app.coordFormat)}',
                        style: monoStyle.copyWith(fontSize: 14, color: lat == null ? g.mu : g.tx),
                      ),
                    ),
                    IconButton(
                      tooltip: 'GPS',
                      onPressed: locating
                          ? null
                          : () async {
                              set(() => locating = true);
                              try {
                                final f = await Locator.locate();
                                set(() {
                                  lat = (f.lat * 1e6).round() / 1e6;
                                  lon = (f.lon * 1e6).round() / 1e6;
                                });
                              } on LocationError catch (e) {
                                _snack(e.message);
                              } finally {
                                if (c.mounted) set(() => locating = false);
                              }
                            },
                      icon: locating ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.my_location),
                    ),
                    IconButton(
                      tooltip: t('Вручную'),
                      onPressed: () async {
                        final v = await _coordsSheet(lat == null ? null : {'lat': lat, 'lon': lon}, altitude: false);
                        if (v == null) return;
                        set(() {
                          lat = v['clear'] == true ? null : (v['lat'] as num).toDouble();
                          lon = v['clear'] == true ? null : (v['lon'] as num).toDouble();
                        });
                      },
                      icon: const Icon(Icons.edit_location_alt_outlined),
                    ),
                  ]),
                ),
                const SizedBox(height: 10),
                if (!saved) TextField(controller: rock, decoration: InputDecoration(labelText: t('Порода'), hintText: t('Порода или короткое описание точки'))),
                if (!saved) const SizedBox(height: 10),
                TextField(
                  controller: interval,
                  minLines: 2,
                  maxLines: 5,
                  decoration: InputDecoration(
                    labelText: n == 1 ? t('Путь от начала маршрута до точки') : t('Интервал от предыдущей точки'),
                    hintText: t('Что видно по пути: породы, контакты, высыпки, коренные выходы'),
                  ),
                ),
                if (saved) ...[
                  const SizedBox(height: 8),
                  Text(t('Остальное у этой точки правится в её записи {x}.', {'x': r['recId']}), style: TextStyle(fontSize: 12, color: g.mu)),
                ],
                const SizedBox(height: 16),
                _sheetButtons(c, i != null, () => {...r, 'type': type, 'lat': lat, 'lon': lon, 'rock': rock.text.trim(), 'interval': interval.text.trim()}),
              ]),
            ),
          );
        },
      ),
    );
    if (res == null) return;
    if (res['_move'] is int) {
      final j = i! + (res['_move'] as int);
      _change(() {
        final x = _points.removeAt(i);
        _points.insert(j, x);
      });
      return;
    }
    _applyRow(_points, i, res);
  }

  // ---------- Фото и зарисовки ----------

  String _mediaTitle() {
    final n = _photos.length + _sketches.length;
    return n == 0 ? t('Фото') : t('Фото {n}', {'n': n});
  }

  Future<void> _addPhoto(ImageSource source) async {
    final app = AppScope.of(context);
    XFile? x;
    try {
      // Сжатие как на сайте: длинная сторона до 2560 px, JPEG
      x = await ImagePicker().pickImage(source: source, maxWidth: 2560, maxHeight: 2560, imageQuality: 85);
    } catch (_) {
      _snack(t('Камера недоступна — разрешите доступ в настройках телефона'));
      return;
    }
    if (x == null) return;
    setState(() => _busyMedia = true);
    try {
      final bytes = await x.readAsBytes();
      final fileId = FileStore.newId('ph');
      await app.sync.files.put(widget.ws, fileId, bytes, mime: 'image/jpeg', name: x.name);
      _change(() => _photos.add({'id': sketchUid('p'), 'caption': '', 'file': fileId, 'name': x!.name, 'size': bytes.length, 'type': 'image/jpeg'}));
    } finally {
      if (mounted) setState(() => _busyMedia = false);
    }
  }

  Future<void> _addSketch({Map<String, dynamic>? old}) async {
    final app = AppScope.of(context);
    Map<String, dynamic>? doc;
    String? photoFile = old?['photo'] as String?;
    if (old != null) {
      doc = await app.sync.files.readJson(old['file'] as String);
      if (doc == null) {
        _snack(t('Зарисовка ещё не загрузилась — нужна связь'));
        return;
      }
    } else {
      if (!mounted) return;
      // Фон: сетка, чистый лист или одно из фото записи
      final choice = await showModalBottomSheet<String>(
        context: context,
        builder: (c) => SafeArea(
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Padding(padding: const EdgeInsets.fromLTRB(20, 0, 20, 8), child: Text(t('Новая зарисовка'), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700))),
            ListTile(leading: const Icon(Icons.grid_on), title: Text(t('На сетке')), onTap: () => Navigator.pop(c, 'grid')),
            ListTile(leading: const Icon(Icons.crop_square), title: Text(t('Чистый лист')), onTap: () => Navigator.pop(c, 'blank')),
            for (final ph in _photos)
              ListTile(
                leading: SizedBox(width: 40, height: 40, child: ClipRRect(borderRadius: BorderRadius.circular(6), child: FileImageView(ph['file'] as String?))),
                title: Text(t('Поверх фото')),
                subtitle: localText(ph['caption']).isEmpty ? null : Text(localText(ph['caption'])),
                onTap: () => Navigator.pop(c, 'photo:${ph['file']}'),
              ),
          ]),
        ),
      );
      if (choice == null) return;
      if (choice.startsWith('photo:')) {
        photoFile = choice.substring(6);
        final img = await loadUiImage(app, photoFile);
        final h = img == null ? 1200.0 : (1600 * img.height / img.width).roundToDouble();
        doc = emptySketchDoc(bg: {'type': 'photo', 'photo': photoFile}, h: h);
      } else {
        doc = emptySketchDoc(bg: {'type': choice});
      }
    }
    final photo = photoFile == null ? null : await loadUiImage(app, photoFile);
    if (!mounted) return;
    final res = await Navigator.push<SketchResult>(
      context,
      MaterialPageRoute(
        fullscreenDialog: true,
        builder: (_) => SketchScreen(
          doc: doc!,
          recordId: _id ?? '',
          photo: photo,
          kind: old?['kind'] as String? ?? (_well ? 'section' : 'outcrop'),
          title: localText(old?['title']),
          measurements: _ms,
          samples: _samples,
        ),
      ),
    );
    if (res == null) return;
    // Каждое сохранение — новый файл, как на сайте: старый остаётся, пока запись не сохранена
    final file = FileStore.newId('sk');
    await app.sync.files.putJson(widget.ws, file, res.doc);
    final meta = {...?old, 'id': old?['id'] ?? sketchUid('s'), 'kind': res.kind, 'title': res.title, 'file': file, 'photo': ?photoFile};
    _change(() {
      final i = _sketches.indexWhere((s) => s['id'] == meta['id']);
      i < 0 ? _sketches.add(meta) : _sketches[i] = meta;
    });
  }

  Future<void> _mediaActions(int index) async {
    final items = [...mediaOf({'sketches': _sketches, 'photos': _photos})];
    final item = items[index];
    final action = await showModalBottomSheet<String>(
      context: context,
      builder: (c) => SafeArea(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          ListTile(leading: const Icon(Icons.open_in_full), title: Text(t('Открыть')), onTap: () => Navigator.pop(c, 'open')),
          if (item.sketch) ListTile(leading: const Icon(Icons.draw_outlined), title: Text(t('Редактировать')), onTap: () => Navigator.pop(c, 'edit')),
          if (!item.sketch) ListTile(leading: const Icon(Icons.short_text), title: Text(t('Подпись')), onTap: () => Navigator.pop(c, 'caption')),
          if (!item.sketch) ListTile(leading: const Icon(Icons.draw_outlined), title: Text(t('Зарисовка поверх фото')), onTap: () => Navigator.pop(c, 'over')),
          ListTile(leading: Icon(Icons.delete_outline, color: Gn.of(c).dg), title: Text(t('Удалить'), style: TextStyle(color: Gn.of(c).dg)), onTap: () => Navigator.pop(c, 'delete')),
        ]),
      ),
    );
    if (!mounted || action == null) return;
    switch (action) {
      case 'open':
        await Navigator.push(context, MaterialPageRoute(builder: (_) => MediaViewer(items: items, index: index, measurements: _ms)));
      case 'edit':
        await _addSketch(old: item.data);
      case 'over':
        final img = await loadUiImage(AppScope.of(context), item.data['file'] as String?);
        final h = img == null ? 1200.0 : (1600 * img.height / img.width).roundToDouble();
        if (!mounted) return;
        final res = await Navigator.push<SketchResult>(
          context,
          MaterialPageRoute(
            fullscreenDialog: true,
            builder: (_) => SketchScreen(
              doc: emptySketchDoc(bg: {'type': 'photo', 'photo': item.data['file']}, h: h),
              recordId: _id ?? '',
              photo: img,
              measurements: _ms,
              samples: _samples,
            ),
          ),
        );
        if (res == null || !mounted) return;
        final file = FileStore.newId('sk');
        await AppScope.of(context).sync.files.putJson(widget.ws, file, res.doc);
        _change(() => _sketches.add({'id': sketchUid('s'), 'kind': res.kind, 'title': res.title, 'file': file, 'photo': item.data['file']}));
      case 'caption':
        final c = TextEditingController(text: localText(item.data['caption']));
        final text = await showDialog<String>(
          context: context,
          builder: (ctx) => AlertDialog(
            title: Text(t('Подпись')),
            content: TextField(controller: c, autofocus: true, decoration: InputDecoration(hintText: t('общий вид, контакт пород…'))),
            actions: [
              TextButton(onPressed: () => Navigator.pop(ctx), child: Text(t('Отмена'))),
              FilledButton(onPressed: () => Navigator.pop(ctx, c.text.trim()), child: Text(t('Готово'))),
            ],
          ),
        );
        if (text != null) _change(() => item.data['caption'] = text);
        final i = _photos.indexWhere((p) => p['id'] == item.data['id']);
        if (i >= 0) _photos[i] = item.data;
      case 'delete':
        _change(() {
          if (item.sketch) {
            _sketches.removeWhere((s) => s['id'] == item.data['id']);
          } else {
            _photos.removeWhere((p) => p['id'] == item.data['id']);
          }
        });
    }
  }

  List<Widget> _mediaTabItems() {
    final g = Gn.of(context);
    final items = mediaOf({'sketches': _sketches, 'photos': _photos});
    return <Widget>[
      Row(children: [
        Expanded(
          child: FilledButton.icon(
            onPressed: _busyMedia ? null : () => _addPhoto(ImageSource.camera),
            icon: const Icon(Icons.photo_camera_outlined),
            label: Text(t('Камера')),
          ),
        ),
        const SizedBox(width: 8),
        Expanded(
          child: OutlinedButton.icon(
            onPressed: _busyMedia ? null : () => _addPhoto(ImageSource.gallery),
            icon: const Icon(Icons.photo_library_outlined),
            label: Text(t('Галерея')),
          ),
        ),
      ]),
      const SizedBox(height: 8),
      OutlinedButton.icon(
        style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(48)),
        onPressed: _busyMedia ? null : () => _addSketch(),
        icon: const Icon(Icons.draw_outlined),
        label: Text(t('Зарисовка')),
      ),
      if (_busyMedia) const Padding(padding: EdgeInsets.only(top: 12), child: LinearProgressIndicator()),
      const SizedBox(height: 14),
      if (items.isEmpty)
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 24),
          child: Text(t('Фото и зарисовки сохраняются на телефоне и уходят на сервер при синхронизации'), textAlign: TextAlign.center, style: TextStyle(color: g.mu)),
        )
      else
        MediaGrid(items: items, onTap: _mediaActions, measurements: _ms),
    ];
  }

  // ---------- Описание ----------

  Widget _description() => ListView(padding: const EdgeInsets.all(16), children: [
        _label(_route ? t('Итоги маршрута') : t('Общее описание')),
        TextField(
          controller: _summary,
          minLines: 5,
          maxLines: 12,
          decoration: InputDecoration(hintText: _route ? t('Что пройдено, главные наблюдения, что осталось сделать') : t('Что наблюдали, что проверить…')),
        ),
        if (!_route) ...[
          const SizedBox(height: 12),
          _label(t('Свита / единица')),
          TextField(controller: _unit),
          const SizedBox(height: 12),
          _label(t('Контакты')),
          TextField(controller: _contacts, minLines: 2, maxLines: 5),
        ],
      ]);
}

/// Поле-выбор: подпись сверху, значение и стрелка (крестик — очистить)
class FormSelect extends StatelessWidget {
  const FormSelect({super.key, required this.label, required this.value, this.onTap, this.dot, this.onClear});
  final String label;
  final String value;
  final VoidCallback? onTap;
  final VoidCallback? onClear;
  final Color? dot;

  @override
  Widget build(BuildContext context) {
    final g = Gn.of(context);
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Padding(
        padding: const EdgeInsets.only(bottom: 6),
        child: Text(label, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: g.mu)),
      ),
      Material(
        color: g.sf,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12), side: BorderSide(color: g.bd)),
        child: InkWell(
          borderRadius: BorderRadius.circular(12),
          onTap: onTap,
          child: Container(
            height: 46,
            padding: const EdgeInsets.only(left: 12, right: 4),
            child: Row(children: [
              if (dot != null) ...[Container(width: 10, height: 10, decoration: BoxDecoration(color: dot, shape: BoxShape.circle)), const SizedBox(width: 8)],
              Expanded(child: Text(value, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 15))),
              if (onClear != null)
                IconButton(visualDensity: VisualDensity.compact, onPressed: onClear, icon: Icon(Icons.close, size: 18, color: g.mu))
              else if (onTap != null)
                Padding(padding: const EdgeInsets.only(right: 8), child: Icon(Icons.expand_more, size: 20, color: g.mu)),
            ]),
          ),
        ),
      ),
    ]);
  }
}

/// Средние по элементам (Фишер) — MeasureStats на сайте
class MeasureStatsCard extends StatelessWidget {
  const MeasureStatsCard({super.key, required this.stats});
  final List<({String el, int n, double az, double dip, double? k})> stats;

  @override
  Widget build(BuildContext context) {
    final g = Gn.of(context);
    final head = TextStyle(fontSize: 12, color: g.mu);
    return GnCard(
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        H2(t('Средние по элементам')),
        const SizedBox(height: 8),
        Row(children: [
          Expanded(flex: 4, child: Text(t('Элемент'), style: head)),
          Expanded(flex: 2, child: Text(t('Замеров'), style: head)),
          Expanded(flex: 3, child: Text(t('Среднее'), style: head)),
          Expanded(flex: 2, child: Text('k', style: head)),
        ]),
        for (final x in stats)
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Row(children: [
              Expanded(
                flex: 4,
                child: Text.rich(TextSpan(children: [
                  TextSpan(text: '${x.el} ', style: const TextStyle(fontWeight: FontWeight.w700)),
                  TextSpan(text: elementName(x.el), style: TextStyle(fontSize: 12, color: g.mu)),
                ]), maxLines: 1, overflow: TextOverflow.ellipsis),
              ),
              Expanded(flex: 2, child: Text('${x.n}', style: monoStyle.copyWith(color: g.tx))),
              Expanded(flex: 3, child: Text('${pad3(x.az)}/${x.dip.round()}', style: monoStyle.copyWith(fontWeight: FontWeight.w700, color: g.tx))),
              Expanded(flex: 2, child: Text(x.k == null ? '—' : x.k! >= 1000 ? '> 999' : '${x.k!.round()}', style: monoStyle.copyWith(color: g.mu))),
            ]),
          ),
        const SizedBox(height: 8),
        Text(t('Среднее по Фишеру: у плоскостей — по полюсам, у линейностей — по направлениям. Чем больше k, тем меньше разброс.'), style: TextStyle(fontSize: 11, color: g.mu)),
      ]),
    );
  }
}

/// Литологическая колонка скважины: интервалы сверху вниз, цвет — по породе
class WellColumn extends StatelessWidget {
  const WellColumn({super.key, required this.intervals, this.height = 240, this.width = 34});
  final List<Map<String, dynamic>> intervals; // отсортированы, с from/to
  final double height, width;

  @override
  Widget build(BuildContext context) {
    final g = Gn.of(context);
    final top = (intervals.first['from'] as num).toDouble();
    final bottom = intervals.map((x) => (x['to'] as num).toDouble()).reduce((a, b) => a > b ? a : b);
    final span = (bottom - top) <= 0 ? 1.0 : bottom - top;
    return Container(
      width: width,
      height: height,
      decoration: BoxDecoration(border: Border.all(color: g.tx.withValues(alpha: .6))),
      child: Stack(children: [
        for (final x in intervals)
          Positioned(
            left: 0,
            right: 0,
            top: ((x['from'] as num) - top) / span * (height - 2),
            height: (((x['to'] as num) - (x['from'] as num)) / span * (height - 2)).clamp(1, height),
            child: Container(
              decoration: BoxDecoration(color: rockColor(localText(x['rock'])), border: Border(bottom: BorderSide(color: g.tx.withValues(alpha: .4), width: .5))),
            ),
          ),
      ]),
    );
  }
}

/// Запись трека GPS: начать, пауза, продолжить, закончить; сколько пройдено
class TrackerCard extends StatelessWidget {
  const TrackerCard({super.key, required this.ws, required this.id, required this.onStart, this.onStop});
  final String ws;
  final String? id;
  final Future<void> Function() onStart;
  final VoidCallback? onStop;

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final tr = app.tracker;
    final g = Gn.of(context);
    return ListenableBuilder(
      listenable: tr,
      builder: (context, _) {
        final mine = id != null && tr.isFor(ws, id!);
        if (tr.active && !mine) {
          return GnCard(
            color: g.wns,
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Text(t('Идёт запись трека другого маршрута ({x}). Остановите её, чтобы писать трек здесь.', {'x': tr.label ?? tr.id}), style: const TextStyle(fontSize: 13)),
              const SizedBox(height: 8),
              OutlinedButton(onPressed: () => tr.stop(), child: Text(t('Остановить запись'))),
            ]),
          );
        }
        if (!mine) {
          return GnCard(
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              H2(t('Запись трека по GPS')),
              const SizedBox(height: 6),
              Text(t('Телефон пишет трек, пока вы идёте по маршруту, — и с выключенным экраном. Точки наблюдения ставьте по ходу кнопкой «Точка здесь».'), style: TextStyle(fontSize: 13, color: g.mu)),
              const SizedBox(height: 10),
              FilledButton.icon(
                style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(48)),
                onPressed: id == null ? null : onStart,
                icon: const Icon(Icons.fiber_manual_record),
                label: Text(tr.line.isEmpty ? t('Начать запись трека') : t('Продолжить запись трека')),
              ),
            ]),
          );
        }
        final fix = tr.lastFix;
        return GnCard(
          color: tr.paused ? null : g.acs,
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Row(children: [
              Icon(tr.paused ? Icons.pause_circle_outline : Icons.fiber_manual_record, color: tr.paused ? g.mu : g.dg, size: 18),
              const SizedBox(width: 8),
              Expanded(child: Text(tr.paused ? t('Запись трека на паузе') : t('Идёт запись трека'), style: const TextStyle(fontWeight: FontWeight.w700))),
              if (fix?.acc != null) Text('±${fix!.acc!.round()} ${unitM()}', style: TextStyle(fontSize: 12, color: (fix.acc ?? 0) > TrackRecorder.maxAccM ? g.wn : g.mu)),
            ]),
            const SizedBox(height: 8),
            Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
              ElapsedClock(style: monoStyle.copyWith(fontSize: 28, fontWeight: FontWeight.w700, color: g.tx)),
              const SizedBox(width: 12),
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.only(bottom: 4),
                  child: Text(
                    '${distanceText(tr.lengthM)} · ${t('вершин: {n}', {'n': tr.line.length})}',
                    style: monoStyle.copyWith(fontSize: 15, fontWeight: FontWeight.w700, color: g.tx),
                  ),
                ),
              ),
            ]),
            if (fix == null && !tr.paused)
              Padding(padding: const EdgeInsets.only(top: 4), child: Text(t('Ищем спутники…'), style: TextStyle(fontSize: 12, color: g.mu))),
            if (tr.notificationsOff)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Row(children: [
                  Expanded(
                    child: Text(t('Уведомления выключены — с выключенным экраном запись может остановиться'), style: TextStyle(fontSize: 12, color: g.dg)),
                  ),
                  TextButton(onPressed: tr.openSettings, child: Text(t('Включить'))),
                ]),
              ),
            if (tr.error != null) Padding(padding: const EdgeInsets.only(top: 6), child: Text(tr.error!, style: TextStyle(fontSize: 12, color: g.dg))),
            if (tr.skipped > 0 && !tr.paused)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Text(t('Пропущено неточных отсчётов GPS: {n}', {'n': tr.skipped}), style: TextStyle(fontSize: 12, color: g.mu)),
              ),
            const SizedBox(height: 10),
            Row(children: [
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: () async {
                    try {
                      tr.paused ? await tr.resume() : await tr.pause();
                    } on LocationError catch (e) {
                      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
                    }
                  },
                  icon: Icon(tr.paused ? Icons.play_arrow : Icons.pause),
                  label: Text(tr.paused ? t('Продолжить') : t('Пауза')),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: FilledButton.icon(
                  style: FilledButton.styleFrom(backgroundColor: g.dg),
                  onPressed: () async {
                    await tr.stop();
                    onStop?.call();
                  },
                  icon: const Icon(Icons.stop),
                  label: Text(t('Закончить')),
                ),
              ),
            ]),
          ]),
        );
      },
    );
  }

}

/// Время записи трека «1:05:42» — обновляется каждую секунду, паузы не считаются
class ElapsedClock extends StatefulWidget {
  const ElapsedClock({super.key, this.style});
  final TextStyle? style;

  @override
  State<ElapsedClock> createState() => _ElapsedClockState();
}

class _ElapsedClockState extends State<ElapsedClock> {
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    _timer = Timer.periodic(const Duration(seconds: 1), (_) {
      if (mounted) setState(() {});
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context).tracker.elapsed.inSeconds;
    return Text('${s ~/ 3600}:${two(s ~/ 60 % 60)}:${two(s % 60)}', style: widget.style);
  }
}

/// Кнопка элемента замера: код и что он означает (S0 — слоистость)
class _ElementButton extends StatelessWidget {
  const _ElementButton({required this.code, required this.on, required this.onTap});
  final String code;
  final bool on;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final g = Gn.of(context);
    return Material(
      color: on ? g.tx : g.sf,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10), side: BorderSide(color: on ? g.tx : g.bd)),
      child: InkWell(
        borderRadius: BorderRadius.circular(10),
        onTap: onTap,
        child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
          Text(code, style: monoStyle.copyWith(fontSize: 15, fontWeight: FontWeight.w700, color: on ? g.bg : elementColor(code))),
          Text(elementName(code), maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 11, color: on ? g.bg : g.mu)),
        ]),
      ),
    );
  }
}
