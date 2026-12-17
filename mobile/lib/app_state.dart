import 'dart:async';
import 'dart:convert';

import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart' show ThemeMode;
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import 'api.dart';
import 'i18n.dart';
import 'local_db.dart';
import 'sync.dart';
import 'tracking.dart';

/// Вход, база на телефоне и синхронизация — одно на всё приложение
class AppState extends ChangeNotifier {
  AppState(this.db, this.api, {FlutterSecureStorage? storage})
      : storage = storage ?? const FlutterSecureStorage(),
        sync = SyncEngine(db, api) {
    tracker = TrackRecorder(db, newOpId: sync.newOpId, onSaved: sync.soon);
  }

  final LocalDb db;
  final Api api;
  final FlutterSecureStorage storage;
  final SyncEngine sync;

  /// Запись трека маршрута по GPS (одна на приложение)
  late final TrackRecorder tracker;

  String? email;
  String? name;
  bool get signedIn => api.token != null;

  /// Настройки телефона (хранятся в meta, на сервер не уходят)
  ThemeMode themeMode = ThemeMode.system;
  String coordFormat = 'dd'; // dd | dms — как «Формат координат» на сайте
  String basemap = 'topo'; // scheme | satellite | topo | geology — как подложки сайта
  /// Текущий проект «ws/id» — в него идут быстрые записи с главной
  String? currentProject;

  StreamSubscription<List<ConnectivityResult>>? _net;
  Timer? _timer;

  Future<void> init() async {
    api.token = await storage.read(key: 'token');
    email = await db.getMeta('user_email');
    name = await db.getMeta('user_name');
    themeMode = ThemeMode.values.asNameMap()[await db.getMeta('theme') ?? ''] ?? ThemeMode.system;
    coordFormat = await db.getMeta('coord_format') ?? 'dd';
    basemap = await db.getMeta('basemap') ?? 'topo';
    // Язык: выбранный раньше, иначе язык телефона (uz/en), иначе русский
    final saved = Lang.values.asNameMap()[await db.getMeta('lang') ?? ''];
    final device = PlatformDispatcher.instance.locale.languageCode;
    L.lang = saved ?? (device == 'uz' ? Lang.uz : device == 'en' ? Lang.en : Lang.ru);
    currentProject = await db.getMeta('current_project');
    sync.onUnauthorized = _expired;
    await sync.load();
    if (signedIn) _startAuto();
    notifyListeners();
    if (signedIn) unawaited(tracker.restore().catchError((_) {}));
  }

  /// Прибор, азимуты и склонение прошлого замера — подставляются в новый (как на сайте)
  Future<Map<String, dynamic>?> attitudeDefaults() async {
    final raw = await db.getMeta('attitude_defaults');
    if (raw == null) return null;
    try {
      return Map<String, dynamic>.from(jsonDecode(raw) as Map);
    } catch (_) {
      return null;
    }
  }

  Future<void> saveAttitudeDefaults(Map<String, dynamic> v) => db.setMeta('attitude_defaults', jsonEncode(v));

  Future<void> setTheme(ThemeMode m) async {
    themeMode = m;
    await db.setMeta('theme', m.name);
    notifyListeners();
  }

  Future<void> setLang(Lang l) async {
    L.lang = l;
    await db.setMeta('lang', l.name);
    notifyListeners();
  }

  Future<void> setBasemap(String id) async {
    basemap = id;
    await db.setMeta('basemap', id);
    notifyListeners();
  }

  Future<void> setCoordFormat(String f) async {
    coordFormat = f;
    await db.setMeta('coord_format', f);
    notifyListeners();
  }

  Future<void> setCurrentProject(String ws, String id) async {
    currentProject = '$ws/$id';
    await db.setMeta('current_project', currentProject);
  }

  /// Вход. Если входит другой человек — данные прошлого с телефона стираются.
  Future<void> login(String mail, String password) => _signIn(api.login(mail.trim(), password));

  /// Регистрация — тот же аккаунт, что на сайте
  Future<void> register(String name, String mail, String password) =>
      _signIn(api.register(name.trim(), mail.trim(), password));

  Future<void> _signIn(Future<Map<String, dynamic>> request) async {
    final res = await request;
    final user = res['user'] as Map<String, dynamic>;
    final newEmail = (user['email'] as String).toLowerCase();
    if (email != null && email != newEmail) {
      await tracker.stop();
      await db.wipe();
    }
    api.token = res['token'] as String;
    await storage.write(key: 'token', value: api.token);
    email = newEmail;
    name = user['name'] as String? ?? '';
    await db.setMeta('user_email', email);
    await db.setMeta('user_name', name);
    await sync.load();
    _startAuto();
    notifyListeners();
    unawaited(sync.run());
  }

  /// Выход. Неотправленные записи остаются на телефоне и уйдут после следующего входа.
  Future<void> logout() async {
    try {
      await api.logout();
    } catch (_) {}
    await _forget();
  }

  void _expired() => _forget();

  Future<void> _forget() async {
    api.token = null;
    await storage.delete(key: 'token');
    _stopAuto();
    notifyListeners();
  }

  void _startAuto() {
    _stopAuto();
    // Связь появилась — сразу синхронизируем; и раз в минуту, пока приложение открыто
    // (карты и записи, добавленные на сайте, приходят без ожидания)
    _net = Connectivity().onConnectivityChanged.listen((r) {
      if (r.any((x) => x != ConnectivityResult.none)) sync.run();
    });
    _timer = Timer.periodic(const Duration(minutes: 1), (_) => sync.run());
  }

  void _stopAuto() {
    _net?.cancel();
    _timer?.cancel();
    _net = null;
    _timer = null;
  }

  void resumed() {
    if (signedIn) sync.run();
  }

  @override
  void dispose() {
    _stopAuto();
    super.dispose();
  }
}

/// Текст с сайта бывает строкой или { ru, uz, en }
String localText(Object? v, [String lang = 'ru']) {
  if (v is String) return v;
  if (v is Map) return (v[lang] ?? v['ru'] ?? v['en'] ?? '').toString();
  return '';
}
