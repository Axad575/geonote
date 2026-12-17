import 'dart:math' as math;

import 'app_state.dart';
import 'i18n.dart';
import 'local_db.dart';

/// Помощники над записями и проектами — повторяют логику сайта (lib/records.js, lib/projects.js)

// ---------- Справочники (как на сайте) ----------

const elements = ['S0', 'S1', 'S2', 'J1', 'J2', 'J3', 'F', 'V', 'L'];

/// Что означает элемент замера (elementKind на сайте): S0 — слоистость, S1/S2 — сланцеватость…
String elementName(String? el) {
  final e = el ?? '';
  return t(e == 'S0'
      ? 'Слоистость'
      : e.startsWith('S')
          ? 'Сланцеватость'
          : e.startsWith('J')
              ? 'Трещина'
              : e == 'F'
                  ? 'Разлом'
                  : e == 'V'
                      ? 'Жила'
                      : 'Линейность');
}

// Справочники: значение — русская подпись (она же ключ перевода, см. i18n.dart). Показывать через t().
const qualities = {'good': 'хорошее', 'fair': 'среднее', 'poor': 'плохое'};
const sampleKinds = {'rock': 'порода', 'ore': 'руда', 'mineral': 'минерал', 'soil': 'грунт'};
const sampleMethods = {'grab': 'штуф', 'chip': 'сколковая', 'channel': 'бороздовая', 'core': 'керновая', 'bulk': 'валовая'};
const analyses = {'none': 'без анализа', 'thinSection': 'шлиф', 'chemistry': 'химанализ', 'mineralogy': 'минералогия', 'dating': 'датирование'};
const sampleStatuses = {'taken': 'отобран', 'sent': 'в лаборатории', 'done': 'есть результат'};
const grains = {'veryFine': 'тонкозернистая', 'fine': 'мелкозернистая', 'medium': 'среднезернистая', 'coarse': 'крупнозернистая', 'veryCoarse': 'грубозернистая'};
const textures = {'massive': 'массивная', 'layered': 'слоистая', 'schistose': 'сланцеватая', 'porous': 'пористая', 'brecciated': 'брекчиевая'};
const weatherings = {'fresh': 'свежая порода', 'slight': 'слабое', 'moderate': 'умеренное', 'high': 'сильное', 'complete': 'полное'};
const projectStatuses = {'active': 'в работе', 'upcoming': 'предстоящий', 'done': 'завершён', 'archived': 'в архиве'};
const projectCategories = {'survey': 'Съёмка', 'mapping': 'Картирование', 'exploration': 'Разведка', 'monitoring': 'Мониторинг', 'training': 'Учебная практика'};
const wsRoles = {'owner': 'владелец', 'admin': 'администратор', 'member': 'участник', 'viewer': 'наблюдатель'};

/// Подпись из справочника на текущем языке; неизвестный ключ — как есть
String label(Map<String, String> dict, Object? key) => key == null ? '' : (dict.containsKey(key) ? t(dict[key]!) : '$key');
const rockFields = ['color', 'grain', 'texture', 'minerals', 'weathering', 'alteration', 'fossils'];

// ---------- Проекты ----------

String projectTitle(Obj p) {
  final name = localText(p.data['name']);
  return name.isNotEmpty ? name : t('Проект {x}', {'x': p.data['letter'] ?? p.id});
}

List<Map<String, dynamic>> projectTasks(Obj p) =>
    ((p.data['taskList'] as List?) ?? []).map((t) => Map<String, dynamic>.from(t as Map)).toList();

double? projectKm2(Obj p) => ((p.data['area'] as Map?)?['km2'] as num?)?.toDouble();

String fmtKm2(double v) => '${fmtNum(v < 100 ? (v * 10).round() / 10 : v.round())} ${unitKm()}²';

// Единицы: «м», «km»… — в узбекском и английском латиницей
String unitM() => L.lang == Lang.ru ? 'м' : 'm';
String unitKm() => L.lang == Lang.ru ? 'км' : 'km';
String unitKg() => L.lang == Lang.ru ? 'кг' : 'kg';
String unitMm() => L.lang == Lang.ru ? 'мм' : 'mm';


// ---------- Записи ----------

/// Породы записи: новые записи — rocks[], старые — rock + details (как recordRocks на сайте)
List<Map<String, dynamic>> recordRocks(Map<String, dynamic> r) {
  if (r['rocks'] is List) return (r['rocks'] as List).map((x) => Map<String, dynamic>.from(x as Map)).toList();
  final d = Map<String, dynamic>.from((r['details'] as Map?) ?? {});
  final rock = localText(r['rock']);
  if (rock.isEmpty && !rockFields.any((k) => d[k] != null && '${d[k]}'.isNotEmpty)) return [];
  return [
    {'id': 'rk1', 'name': rock, 'share': null, ...d.map((k, v) => MapEntry(k, v is Map ? localText(v) : v))},
  ];
}

List<Map<String, dynamic>> recordMeasurements(Map<String, dynamic> r) =>
    ((r['measurements'] as List?) ?? []).map((m) => Map<String, dynamic>.from(m as Map)).toList();

List<Map<String, dynamic>> recordSamples(Map<String, dynamic> r) =>
    ((r['samples'] as List?) ?? []).map((m) => Map<String, dynamic>.from(m as Map)).toList();

String fmtNum(Object? v, [int digits = 1]) {
  if (v is! num) return '';
  final s = v.toStringAsFixed(digits).replaceFirst(RegExp(r'\.?0+$'), '');
  return L.lang == Lang.en ? s : s.replaceAll('.', ',');
}

/// «S0 045/32»
String measurementText(Map<String, dynamic> m) {
  final az = m['az'] is num ? (m['az'] as num).round().toString().padLeft(3, '0') : '—';
  final dip = m['dip'] is num ? (m['dip'] as num).round().toString() : '—';
  return '${m['el'] ?? ''} $az/$dip'.trim();
}

/// Строка для списков: породы с долями, замеры, образцы, скважина
String recordLine(Map<String, dynamic> r) {
  final type = r['type'];
  if (type == 'attitude') {
    final ms = recordMeasurements(r);
    if (ms.isNotEmpty) return ms.take(3).map(measurementText).join(' · ');
  }
  if (type == 'well') {
    final no = r['wellNo'];
    final depth = r['depth'];
    return [if (no != null) t('Скв. {x}', {'x': no}), if (depth is num) '0–${fmtNum(depth)} ${unitM()}'].join(' · ');
  }
  if (type == 'route') {
    final km = r['trackKm'];
    return [if (r['routeNo'] != null) t('Маршрут {x}', {'x': r['routeNo']}), if (km is num) '${fmtNum(km, 2)} ${unitKm()}'].join(' · ');
  }
  if (type == 'sample') {
    final s = recordSamples(r);
    if (s.isNotEmpty) {
      final first = s.first;
      return [
        t('Обр. {n}', {'n': s.length}),
        if (first['method'] != null) label(sampleMethods, first['method']),
        if (first['weight'] is num) '${fmtNum(first['weight'])} ${unitKg()}',
      ].join(' · ');
    }
  }
  final rocks = recordRocks(r);
  if (rocks.isNotEmpty) {
    return rocks
        .map((x) => [localText(x['name']), if (x['share'] is num) '${(x['share'] as num).round()}%'].where((s) => s.isNotEmpty).join(' '))
        .where((s) => s.isNotEmpty)
        .join(' · ');
  }
  return localText(r['summary']).split('\n').first;
}

// ---------- Даты ----------

DateTime? recordDate(Map<String, dynamic> r) => DateTime.tryParse('${r['date'] ?? ''}');

String two(int n) => n.toString().padLeft(2, '0');

String nowLocal() {
  final t = DateTime.now();
  return '${t.year}-${two(t.month)}-${two(t.day)}T${two(t.hour)}:${two(t.minute)}';
}

String fmtTime(DateTime t) => '${two(t.hour)}:${two(t.minute)}';
String fmtDate(DateTime t) => '${two(t.day)}.${two(t.month)}.${t.year}';
String fmtDateTime(DateTime t) => '${fmtDate(t)} ${fmtTime(t)}';

String fmtDayLong(DateTime d) => '${weekdaysShort[d.weekday - 1]}, ${dayMonth(d)}';

/// «Сегодня», «Вчера», «2 декабря»
String dayLabel(DateTime d) {
  final now = DateTime.now();
  final day = DateTime(d.year, d.month, d.day);
  final today = DateTime(now.year, now.month, now.day);
  final diff = today.difference(day).inDays;
  if (diff == 0) return t('Сегодня');
  if (diff == 1) return t('Вчера');
  return '${dayMonth(d)}${d.year == now.year ? '' : ' ${d.year}'}';
}

String greeting() {
  final h = DateTime.now().hour;
  if (h < 5) return t('Доброй ночи');
  if (h < 12) return t('Доброе утро');
  if (h < 18) return t('Добрый день');
  return t('Добрый вечер');
}

// ---------- Координаты ----------

/// dd — 41.31234° N; dms — 41°18′44,4″ N (настройка как на сайте)
String fmtLat(double v, String format) => _coord(v, format, v >= 0 ? 'N' : 'S');
String fmtLon(double v, String format) => _coord(v, format, v >= 0 ? 'E' : 'W');

String _coord(double v, String format, String hemi) {
  final a = v.abs();
  if (format == 'dms') {
    final d = a.floor();
    final mFull = (a - d) * 60;
    final m = mFull.floor();
    final s = (mFull - m) * 60;
    return '$d°${two(m)}′${s.toStringAsFixed(1).padLeft(4, '0').replaceAll('.', ',')}″ $hemi';
  }
  return '${a.toStringAsFixed(5)}° $hemi';
}

/// Расстояние по сфере, м
double distanceM(double lat1, double lon1, double lat2, double lon2) {
  const r = 6371000.0;
  final p1 = lat1 * math.pi / 180, p2 = lat2 * math.pi / 180;
  final dp = p2 - p1, dl = (lon2 - lon1) * math.pi / 180;
  final a = math.sin(dp / 2) * math.sin(dp / 2) + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) * math.sin(dl / 2);
  return 2 * r * math.asin(math.sqrt(a));
}

// ---------- Район работ (lib/area.js на сайте) ----------

/// Полигоны района: Polygon / MultiPolygon в GeoJSON, координаты [lon, lat]
List<List<List<List<double>>>> _polygons(Object? g) {
  if (g is! Map) return [];
  List<List<double>> ring(Object r) => (r as List).map((p) => (p as List).map((v) => (v as num).toDouble()).toList()).toList();
  List<List<List<double>>> poly(Object p) => [for (final r in p as List) ring(r as Object)];
  if (g['type'] == 'Polygon') return [poly(g['coordinates'] as Object)];
  if (g['type'] == 'MultiPolygon') return (g['coordinates'] as List).map((p) => poly(p as Object)).toList();
  return [];
}

bool _inRing(List<List<double>> ring, double x, double y) {
  var inside = false;
  for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    final xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
    if ((yi > y) != (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/// null — у проекта нет района работ
bool? inProjectArea(Obj? project, double lat, double lon) {
  final g = (project?.data['area'] as Map?)?['geometry'];
  final polys = _polygons(g);
  if (polys.isEmpty) return null;
  return polys.any((p) => p.isNotEmpty && _inRing(p.first, lon, lat) && !p.skip(1).any((h) => _inRing(h, lon, lat)));
}
