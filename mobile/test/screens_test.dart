// Снимки экранов на тестовых данных — сверка с макетами канваса без телефона.
//   GN_SHOTS=1 flutter test test/screens_test.dart --update-goldens
// Картинки — test/goldens/*.png (в git не попадают). Без GN_SHOTS тест пропускается:
// шрифты берутся из кэша Flutter и Windows, на другой машине их может не быть.
import 'dart:convert';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:geonote/api.dart';
import 'package:geonote/app_state.dart';
import 'package:geonote/local_db.dart';
import 'package:geonote/main.dart';
import 'package:geonote/screens/login_screen.dart';
import 'package:geonote/screens/map_screen.dart';
import 'package:geonote/screens/project_screen.dart';
import 'package:geonote/screens/record_form_screen.dart';
import 'package:geonote/screens/record_view_screen.dart';
import 'package:geonote/screens/settings_screen.dart';
import 'package:geonote/screens/shell.dart';
import 'package:geonote/theme.dart';
import 'package:geonote/i18n.dart';
import 'package:geonote/sketch.dart';
import 'package:geonote/screens/sketch_screen.dart';
import 'package:material_ui/material_ui.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

final shots = Platform.environment['GN_SHOTS'] == '1';

Future<void> loadFonts() async {
  Future<ByteData> f(String path) async => ByteData.sublistView(await File(path).readAsBytes());
  const mf = 'C:/dev/flutter/bin/cache/artifacts/material_fonts';
  final roboto = FontLoader('Roboto')
    ..addFont(f('$mf/roboto-regular.ttf'))
    ..addFont(f('$mf/roboto-medium.ttf'))
    ..addFont(f('$mf/roboto-bold.ttf'));
  await roboto.load();
  await (FontLoader('MaterialIcons')..addFont(f('$mf/materialicons-regular.otf'))).load();
  await (FontLoader('monospace')
        ..addFont(f('C:/Windows/Fonts/consola.ttf'))
        ..addFont(f('C:/Windows/Fonts/consolab.ttf')))
      .load();
}

String ago(int days, String time) {
  final d = DateTime.now().subtract(Duration(days: days));
  return '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}T$time';
}

Future<AppState> seed() async {
  final dir = await Directory.systemTemp.createTemp('gn-shots-');
  final db = await LocalDb.open('${dir.path}/s.db', factory: databaseFactoryFfiNoIsolate);
  final ws = [
    {'id': 'personal-1', 'kind': 'personal', 'name': '', 'members': [{'email': 'if@geo.uz', 'name': 'Имя Фамилия', 'role': 'owner', 'status': 'active'}]},
    {
      'id': 'org-1',
      'kind': 'org',
      'name': 'Полевой отряд №3',
      'members': [
        {'email': 'if@geo.uz', 'name': 'Имя Фамилия', 'role': 'owner', 'status': 'active'},
        {'email': 'ak@geo.uz', 'name': 'Азиз Каримов', 'role': 'member', 'status': 'active'},
        {'email': 'ds@geo.uz', 'name': 'Дилноза Саидова', 'role': 'member', 'status': 'active'},
      ],
    },
  ];
  await db.setMeta('workspaces', jsonEncodeList(ws));
  final area = {
    'km2': 42.6,
    'geometry': {
      'type': 'Polygon',
      'coordinates': [
        [[69.20, 41.28], [69.26, 41.27], [69.29, 41.30], [69.27, 41.34], [69.22, 41.345], [69.19, 41.32], [69.20, 41.28]],
      ],
    },
  };
  final tasks = [
    {'id': 't1', 'title': 'Отобрать штуфы по профилю II', 'status': 'todo', 'due': ago(-2, '').substring(0, 10), 'assignee': 'if@geo.uz'},
    {'id': 't2', 'title': 'Замеры трещиноватости, уч. 3', 'status': 'doing', 'due': ago(-4, '').substring(0, 10), 'assignee': 'ak@geo.uz'},
    {'id': 't3', 'title': 'Привязка скважин 1–4', 'status': 'done', 'due': ago(1, '').substring(0, 10), 'assignee': 'ds@geo.uz'},
  ];
  final projects = [
    ('org-1', 'chatkal', {'name': 'Чаткал-2026', 'status': 'active', 'category': 'survey', 'area': area, 'taskList': tasks, 'members': [{'id': 'if@geo.uz', 'role': 'lead'}, {'id': 'ak@geo.uz', 'role': 'member'}, {'id': 'ds@geo.uz', 'role': 'member'}]}),
    ('org-1', 'kyzyl', {'name': 'Кызылкум, участок Б', 'status': 'active', 'category': 'exploration', 'area': {...area, 'km2': 18.1}, 'taskList': tasks.take(2).toList(), 'members': [{'id': 'if@geo.uz', 'role': 'member'}]}),
    ('personal-1', 'train', {'name': 'Учебная практика', 'status': 'archived', 'category': 'training'}),
  ];
  for (final (w, id, data) in projects) {
    await db.applyChanges([{'entity': 'project', 'op': 'upsert', 'id': id, 'workspace': w, 'version': 1, 'data': {...data, 'id': id, 'workspace': w}}]);
  }
  Map<String, dynamic> rec(String type, String date, double lat, double lon, Map<String, dynamic> extra) => {
        'type': type, 'date': date, 'project': 'chatkal', 'author': 'if@geo.uz', 'datum': 'wgs84',
        'coords': {'lat': lat, 'lon': lon, 'acc': 4, 'alt': 612}, 'place': '', 'measurements': [], 'samples': [], 'photos': [], 'summary': '', ...extra,
      };
  final records = {
    'GN-0143': rec('outcrop', ago(0, '14:32'), 41.31234, 69.24012, {
      'rocks': [
        {'id': 'r1', 'name': 'Известняк', 'share': 70, 'color': 'серый', 'grain': 'fine', 'texture': 'massive'},
        {'id': 'r2', 'name': 'Доломит', 'share': 30, 'color': 'кавернозный', 'alteration': 'по трещинам кальцит'},
      ],
      'rock': 'Известняк · Доломит',
      'measurements': [
        {'id': 'm1', 'el': 'S0', 'az': 45, 'dip': 32, 'quality': 'good'},
        {'id': 'm2', 'el': 'J1', 'az': 128, 'dip': 76, 'quality': 'fair'},
      ],
      'samples': [{'id': 'S-0143-A', 'kind': 'rock', 'method': 'grab', 'analysis': 'thinSection', 'status': 'taken', 'weight': 1.2}],
      'place': 'Правый борт сая, 300 м выше моста',
      'summary': 'Моноклиналь с падением на СВ под 30°. Две системы трещин.',
    }),
    'GN-0142': rec('attitude', ago(0, '13:50'), 41.305, 69.235, {
      'measurements': [
        {'id': 'm1', 'el': 'S0', 'az': 45, 'dip': 32},
        {'id': 'm2', 'el': 'J1', 'az': 128, 'dip': 76},
      ],
    }),
    'GN-0141': rec('sample', ago(0, '12:18'), 41.36, 69.30, {
      'samples': [for (var i = 0; i < 12; i++) {'id': 'S-0141-${String.fromCharCode(65 + i)}', 'kind': 'rock', 'method': 'grab', 'weight': 1.2}],
    }),
    'GN-0140': rec('well', ago(1, '17:40'), 41.30, 69.25, {'wellNo': '4', 'depth': 12.5, 'intervals': [{'from': 0, 'to': 0.4, 'rock': 'почва'}, {'from': 0.4, 'to': 12.5, 'rock': 'гранит'}]}),
    'GN-0139': rec('outcrop', ago(1, '15:02'), 41.32, 69.22, {'rock': 'песчаник · алевролит'}),
    'GN-0138': rec('outcrop', ago(2, '16:12'), 41.29, 69.21, {'rock': 'сланец глинистый', 'draft': true}),
  };
  for (final e in records.entries) {
    await db.applyChanges([{'entity': 'record', 'op': 'upsert', 'id': e.key, 'workspace': 'org-1', 'version': 1, 'data': e.value}]);
  }
  // Одна запись ждёт отправки
  await db.saveLocal('record', 'org-1', 'GN-0143', records['GN-0143']!, opId: 'op-1');

  final app = AppState(db, Api(base: 'http://127.0.0.1:9'));
  app.api.token = 'test';
  app.email = 'if@geo.uz';
  app.name = 'Имя Фамилия';
  app.currentProject = 'org-1/chatkal';
  await app.sync.load();
  app.sync.lastSync = DateTime.now();
  return app;
}

String jsonEncodeList(Object v) => const JsonEncoder().convert(v);

Future<void> shoot(WidgetTester tester, AppState app, Widget screen, String name,
    {ThemeMode mode = ThemeMode.light, Size size = const Size(390, 844), String? tab}) async {
  tester.view.physicalSize = size * 2;
  tester.view.devicePixelRatio = 2;
  app.themeMode = mode;
  await tester.runAsync(() async {
    await tester.pumpWidget(const SizedBox());
    await tester.pumpWidget(AppScope(
      app: app,
      child: MaterialApp(
        debugShowCheckedModeBanner: false,
        theme: buildTheme(Brightness.light),
        darkTheme: buildTheme(Brightness.dark),
        themeMode: mode,
        home: screen,
      ),
    ));
    for (var i = 0; i < 6; i++) {
      await Future<void>.delayed(const Duration(milliseconds: 120));
      await tester.pump();
    }
  });
  await tester.pump(const Duration(milliseconds: 400));
  if (tab != null) {
    await tester.tap(find.textContaining(tab).first);
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 200)));
    await tester.pumpAndSettle();
  }
  await expectLater(find.byType(MaterialApp), matchesGoldenFile('goldens/$name.png'));
}

void main() {
  sqfliteFfiInit();

  testWidgets('экраны', (tester) async {
    await tester.runAsync(loadFonts);
    final app = (await tester.runAsync(seed))!;
    await shoot(tester, app, const LoginScreen(), 'login');
    await shoot(tester, app, const Shell(), 'home');
    await shoot(tester, app, const Shell(), 'home_dark', mode: ThemeMode.dark);
    await shoot(tester, app, const Shell(initialTab: 1), 'records');
    await shoot(tester, app, const Shell(initialTab: 3), 'projects');
    await shoot(tester, app, const ProjectScreen(ws: 'org-1', id: 'chatkal'), 'project');
    await shoot(tester, app, const RecordViewScreen(ws: 'org-1', id: 'GN-0143'), 'record');
    final r = (await tester.runAsync(() => app.db.get('record', 'org-1', 'GN-0143')))!;
    await shoot(tester, app, RecordFormScreen(ws: 'org-1', record: r), 'form');
    await shoot(tester, app, const Scaffold(body: MapScreen()), 'map');
    await shoot(tester, app, const SettingsScreen(), 'settings');
    // Зарисовка со всеми знаками
    final doc = emptySketchDoc();
    doc['shapes'] = [
      {'id': 'a', 't': 'pen', 'c': '#1f2328', 'w': 4, 'pts': [for (var i = 0; i < 40; i++) [100.0 + i * 30, 500 + 60 * (i % 7 - 3).abs().toDouble(), 0.5]]},
      {'id': 'b', 't': 'arrow', 'c': '#cf222e', 'w': 4, 'a': [200, 900], 'b': [600, 800]},
      {'id': 'c', 't': 'text', 'c': '#0969da', 'w': 4, 'x': 650, 'y': 820, 'text': 'контакт', 'size': 30},
      {'id': 'd', 't': 'calib', 'c': '#0969da', 'w': 2, 'a': [100, 1100], 'b': [500, 1100], 'm': 2},
      {'id': 'e', 't': 'scalebar', 'c': '#1f2328', 'w': 2, 'x': 60, 'y': 1130, 'u': {'m': 'м', 'cm': 'см', 'mm': 'мм', 'km': 'км'}},
      {'id': 'f', 't': 'north', 'c': '#1f2328', 'w': 4, 'x': 1450, 'y': 160, 'rot': 20},
      {'id': 'g', 't': 'sample', 'c': '#bf8700', 'w': 4, 'x': 900, 'y': 300, 'label': 'S-0143-A'},
      {'id': 'h', 't': 'attitude', 'c': '#1a7f37', 'w': 4, 'x': 400, 'y': 250, 'm': 'm1', 'el': 'S0', 'az': 45, 'dip': 32},
      {'id': 'i', 't': 'attitude', 'c': '#0969da', 'w': 4, 'x': 1200, 'y': 600, 'm': 'm2', 'el': 'J1', 'az': 128, 'dip': 76},
      {'id': 'j', 't': 'attitude', 'c': '#8a5a2b', 'w': 4, 'x': 1100, 'y': 950, 'm': 'x', 'el': 'F', 'az': 300, 'dip': 60},
      {'id': 'k', 't': 'attitude', 'c': '#cf222e', 'w': 4, 'x': 700, 'y': 1000, 'm': 'y', 'el': 'L', 'az': 95, 'dip': 12},
    ];
    await shoot(tester, app, SketchScreen(doc: doc, recordId: 'GN-0143', samples: const [], measurements: const []), 'sketch');
    // Английский язык
    L.lang = Lang.en;
    await shoot(tester, app, const Shell(), 'home_en');
    await shoot(tester, app, RecordFormScreen(ws: 'org-1', record: r), 'form_en');
    L.lang = Lang.uz;
    await shoot(tester, app, const RecordViewScreen(ws: 'org-1', id: 'GN-0143'), 'record_uz');
    L.lang = Lang.ru;
    // Планшет 1024 × 768 (макеты Tab*)
    const tab = Size(1024, 768);
    await shoot(tester, app, const Shell(), 'tab_home', size: tab);
    await shoot(tester, app, const Shell(initialTab: 1), 'tab_records', size: tab);
    await shoot(tester, app, const Shell(initialTab: 2), 'tab_map', size: tab);
    await shoot(tester, app, const Shell(initialTab: 3), 'tab_projects', size: tab);
    await shoot(tester, app, Scaffold(body: Row(children: [const SizedBox(width: 84), Expanded(child: ProjectScreen(ws: 'org-1', id: 'chatkal', onBack: () {}))])), 'tab_project', size: tab);
    await shoot(tester, app, RecordFormScreen(ws: 'org-1', record: r), 'tab_form', size: tab);
    await shoot(tester, app, SketchScreen(doc: doc, recordId: 'GN-0143', samples: const [], measurements: const []), 'tab_sketch', size: tab);
    await shoot(tester, app, const Shell(initialTab: 1), 'tab_records_dark', size: tab, mode: ThemeMode.dark);
  }, skip: !shots);

  testWidgets('типы записей: замер, скважина, маршрут', (tester) async {
    await tester.runAsync(loadFonts);
    final app = (await tester.runAsync(seed))!;
    await tester.runAsync(() async {
      Map<String, dynamic> base(String type, Map<String, dynamic> x) => {
            'type': type, 'date': ago(0, '09:10'), 'project': 'chatkal', 'author': 'if@geo.uz', 'datum': 'wgs84',
            'place': '', 'measurements': [], 'samples': [], 'photos': [], 'summary': '', ...x,
          };
      final track = [for (var i = 0; i < 30; i++) [41.30 + i * 0.0012, 69.23 + (i % 6) * 0.0009 + i * 0.0006]];
      await app.db.applyChanges([
        {'entity': 'record', 'op': 'upsert', 'id': 'GN-0150', 'workspace': 'org-1', 'version': 1, 'data': base('route', {
          'routeNo': 'М-3', 'endDate': ago(0, '16:40'), 'crew': 'Имя Фамилия, Азиз Каримов', 'goal': 'Проследить контакт известняков',
          'weather': 'ясно, +12 °C', 'track': track, 'trackKm': 4.21, 'coords': {'lat': track.first[0], 'lon': track.first[1]},
        })},
        for (var i = 0; i < 3; i++)
          {'entity': 'record', 'op': 'upsert', 'id': 'GN-015${i + 1}', 'workspace': 'org-1', 'version': 1, 'data': base(i == 1 ? 'attitude' : 'outcrop', {
            'routeId': 'GN-0150', 'routePoint': i + 1, 'interval': i == 0 ? 'От лагеря по тропе вверх по саю' : 'Высыпки песчаника, задернованно',
            'coords': {'lat': track[i * 12][0], 'lon': track[i * 12][1]}, 'rock': ['известняк', '', 'доломит'][i],
            if (i == 1) 'measurements': [{'id': 'm1', 'el': 'S0', 'az': 40, 'dip': 30}],
          })},
        {'entity': 'record', 'op': 'upsert', 'id': 'GN-0160', 'workspace': 'org-1', 'version': 1, 'data': base('well', {
          'wellNo': 'С-12', 'drillMethod': 'core', 'rig': 'УКБ-200', 'diameter': 76, 'incl': 75, 'wellAz': 120, 'depthPlan': 30, 'depth': 24.6,
          'waterFound': 8.2, 'waterLevel': 6.9, 'coords': {'lat': 41.30, 'lon': 69.25},
          'intervals': [
            {'id': 'a', 'from': 0, 'to': 0.4, 'rock': 'почвенно-растительный слой', 'recovery': 100},
            {'id': 'b', 'from': 0.4, 'to': 6.2, 'rock': 'суглинок', 'desc': 'бурый, с дресвой', 'recovery': 80},
            {'id': 'c', 'from': 6.2, 'to': 15, 'rock': 'кора выветривания', 'recovery': 65},
            {'id': 'd', 'from': 15, 'to': 24.6, 'rock': 'гранит', 'desc': 'трещиноватый', 'recovery': 92},
          ],
          'samples': [{'id': 'S-0160-A', 'kind': 'ore', 'method': 'core', 'from': 15, 'to': 16.5, 'weight': 3.2, 'status': 'sent', 'lab': 'ЦЛ Госкомгеологии', 'result': ''}],
        })},
        {'entity': 'record', 'op': 'upsert', 'id': 'GN-0161', 'workspace': 'org-1', 'version': 1, 'data': base('attitude', {
          'instrument': 'compass', 'azRef': 'magnetic', 'declination': 5.2, 'coords': {'lat': 41.31, 'lon': 69.24},
          'measurements': [
            {'id': 'm1', 'el': 'S0', 'az': 40, 'dip': 30}, {'id': 'm2', 'el': 'S0', 'az': 48, 'dip': 34}, {'id': 'm3', 'el': 'S0', 'az': 44, 'dip': 31},
            {'id': 'm4', 'el': 'J1', 'az': 130, 'dip': 78}, {'id': 'm5', 'el': 'J1', 'az': 126, 'dip': 74},
          ],
        })},
      ]);
    });
    Future<Obj> get(String id) async => (await tester.runAsync<Obj?>(() => app.db.get('record', 'org-1', id)))!;
    await shoot(tester, app, const RecordViewScreen(ws: 'org-1', id: 'GN-0150'), 'type_route_view');
    await shoot(tester, app, const RecordViewScreen(ws: 'org-1', id: 'GN-0160'), 'type_well_view');
    await shoot(tester, app, const RecordViewScreen(ws: 'org-1', id: 'GN-0161'), 'type_attitude_view');
    await shoot(tester, app, const RecordViewScreen(ws: 'org-1', id: 'GN-0152'), 'type_point_view');
    final route = await get('GN-0150');
    await shoot(tester, app, RecordFormScreen(ws: 'org-1', record: route), 'type_route_form');
    await shoot(tester, app, RecordFormScreen(ws: 'org-1', record: route), 'type_route_track', tab: 'Трек и точки');
    final well = await get('GN-0160');
    await shoot(tester, app, RecordFormScreen(ws: 'org-1', record: well), 'type_well_drill', tab: 'Бурение');
    await shoot(tester, app, RecordFormScreen(ws: 'org-1', record: well), 'type_well_log', tab: 'Разрез');
    final att = await get('GN-0161');
    await shoot(tester, app, RecordFormScreen(ws: 'org-1', record: att), 'type_attitude_form', tab: 'Замеры');
    await shoot(tester, app, RecordFormScreen(ws: 'org-1', type: 'well', project: (await tester.runAsync<Obj?>(() => app.db.get('project', 'org-1', 'chatkal')))!), 'type_well_new');
  }, skip: !shots);
}

