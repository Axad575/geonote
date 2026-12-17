import 'dart:math' as math;

import 'package:material_ui/material_ui.dart' show Color;

import 'app_state.dart' show localText;
import 'i18n.dart';
import 'local_db.dart';
import 'model.dart';

/// Особенности типов записей — как lib/record-types.js на сайте:
/// порядок разделов, замер (прибор, склонение, средние), образец, скважина.

// ---------- Порядок разделов (LAYOUT на сайте) ----------

/// Вкладки формы после «Станции» по типу записи
const formLayout = <String, List<String>>{
  'outcrop': ['rock', 'measurements', 'samples', 'photos', 'summary'],
  'attitude': ['measurements', 'rock', 'samples', 'photos', 'summary'],
  'sample': ['samples', 'rock', 'measurements', 'photos', 'summary'],
  'well': ['well', 'lithology', 'samples', 'photos', 'summary'],
  'route': ['track', 'photos', 'summary'],
};
List<String> layoutOf(String? type) => formLayout[type] ?? formLayout['outcrop']!;

// ---------- Замер ----------

// Значение — русская подпись (ключ перевода), показывать через t() / label()
const instruments = {'compass': 'Горный компас', 'brunton': 'Брантон', 'clar': 'Компас Клара', 'phone': 'Телефон'};
const azRefs = {'magnetic': 'магнитные', 'true': 'истинные (поправка введена)'};

double _norm360(double a) => ((a % 360) + 360) % 360;

/// Истинный азимут из магнитного: восточное склонение со знаком «+»
double? trueAz(num? az, num? decl) => az == null || decl == null ? null : _norm360(az.toDouble() + decl.toDouble());

/// Нужен ли столбец истинного азимута: азимуты магнитные и склонение известно
bool needsTrueAz(Map<String, dynamic> r) => r['azRef'] == 'magnetic' && r['declination'] is num && r['declination'] != 0;

String pad3(num n) => (n.round() % 360).toString().padLeft(3, '0');

bool isLineation(String? el) => el == 'L';

/// Среднее направление (Фишер): плоскость — по полюсам, линейность — по направлениям
({int n, double az, double dip, double? k})? meanOrientation(List<Map<String, dynamic>> list, bool lineation) {
  const rad = math.pi / 180;
  var sx = 0.0, sy = 0.0, sz = 0.0;
  for (final m in list) {
    final az = (m['az'] as num).toDouble(), dip = (m['dip'] as num).toDouble();
    final trend = lineation ? az : az + 180;
    final plunge = lineation ? dip : 90 - dip;
    sx += math.cos(plunge * rad) * math.cos(trend * rad);
    sy += math.cos(plunge * rad) * math.sin(trend * rad);
    sz += math.sin(plunge * rad);
  }
  final r = math.sqrt(sx * sx + sy * sy + sz * sz);
  if (r == 0) return null;
  var x = sx / r, y = sy / r, z = sz / r;
  if (z < 0) (x, y, z) = (-x, -y, -z); // нижняя полусфера
  final trend = _norm360(math.atan2(y, x) / rad);
  final plunge = math.asin(math.min(1, z)) / rad;
  final n = list.length;
  final k = n >= 2 && n - r > 1e-9 ? (n - 1) / (n - r) : null;
  return lineation ? (n: n, az: trend, dip: plunge, k: k) : (n: n, az: _norm360(trend + 180), dip: 90 - plunge, k: k);
}

/// Сводка по элементам: S0, J1… — число замеров и среднее
List<({String el, int n, double az, double dip, double? k})> statsByElement(List<Map<String, dynamic>> ms) {
  final valid = ms.where((m) => m['az'] is num && m['dip'] is num).toList();
  final els = <String>[];
  for (final m in valid) {
    final el = '${m['el'] ?? ''}';
    if (!els.contains(el)) els.add(el);
  }
  final out = <({String el, int n, double az, double dip, double? k})>[];
  for (final el in els) {
    final s = meanOrientation(valid.where((m) => '${m['el'] ?? ''}' == el).toList(), isLineation(el));
    if (s != null) out.add((el: el, n: s.n, az: s.az, dip: s.dip, k: s.k));
  }
  return out;
}

// ---------- Образцы ----------

/// «4 шт. · 6,2 кг · в лаборатории: 2»
String samplesCaption(List<Map<String, dynamic>> samples) {
  final kg = samples.fold<double>(0, (a, s) => a + ((s['weight'] as num?)?.toDouble() ?? 0));
  final sent = samples.where((s) => s['status'] == 'sent').length;
  final done = samples.where((s) => s['status'] == 'done').length;
  return [
    t('{n} шт.', {'n': samples.length}),
    if (kg > 0) '${fmtNum((kg * 100).round() / 100, 2)} ${unitKg()}',
    if (sent > 0) t('в лаборатории: {n}', {'n': sent}),
    if (done > 0) t('с результатом: {n}', {'n': done}),
  ].join(' · ');
}

// ---------- Скважина ----------

const drillMethods = {
  'core': 'Колонковое',
  'auger': 'Шнековое',
  'percussion': 'Ударно-канатное',
  'rotary': 'Роторное (бескерновое)',
  'rc': 'С обратной продувкой (RC)',
};

/// Рыхлые отложения (верх скважины), затем коренные породы — подсказки для интервалов
const wellRockSuggestions = [
  'почвенно-растительный слой',
  'насыпной грунт',
  'лёсс',
  'лёссовидный суглинок',
  'суглинок',
  'супесь',
  'глина',
  'песок',
  'гравий',
  'галечник',
  'валунно-галечные отложения',
  'щебень',
  'дресва',
  'делювий',
  'пролювий',
  'кора выветривания',
  'гипс',
  'каменная соль',
  'гранит выветрелый',
  'кварцевая жила',
  'зона дробления',
  'рудная зона',
];

List<Map<String, dynamic>> recordIntervals(Map<String, dynamic> r) =>
    ((r['intervals'] as List?) ?? []).map((x) => Map<String, dynamic>.from(x as Map)).toList();

/// Интервалы по глубине (сверху вниз)
List<Map<String, dynamic>> sortedIntervals(Map<String, dynamic> r) =>
    recordIntervals(r).where((x) => x['from'] is num && x['to'] is num).toList()..sort((a, b) => (a['from'] as num).compareTo(b['from'] as num));

/// Глубина: фактическая, иначе — по низу последнего интервала
double? wellDepth(Map<String, dynamic> r) {
  if (r['depth'] is num) return (r['depth'] as num).toDouble();
  final list = sortedIntervals(r);
  return list.isEmpty ? null : list.map((x) => (x['to'] as num).toDouble()).reduce(math.max);
}

/// Названия пород по разрезу без повторов (сводка для списков и поиска)
String? intervalsSummary(List<Map<String, dynamic>> intervals) {
  final names = <String>[];
  for (final x in intervals) {
    final n = localText(x['rock']).trim();
    if (n.isNotEmpty && !names.contains(n)) names.add(n);
  }
  return names.isEmpty ? null : names.join(' · ');
}

/// Средний выход керна (взвешенно по мощности)
int? meanRecovery(Map<String, dynamic> r) {
  final list = sortedIntervals(r).where((x) => x['recovery'] is num).toList();
  final len = list.fold<double>(0, (a, x) => a + (x['to'] as num) - (x['from'] as num));
  if (len <= 0) return null;
  return (list.fold<double>(0, (a, x) => a + (x['recovery'] as num) * ((x['to'] as num) - (x['from'] as num))) / len).round();
}

/// Первый неверный интервал: «от» < «до», без перекрытий → индекс или -1
int badInterval(List<Map<String, dynamic>> rows) {
  for (var i = 0; i < rows.length; i++) {
    final f = rows[i]['from'], to = rows[i]['to'];
    if (f is! num || to is! num || f < 0 || to <= f) return i;
  }
  final idx = List.generate(rows.length, (i) => i)..sort((a, b) => (rows[a]['from'] as num).compareTo(rows[b]['from'] as num));
  for (var j = 1; j < idx.length; j++) {
    if ((rows[idx[j]]['from'] as num) < (rows[idx[j - 1]]['to'] as num) - 1e-9) return idx[j];
  }
  return -1;
}

// Цвет породы в колонке — по ключевому слову названия (на трёх языках), как на сайте
final _rockColors = <(RegExp, int)>[
  (RegExp(r'почв|soil|topsoil|tuproq-oʻsimlik', caseSensitive: false), 0xFF8B6F47),
  (RegExp(r'насып|made ground|toʻkma', caseSensitive: false), 0xFFA39E93),
  (RegExp(r'лёсс|лесс|loess|lyoss', caseSensitive: false), 0xFFE3C98F),
  (RegExp(r'кора выветр|weathering crust|nurash poʻsti', caseSensitive: false), 0xFFC98B5E),
  (RegExp(r'гипс|соль|gypsum|salt|gips|tuz', caseSensitive: false), 0xFFE9E4F2),
  (RegExp(r'щебен|дресв|rubble|grus|sheben|dresva', caseSensitive: false), 0xFFBFAE8F),
  (RegExp(r'зона дробл|crushed|maydalanish', caseSensitive: false), 0xFF9C8F8A),
  (RegExp(r'суглин|супес|делюв|пролюв|loam|colluv|proluv|qumloq|soz|delyuv|prolyuv', caseSensitive: false), 0xFFC9A66B),
  (RegExp(r'глин|clay|gil', caseSensitive: false), 0xFF9AA58C),
  (RegExp(r'песок|sand\b|qum\b', caseSensitive: false), 0xFFF2D98A),
  (RegExp(r'песчан|sandstone|qumtosh', caseSensitive: false), 0xFFE8C66A),
  (RegExp(r'галеч|гравий|валун|конгломер|gravel|boulder|conglomer|shagʻal|xarsang|konglomer', caseSensitive: false), 0xFFD4B483),
  (RegExp(r'алевр|siltstone|alevrolit', caseSensitive: false), 0xFFC8C0A0),
  (RegExp(r'сланц|shale|schist|slanets', caseSensitive: false), 0xFF8A9A8A),
  (RegExp(r'доломит|dolomit', caseSensitive: false), 0xFFB8CDE0),
  (RegExp(r'известн|мергел|limestone|marl|ohaktosh|mergel', caseSensitive: false), 0xFF9FC0E0),
  (RegExp(r'гранит|granit', caseSensitive: false), 0xFFE8A6A0),
  (RegExp(r'диорит|габбро|базальт|diorit|gabbro|basalt|bazalt', caseSensitive: false), 0xFF6F7F74),
  (RegExp(r'кварц|quartz|kvars', caseSensitive: false), 0xFFF0F0F0),
  (RegExp(r'руд|сульфид|\bore\b|sulfid|ruda', caseSensitive: false), 0xFFB07A6A),
];

Color rockColor(String? name) {
  for (final (re, c) in _rockColors) {
    if (re.hasMatch(name ?? '')) return Color(c);
  }
  return const Color(0xFFD0D7DE);
}

// ---------- Маршрут (lib/routes.js) ----------

bool isRoute(Map<String, dynamic>? r) => r?['type'] == 'route';

/// Линия трека [[lat, lon]…]
List<List<double>> lineOf(Object? v) => v is List
    ? [
        for (final p in v)
          if (p is List && p.length >= 2 && p[0] is num && p[1] is num) [(p[0] as num).toDouble(), (p[1] as num).toDouble()]
      ]
    : [];

/// Длина линии, м
double lineLengthM(List<List<double>> line) {
  var m = 0.0;
  for (var i = 1; i < line.length; i++) {
    m += distanceM(line[i - 1][0], line[i - 1][1], line[i][0], line[i][1]);
  }
  return m;
}

/// Длина в км с точностью до метра
double kmOf(List<List<double>> line) => lineLengthM(line).round() / 1000;

/// Длинные треки (тысячи вершин) прореживаем — запись хранится целиком
List<List<double>> thinLine(List<List<double>> line, [int max = 2000]) {
  if (line.length <= max) return line;
  final step = (line.length - 1) / (max - 1);
  return List.generate(max, (i) => line[(i * step).round()]);
}

/// Точки маршрута по порядку номеров
List<Obj> routePoints(List<Obj> records, String routeId) {
  final list = records.where((x) => x.data['routeId'] == routeId && x.id != routeId).toList();
  list.sort((a, b) {
    final na = (a.data['routePoint'] as num?) ?? 1e9, nb = (b.data['routePoint'] as num?) ?? 1e9;
    final c = na.compareTo(nb);
    return c != 0 ? c : '${a.data['date']}'.compareTo('${b.data['date']}');
  });
  return list;
}

int nextPointNo(List<Obj> records, String routeId) =>
    routePoints(records, routeId).fold<int>(0, (m, x) => math.max(m, (x.data['routePoint'] as num?)?.toInt() ?? 0)) + 1;

/// Номер нового маршрута в проекте: М-7 → М-8
String nextRouteNo(List<Obj> records, String? project) {
  var max = 0;
  for (final x in records) {
    if (!isRoute(x.data) || x.data['project'] != project) continue;
    final m = RegExp(r'(\d+)\s*$').firstMatch('${x.data['routeNo'] ?? ''}');
    final n = m == null ? 0 : int.parse(m.group(1)!);
    if (n > max) max = n;
  }
  return t('М-{n}', {'n': max + 1});
}

String routeLabel(Obj? route) => route == null ? '' : ('${route.data['routeNo'] ?? ''}'.isNotEmpty ? '${route.data['routeNo']}' : route.id);
String pointLabel(Object? n) => n == null ? '—' : t('Т-{n}', {'n': n});

/// Линия маршрута для карты: трек, а если его нет — точки по порядку
List<List<double>> routeLine(Map<String, dynamic> route, List<Obj> points) {
  final track = lineOf(route['track']);
  if (track.length >= 2) return track;
  final pts = [
    for (final p in points)
      if (p.data['coords'] is Map && (p.data['coords'] as Map)['lat'] is num)
        [((p.data['coords'] as Map)['lat'] as num).toDouble(), ((p.data['coords'] as Map)['lon'] as num).toDouble()]
  ];
  return pts.length >= 2 ? pts : [];
}

/// Продолжительность: «2 ч 05 мин»
String? durationText(String? from, String? to) {
  final a = DateTime.tryParse(from ?? ''), b = DateTime.tryParse(to ?? '');
  if (a == null || b == null) return null;
  final min = b.difference(a).inMinutes;
  if (min <= 0) return null;
  return t('{h} ч {m} мин', {'h': min ~/ 60, 'm': two(min % 60)});
}

/// «1,24 км» или «640 м»
String distanceText(double m) => m >= 1000 ? '${fmtNum(m / 1000, 2)} ${unitKm()}' : '${m.round()} ${unitM()}';
