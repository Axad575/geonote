import 'dart:async';
import 'dart:convert';
import 'dart:io' show Platform;

import 'dart:ui' show Color;

import 'package:flutter/foundation.dart';
import 'package:geolocator/geolocator.dart';
import 'package:permission_handler/permission_handler.dart';

import 'i18n.dart';
import 'local_db.dart';
import 'location.dart';
import 'model.dart';
import 'record_types.dart';

/// Запись трека маршрута по GPS.
///
/// Трек пишется в запись маршрута (поля track, trackKm, coords — как на сайте), раз в 30 секунд
/// и при остановке, поэтому ничего не теряется, если приложение закроют. На Android работает
/// и с выключенным экраном: геолокация идёт через службу с уведомлением «Идёт запись трека».
/// Одновременно пишется один маршрут; что пишется — хранится в meta «tracking».
class TrackRecorder extends ChangeNotifier {
  TrackRecorder(this.db, {required this.newOpId, this.onSaved});

  final LocalDb db;
  final String Function() newOpId;

  /// После сохранения трека в базу — запустить синхронизацию
  VoidCallback? onSaved;

  String? ws, id, label;
  bool paused = false;
  DateTime? startedAt;
  List<List<double>> line = [];
  Fix? lastFix;
  String? error;

  /// Сколько точек GPS отброшено из-за плохой точности
  int skipped = 0;

  /// Уведомления запрещены — Android прячет уведомление о записи и может остановить её в фоне
  bool notificationsOff = false;

  // Время в пути без пауз: накоплено до последней паузы + текущий отрезок
  int _activeMs = 0;
  DateTime? _runSince;

  /// Сколько идёт запись (паузы не считаются)
  Duration get elapsed => Duration(milliseconds: _activeMs + (_runSince == null ? 0 : DateTime.now().difference(_runSince!).inMilliseconds));

  /// Точнее — пишем, грубее — пропускаем (в ущельях и под деревьями GPS «гуляет»)
  static const maxAccM = 35.0;

  StreamSubscription<Position>? _sub;
  Timer? _timer;
  bool _dirty = false;
  DateTime? _savedAt; // когда трек последний раз записан в запись маршрута
  double? _speed; // м/с с последней точки GPS

  /// Даже стоя на месте (описание обнажения) запись маршрута обновляется не реже — сайт
  /// показывает «Идёт запись», пока обновление не старше 3 минут (lib/routes.js routeLive)
  static const liveHeartbeat = Duration(seconds: 100);

  bool get active => id != null;
  bool isFor(String ws, String id) => this.ws == ws && this.id == id;
  double get lengthM => lineLengthM(line);

  // ---------- Управление ----------

  /// После запуска приложения: продолжить запись, если её не остановили
  Future<void> restore() async {
    final raw = await db.getMeta('tracking');
    if (raw == null) return;
    try {
      final m = jsonDecode(raw) as Map<String, dynamic>;
      final r = await db.get('record', m['ws'] as String, m['id'] as String);
      if (r == null) {
        await _clear();
        return;
      }
      ws = r.ws;
      id = r.id;
      label = m['label'] as String?;
      paused = m['paused'] == true;
      startedAt = DateTime.tryParse('${m['startedAt'] ?? ''}');
      _activeMs = (m['activeMs'] as num?)?.toInt() ?? 0;
      // Приложение закрыли во время записи — время с прошлого сохранения не теряем
      final saved = DateTime.tryParse('${m['savedAt'] ?? ''}');
      if (!paused && saved != null) _activeMs += DateTime.now().difference(saved).inMilliseconds;
      _runSince = paused ? null : DateTime.now();
      line = lineOf(r.data['track']);
      notifyListeners();
      if (!paused) await _listen();
    } catch (_) {
      await _clear();
    }
  }

  /// Начать запись трека маршрута ws/id. Продолжает уже записанный трек записи.
  Future<void> start(String ws, String id, {String? label}) async {
    if (active && !isFor(ws, id)) await stop();
    await _checkPermission();
    final r = await db.get('record', ws, id);
    this.ws = ws;
    this.id = id;
    this.label = label;
    paused = false;
    _dirty = true;
    error = null;
    skipped = 0;
    startedAt ??= DateTime.now();
    _activeMs = 0;
    _runSince = DateTime.now();
    line = lineOf(r?.data['track']);
    await _saveMeta();
    notifyListeners();
    await _listen();
  }

  Future<void> pause() async {
    if (!active) return;
    paused = true;
    _dirty = true; // сайт увидит «Пауза»
    _stopClock();
    await _sub?.cancel();
    _sub = null;
    await flush();
    await _saveMeta();
    notifyListeners();
  }

  Future<void> resume() async {
    if (!active) return;
    await _checkPermission();
    paused = false;
    _dirty = true; // сайт снова увидит «Идёт запись»
    error = null;
    _runSince = DateTime.now();
    await _saveMeta();
    notifyListeners();
    await _listen();
  }

  void _stopClock() {
    if (_runSince != null) _activeMs += DateTime.now().difference(_runSince!).inMilliseconds;
    _runSince = null;
  }

  /// Закончить: трек сохраняется в запись, окончание маршрута — сейчас (если не указано)
  Future<void> stop() async {
    if (!active) return;
    await _sub?.cancel();
    _sub = null;
    _timer?.cancel();
    await flush(finish: true);
    await _clear();
  }

  /// Записать трек в запись маршрута
  Future<void> flush({bool finish = false}) async {
    if (!active) return;
    var r = await db.get('record', ws!, id!);
    if (r == null) {
      // Сервер выдал маршруту другой номер — он уже записан в meta (LocalDb._renameRoute)
      final raw = await db.getMeta('tracking');
      final m = raw == null ? null : jsonDecode(raw) as Map<String, dynamic>;
      if (m != null && m['ws'] == ws && m['id'] != id) {
        id = m['id'] as String;
        r = await db.get('record', ws!, id!);
        notifyListeners();
      }
    }
    if (r == null) {
      // Маршрут удалили — запись трека прекращается
      await _sub?.cancel();
      _sub = null;
      await _clear();
      return;
    }
    if (active && !finish) await _saveMeta(); // время в пути — на случай закрытия приложения
    final heartbeat = _savedAt == null || DateTime.now().difference(_savedAt!) >= liveHeartbeat;
    if (!_dirty && !finish && !heartbeat) return;
    final data = Map<String, dynamic>.from(r.data);
    // Live для сайта: последнее положение и время; по окончании — убираем
    final fix = lastFix;
    data['live'] = finish || fix == null
        ? null
        : {
            'at': DateTime.now().toUtc().toIso8601String(),
            'lat': (fix.lat * 1e6).round() / 1e6,
            'lon': (fix.lon * 1e6).round() / 1e6,
            'acc': fix.acc?.roundToDouble(),
            'speed': _speed == null || _speed! < 0 ? null : (_speed! * 10).round() / 10,
            'paused': paused,
          };
    final stored = thinLine(line);
    if (stored.length >= 2 || lineOf(data['track']).length < 2) {
      data['track'] = stored.length >= 2 ? stored : null;
      if (stored.length >= 2) data['trackKm'] = kmOf(stored);
      if (stored.isNotEmpty) data['coords'] = {'lat': stored.first[0], 'lon': stored.first[1], 'acc': null, 'alt': null};
      data['datum'] = 'wgs84';
      data['coordsSrc'] = null;
    }
    if (finish && (data['endDate'] == null || '${data['endDate']}'.isEmpty)) data['endDate'] = nowLocal();
    _dirty = false;
    _savedAt = DateTime.now();
    await db.saveLocal('record', ws!, id!, data, opId: newOpId());
    onSaved?.call();
  }

  /// Трек, нарисованный или очищенный в форме, пока идёт запись
  void replaceLine(List<List<double>> l) {
    line = [...l];
    _dirty = true;
    notifyListeners();
  }

  // ---------- GPS ----------

  Future<void> _checkPermission() async {
    if (!await Geolocator.isLocationServiceEnabled()) throw LocationError(t('Включите геолокацию в настройках телефона'));
    var perm = await Geolocator.checkPermission();
    if (perm == LocationPermission.denied) perm = await Geolocator.requestPermission();
    if (perm == LocationPermission.denied || perm == LocationPermission.deniedForever) {
      throw LocationError(t('Нет доступа к геолокации — разрешите в настройках приложения'));
    }
    if (!kIsWeb && Platform.isAndroid) {
      // Android 13+: без разрешения уведомление о записи не видно, и система может остановить запись в фоне
      try {
        var n = await Permission.notification.status;
        if (!n.isGranted && !n.isPermanentlyDenied) n = await Permission.notification.request();
        notificationsOff = !n.isGranted;
        // Экономия батареи (Xiaomi, Samsung, Huawei…) останавливает запись с выключенным экраном — спросим один раз
        if (await db.getMeta('asked_battery') == null) {
          await db.setMeta('asked_battery', '1');
          if (!await Permission.ignoreBatteryOptimizations.isGranted) await Permission.ignoreBatteryOptimizations.request();
        }
      } catch (_) {}
    }
  }

  /// Открыть настройки приложения (включить уведомления)
  Future<void> openSettings() => openAppSettings();

  LocationSettings _settings() {
    if (!kIsWeb && Platform.isAndroid) {
      return AndroidSettings(
        accuracy: LocationAccuracy.best,
        distanceFilter: 5,
        intervalDuration: const Duration(seconds: 3),
        foregroundNotificationConfig: ForegroundNotificationConfig(
          // Уведомление, пока идёт запись: белый знак Geo-Note, зелёный цвет приложения
          notificationTitle: (label ?? '').isEmpty ? t('Идёт запись трека') : t('Запись трека · {x}', {'x': label}),
          notificationText: t('Geo-Note пишет маршрут по GPS, даже с выключенным экраном. Нажмите, чтобы открыть.'),
          notificationChannelName: t('Запись трека'),
          notificationIcon: const AndroidResource(name: 'ic_stat_geonote', defType: 'drawable'),
          color: const Color(0xFF1E9650),
          setOngoing: true,
          enableWakeLock: true,
        ),
      );
    }
    if (!kIsWeb && (Platform.isIOS || Platform.isMacOS)) {
      return AppleSettings(
        accuracy: LocationAccuracy.best,
        activityType: ActivityType.fitness,
        distanceFilter: 5,
        pauseLocationUpdatesAutomatically: false,
        allowBackgroundLocationUpdates: true,
        showBackgroundLocationIndicator: true,
      );
    }
    return const LocationSettings(accuracy: LocationAccuracy.best, distanceFilter: 5);
  }

  Future<void> _listen() async {
    await _sub?.cancel();
    _sub = Geolocator.getPositionStream(locationSettings: _settings()).listen(_onPosition, onError: (Object e) {
      error = t('GPS недоступен: {x}', {'x': e});
      notifyListeners();
    });
    _timer?.cancel();
    _timer = Timer.periodic(const Duration(seconds: 30), (_) => flush());
  }

  void _onPosition(Position p) {
    final fix = Fix(p.latitude, p.longitude, p.accuracy, p.altitude == 0 ? null : p.altitude, DateTime.now());
    lastFix = fix;
    _speed = p.speed;
    Locator.last = fix; // форма точки возьмёт свежие координаты без ожидания спутников
    error = null;
    if (paused) return;
    if (p.accuracy > maxAccM) {
      skipped++;
      notifyListeners();
      return;
    }
    final pt = [(p.latitude * 1e6).round() / 1e6, (p.longitude * 1e6).round() / 1e6];
    if (line.isNotEmpty) {
      final d = distanceM(line.last[0], line.last[1], pt[0], pt[1]);
      // Стоим на месте (дрожание GPS) — не пишем
      if (d < 4) return;
    }
    line.add(pt);
    _dirty = true;
    notifyListeners();
  }

  // ---------- meta ----------

  Future<void> _saveMeta() => db.setMeta(
      'tracking',
      jsonEncode({
        'ws': ws,
        'id': id,
        'label': label,
        'paused': paused,
        'startedAt': startedAt?.toIso8601String(),
        'activeMs': elapsed.inMilliseconds,
        'savedAt': DateTime.now().toIso8601String(),
      }));

  Future<void> _clear() async {
    _timer?.cancel();
    ws = id = label = null;
    paused = false;
    startedAt = null;
    _activeMs = 0;
    _runSince = null;
    notificationsOff = false;
    line = [];
    lastFix = null;
    skipped = 0;
    await db.setMeta('tracking', null);
    notifyListeners();
  }

  @override
  void dispose() {
    _sub?.cancel();
    _timer?.cancel();
    super.dispose();
  }
}
