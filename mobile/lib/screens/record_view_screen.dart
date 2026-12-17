import 'package:material_ui/material_ui.dart';
import '../i18n.dart';

import '../app_state.dart';
import '../config.dart';
import '../local_db.dart';
import '../main.dart';
import '../model.dart';
import '../map_layers.dart';
import '../record_types.dart';
import '../theme.dart';
import '../widgets/area_sketch.dart';
import '../widgets/gn_map.dart';
import '../widgets/media.dart';
import '../widgets/stereonet.dart';
import '../widgets/ui.dart';
import 'record_form_screen.dart';

/// Просмотр записи (макет MobRecord)
class RecordViewScreen extends StatelessWidget {
  const RecordViewScreen({super.key, required this.ws, required this.id, this.embedded = false});
  final String ws;
  final String id;

  /// Правая панель планшета (макет TabRecords): без «назад», кнопка «Правка» в шапке
  final bool embedded;

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    return ListenableBuilder(
      listenable: Listenable.merge([app.sync, app]),
      builder: (context, _) => FutureBuilder(
        future: Future.wait([
          app.db.get('record', ws, id),
          app.db.list('project', where: 'o.ws = ?', args: [ws]),
          app.db.list('record', where: 'o.ws = ?', args: [ws]),
        ]),
        builder: (context, snap) {
          if (!snap.hasData) return const Scaffold(body: Center(child: CircularProgressIndicator()));
          final r = snap.data![0] as Obj?;
          final projects = snap.data![1] as List<Obj>;
          final records = snap.data![2] as List<Obj>;
          if (r == null) {
            return Scaffold(
              appBar: AppBar(automaticallyImplyLeading: !embedded),
              body: EmptyState(icon: Icons.search_off, text: t('Запись удалена или получила другой номер при синхронизации')),
            );
          }
          final project = projects.where((p) => p.id == r.data['project']).firstOrNull;
          return _RecordView(record: r, project: project, records: records, embedded: embedded);
        },
      ),
    );
  }
}

class _RecordView extends StatelessWidget {
  const _RecordView({required this.record, required this.project, required this.records, this.embedded = false});
  final Obj record;
  final Obj? project;
  final List<Obj> records;
  final bool embedded;

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final g = Gn.of(context);
    final d = record.data;
    final type = d['type'] as String?;
    final coords = d['coords'] as Map?;
    final lat = (coords?['lat'] as num?)?.toDouble(), lon = (coords?['lon'] as num?)?.toDouble();
    final date = recordDate(d);
    final rocks = recordRocks(d);
    final ms = recordMeasurements(d);
    final samples = recordSamples(d);
    final media = mediaOf(d);
    final gap = const SizedBox(height: 12);
    final isRouteRec = type == 'route';
    final points = isRouteRec ? routePoints(records, record.id) : <Obj>[];
    final line = isRouteRec ? routeLine(d, points) : <List<double>>[];
    final parent = !isRouteRec && d['routeId'] != null ? records.where((x) => x.id == d['routeId']).firstOrNull : null;
    final decl = (d['declination'] as num?)?.toDouble();
    final showTrue = type == 'attitude' && needsTrueAz(d);

    Widget kv(String k, String v, {bool mono = false}) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(k, style: TextStyle(fontSize: 12, color: g.mu)),
          const SizedBox(height: 2),
          Text(v.isEmpty ? '—' : v, style: mono ? monoStyle.copyWith(fontSize: 14, color: g.tx) : const TextStyle(fontSize: 15, fontWeight: FontWeight.w500)),
        ]);

    // Карточки записи: на телефоне — одной лентой, на планшете — в две колонки (макет TabRecords)
    final statusCards = <Widget>[
          if (record.conflict != null) ...[ConflictCard(record: record), gap],
          if (record.error != null) ...[
            GnCard(color: g.dgs, child: Text(t('Сервер не принял запись: {x}', {'x': record.error}), style: TextStyle(color: g.dg))),
            gap,
          ],
          if (record.pending) ...[
            Row(children: [Pill(t('в очереди на отправку'), tone: PillTone.warn, icon: Icons.schedule)]),
            gap,
          ],
    ];
    final leftCards = <Widget>[
          if ((lat != null && lon != null) || line.length >= 2) ...[
            ClipRRect(
              borderRadius: BorderRadius.circular(14),
              child: SizedBox(
                height: isRouteRec ? 220 : 160,
                child: Stack(children: [
                  Positioned.fill(
                    child: GnMap(
                      project: project,
                      points: isRouteRec ? SketchPoint.of(points) : SketchPoint.of([record]),
                      tracks: [if (line.length >= 2) GnTrack(line, dashed: lineOf(d['track']).length < 2)],
                      interactive: isRouteRec,
                      basemap: Basemap.byId(app.basemap),
                    ),
                  ),
                  if (lat != null && lon != null && inProjectArea(project, lat, lon) != null)
                    Positioned(
                      left: 10,
                      bottom: 10,
                      child: inProjectArea(project, lat, lon)!
                          ? Pill(t('в районе работ'), tone: PillTone.ok)
                          : Pill(t('вне района'), tone: PillTone.danger),
                    ),
                ]),
              ),
            ),
            gap,
          ],
          GnCard(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Expanded(
                  child: kv(t('Координаты'), lat == null || lon == null ? '' : '${fmtLat(lat, app.coordFormat)}\n${fmtLon(lon, app.coordFormat)}', mono: true),
                ),
                Expanded(
                  child: kv(
                    t('Высота · точность'),
                    [
                      if (coords?['alt'] is num) '${(coords!['alt'] as num).round()} ${unitM()}',
                      if (coords?['acc'] is num) '±${(coords!['acc'] as num).round()} ${unitM()}',
                    ].join(' · '),
                  ),
                ),
              ]),
              const SizedBox(height: 12),
              Row(children: [
                Expanded(child: kv(t('Дата'), date == null ? '' : fmtDateTime(date))),
                Expanded(child: kv(t('Геолог'), authorName(app, d['author']))),
              ]),
              if (localText(d['place']).isNotEmpty) ...[SizedBox(height: 12), kv(t('Место, привязка'), localText(d['place']))],
            ]),
          ),
          if (parent != null) ...[gap, _PointOfRouteCard(d: d, route: parent)],
          if (Profiles.of(project) != null && d['profileNo'] is num && d['picket'] is num) ...[gap, _PicketCard(d: d, profiles: Profiles.of(project)!)],
          if (type == 'well') ...[gap, _WellCard(d: d)],
          if (isRouteRec) ...[gap, _RouteCard(record: record, points: points)],
    ];
    final mediaCards = <Widget>[
          if (media.isNotEmpty) ...[
            gap,
            GnCard(
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                H2(t('Зарисовки и фото'), trailing: Text('${media.length}', style: TextStyle(fontSize: 12, color: g.mu))),
                const SizedBox(height: 10),
                MediaGrid(
                  items: media,
                  measurements: ms,
                  onTap: (i) => Navigator.push(context, MaterialPageRoute(builder: (_) => MediaViewer(items: media, index: i, measurements: ms))),
                ),
              ]),
            ),
          ],
    ];
    final rightCards = <Widget>[
          if (rocks.isNotEmpty) ...[
            gap,
            GnCard(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                H2(rocks.length > 1 ? t('Породы') : t('Порода')),
                const SizedBox(height: 10),
                RockBar(rocks: rocks),
                const SizedBox(height: 8),
                for (final x in rocks)
                  Padding(
                    padding: const EdgeInsets.only(top: 2),
                    child: Text.rich(TextSpan(children: [
                      TextSpan(
                        text: [localText(x['name']), if (x['share'] is num) '${(x['share'] as num).round()}%'].join(' '),
                        style: const TextStyle(fontWeight: FontWeight.w700),
                      ),
                      if (rockDetails(x).isNotEmpty) TextSpan(text: ' — ${rockDetails(x)}'),
                    ])),
                  ),
              ]),
            ),
          ],
          if (ms.isNotEmpty) ...[
            gap,
            GnCard(
              child: LayoutBuilder(builder: (context, box) {
                final list = Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  H2(t('Замеры · {n}', {'n': ms.length})),
                  if (type == 'attitude' && (d['instrument'] != null || decl != null))
                    Padding(
                      padding: const EdgeInsets.only(top: 4),
                      child: Text(
                        [
                          if (d['instrument'] != null) label(instruments, d['instrument']),
                          if (d['azRef'] != null) t('азимуты {x}', {'x': label(azRefs, d['azRef'])}),
                          if (decl != null) t('склонение {x}°', {'x': '${decl > 0 ? '+' : decl < 0 ? '−' : ''}${fmtNum(decl.abs())}'}),
                        ].join(' · '),
                        style: TextStyle(fontSize: 12, color: g.mu),
                      ),
                    ),
                  const SizedBox(height: 8),
                  for (final m in ms)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 6),
                      child: Row(children: [
                        Container(width: 9, height: 9, decoration: BoxDecoration(color: elementColor(m['el'] as String?), shape: BoxShape.circle)),
                        const SizedBox(width: 8),
                        Text(measurementText(m), style: monoStyle.copyWith(fontSize: 14, fontWeight: FontWeight.w700, color: g.tx)),
                        if (showTrue && m['az'] is num) ...[
                          const SizedBox(width: 6),
                          Text(t('ист. {x}', {'x': pad3(trueAz(m['az'] as num, decl)!)}), style: monoStyle.copyWith(fontSize: 12, color: g.mu)),
                        ],
                        const SizedBox(width: 6),
                        Flexible(child: Text(elementName(m['el'] as String?), maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 12, color: g.mu))),
                      ]),
                    ),
                ]);
                // Узкая колонка планшета — стереосетка над списком
                if (box.maxWidth < 340) return Column(children: [Stereonet(measurements: ms), const SizedBox(height: 10), list]);
                return Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Stereonet(measurements: ms),
                  const SizedBox(width: 14),
                  Expanded(child: list),
                ]);
              }),
            ),
          ],
          if (type == 'attitude' && statsByElement(ms).isNotEmpty) ...[gap, MeasureStatsCard(stats: statsByElement(ms))],
          if (samples.isNotEmpty) ...[
            gap,
            GnCard(
              padding: EdgeInsets.zero,
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(14, 14, 14, 6),
                  child: H2(t('Образцы · {n}', {'n': samples.length}), trailing: Text(samplesCaption(samples), style: TextStyle(fontSize: 12, color: g.mu))),
                ),
                for (final s in samples)
                  ListRow(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Row(children: [
                        Expanded(child: Text('${s['id'] ?? ''}', style: const TextStyle(fontWeight: FontWeight.w700))),
                        if (s['status'] != null) Pill(label(sampleStatuses, s['status']), tone: s['status'] == 'done' ? PillTone.ok : PillTone.neutral),
                      ]),
                      const SizedBox(height: 2),
                      Text(
                        [
                          if (s['kind'] != null) label(sampleKinds, s['kind']),
                          if (s['method'] != null) label(sampleMethods, s['method']),
                          if (s['analysis'] != null && s['analysis'] != 'none') label(analyses, s['analysis']),
                          if (s['weight'] is num) '${fmtNum(s['weight'])} ${unitKg()}',
                          if (s['length'] is num) '${fmtNum(s['length'])} ${unitM()}',
                          if (s['from'] is num && s['to'] is num) '${fmtNum(s['from'], 2)}–${fmtNum(s['to'], 2)} ${unitM()}',
                        ].join(' · '),
                        style: TextStyle(fontSize: 13, color: g.mu),
                      ),
                      if (localText(s['lab']).isNotEmpty) Text(t('Лаборатория: {x}', {'x': localText(s['lab'])}), style: const TextStyle(fontSize: 13)),
                      if (localText(s['result']).isNotEmpty) Text(t('Результат: {x}', {'x': localText(s['result'])}), style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
                      if (localText(s['note']).isNotEmpty) Text(localText(s['note']), style: const TextStyle(fontSize: 13)),
                    ]),
                  ),
              ]),
            ),
          ],
          if (localText(d['unit']).isNotEmpty || localText(d['contacts']).isNotEmpty || localText(d['summary']).isNotEmpty) ...[
            gap,
            GnCard(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                if (localText(d['unit']).isNotEmpty) ...[kv(t('Свита / единица'), localText(d['unit'])), SizedBox(height: 10)],
                if (localText(d['contacts']).isNotEmpty) ...[kv(t('Контакты'), localText(d['contacts'])), SizedBox(height: 10)],
                if (localText(d['summary']).isNotEmpty) kv(isRouteRec ? t('Итоги маршрута') : t('Общее описание'), localText(d['summary'])),
              ]),
            ),
          ],
    ];
    // У первой карточки правой колонки лишний отступ сверху
    if (rightCards.isNotEmpty && identical(rightCards.first, gap)) rightCards.removeAt(0);

    void edit() => Navigator.push(context, MaterialPageRoute(builder: (_) => RecordFormScreen(ws: record.ws, record: record)));
    final menu = PopupMenuButton<String>(
      onSelected: (v) {
        if (v == 'delete') _delete(context);
      },
      itemBuilder: (_) => [PopupMenuItem(value: 'delete', child: Text(t('Удалить'), style: TextStyle(color: g.dg)))],
    );
    return Scaffold(
      appBar: AppBar(
        automaticallyImplyLeading: !embedded,
        titleSpacing: embedded ? 16 : 0,
        title: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          if (embedded)
            Text([t('Записи'), if (project != null) projectTitle(project!)].join(' / '), style: TextStyle(fontSize: 12, color: g.mu, fontWeight: FontWeight.w400)),
          Text(embedded ? '${record.id} · ${typeShort(type)}' : record.id, style: TextStyle(fontSize: embedded ? 21 : 18, fontWeight: FontWeight.w700)),
          if (!embedded)
            Text(
              [typeName(type), if (project != null) projectTitle(project!)].join(' · '),
              style: TextStyle(fontSize: 12, color: g.mu, fontWeight: FontWeight.w400),
            ),
        ]),
        actions: [
          if (embedded)
            Padding(
              padding: const EdgeInsets.only(right: 4),
              child: FilledButton.icon(
                style: FilledButton.styleFrom(minimumSize: const Size(0, 42)),
                onPressed: edit,
                icon: const Icon(Icons.edit_outlined, size: 18),
                label: Text(t('Правка')),
              ),
            ),
          menu,
        ],
      ),
      bottomNavigationBar: embedded
          ? null
          : BottomBar(children: [
              Expanded(
                child: FilledButton.icon(
                  onPressed: edit,
                  icon: const Icon(Icons.edit_outlined, size: 18),
                  label: Text(t('Редактировать')),
                ),
              ),
            ]),
      body: LayoutBuilder(builder: (context, box) {
        if (box.maxWidth < 560) {
          // Телефон: порядок как в макете MobRecord — карта, станция, породы, замеры, образцы, фото
          return ListView(padding: const EdgeInsets.fromLTRB(16, 4, 16, 24), children: [...statusCards, ...leftCards, gap, ...rightCards, ...mediaCards]);
        }
        return SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            ...statusCards,
            Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Expanded(flex: 11, child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [...leftCards, ...mediaCards])),
              const SizedBox(width: 14),
              Expanded(flex: 10, child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: rightCards)),
            ]),
          ]),
        );
      }),
    );
  }

  Future<void> _delete(BuildContext context) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text(t('Удалить {x}?', {'x': record.id})),
        content: Text(t('Запись удалится и с сервера после синхронизации.')),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: Text(t('Отмена'))),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: Gn.of(c).dg),
            onPressed: () => Navigator.pop(c, true),
            child: Text(t('Удалить')),
          ),
        ],
      ),
    );
    if (ok != true || !context.mounted) return;
    final app = AppScope.of(context);
    await app.db.deleteLocal('record', record.ws, record.id, opId: app.sync.newOpId(), data: {'project': record.data['project']});
    app.sync.soon();
    if (context.mounted) Navigator.pop(context);
  }
}

String authorName(AppState app, Object? author) {
  if (author is! String || author.isEmpty) return '';
  if (author == app.email) return (app.name?.isNotEmpty ?? false) ? app.name! : author;
  for (final w in app.sync.workspaces) {
    for (final m in (w['members'] as List? ?? [])) {
      if (m['email'] == author && (m['name'] as String? ?? '').isNotEmpty) return m['name'] as String;
    }
  }
  return author;
}

String rockDetails(Map<String, dynamic> x) => [
      localText(x['color']),
      if (x['grain'] != null) label(grains, x['grain']),
      if (x['texture'] != null) label(textures, x['texture']),
      localText(x['minerals']),
      if (x['weathering'] != null) t('выветривание {x}', {'x': weatherings.containsKey(x['weathering']) ? label(weatherings, x['weathering']) : localText(x['weathering'])}),
      localText(x['alteration']),
      localText(x['fossils']),
    ].where((s) => s.isNotEmpty).join(', ');

/// Полоса долей пород
class RockBar extends StatelessWidget {
  const RockBar({super.key, required this.rocks});
  final List<Map<String, dynamic>> rocks;

  @override
  Widget build(BuildContext context) {
    final shares = rocks.map((x) => (x['share'] as num?)?.toDouble() ?? 0).toList();
    final total = shares.fold<double>(0, (a, b) => a + b);
    return ClipRRect(
      borderRadius: BorderRadius.circular(99),
      child: SizedBox(
        height: 10,
        child: Row(children: [
          for (var i = 0; i < rocks.length; i++)
            Expanded(
              flex: total > 0 ? (shares[i] * 10).round().clamp(1, 10000) : 1,
              child: Container(color: rockColors[i % rockColors.length]),
            ),
        ]),
      ),
    );
  }
}

class _WellCard extends StatelessWidget {
  const _WellCard({required this.d});
  final Map<String, dynamic> d;

  @override
  Widget build(BuildContext context) {
    final g = Gn.of(context);
    final iv = sortedIntervals(d);
    final depth = wellDepth(d);
    final rec = meanRecovery(d);
    final end = DateTime.tryParse('${d['endDate'] ?? ''}');
    String m(Object? v) => v is num ? '${fmtNum(v, 2)} ${unitM()}' : '';
    Widget kv(String k, String v) => SizedBox(
          width: 150,
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(k, style: TextStyle(fontSize: 12, color: g.mu)),
            Text(v.isEmpty ? '—' : v, style: const TextStyle(fontWeight: FontWeight.w500)),
          ]),
        );
    final incl = d['incl'] as num?;
    return GnCard(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        H2(d['wellNo'] != null ? t('Скважина № {x}', {'x': d['wellNo']}) : t('Скважина')),
        const SizedBox(height: 10),
        Wrap(spacing: 12, runSpacing: 10, children: [
          kv(t('Способ бурения'), d['drillMethod'] == null ? '' : label(drillMethods, d['drillMethod'])),
          kv(t('Станок / подрядчик'), localText(d['rig'])),
          kv(t('Глубина'), [m(depth), if (d['depthPlan'] is num) t('проект {x}', {'x': m(d['depthPlan'])})].where((s) => s.isNotEmpty).join(' · ')),
          kv(t('Диаметр, мм'), d['diameter'] is num ? fmtNum(d['diameter']) : ''),
          kv(t('Наклон'), incl == null ? '' : incl == 90 ? t('вертикальная') : '${fmtNum(incl)}°${d['wellAz'] is num ? ' · ${t('аз.')} ${pad3(d['wellAz'] as num)}°' : ''}'),
          kv(t('Вода'), [if (d['waterFound'] is num) t('появилась {x}', {'x': m(d['waterFound'])}), if (d['waterLevel'] is num) t('уровень {x}', {'x': m(d['waterLevel'])})].join(' · ')),
          if (rec != null) kv(t('Средний выход керна'), '$rec%'),
          if (end != null) kv(t('Окончание бурения'), fmtDateTime(end)),
        ]),
        if (iv.isNotEmpty) ...[
          const SizedBox(height: 14),
          Text(t('Разрез скважины'), style: TextStyle(fontSize: 12, color: g.mu)),
          const SizedBox(height: 6),
          Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            WellColumn(intervals: iv, height: (iv.length * 44.0).clamp(120, 520)),
            const SizedBox(width: 12),
            Expanded(
              child: Column(children: [
                for (final x in iv)
                  Container(
                    constraints: const BoxConstraints(minHeight: 44),
                    decoration: BoxDecoration(border: Border(bottom: BorderSide(color: g.bd))),
                    padding: const EdgeInsets.symmetric(vertical: 4),
                    child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      SizedBox(width: 92, child: Text('${fmtNum(x['from'], 2)}–${fmtNum(x['to'], 2)} ${unitM()}', style: monoStyle.copyWith(fontSize: 13, color: g.tx))),
                      Expanded(
                        child: Text.rich(TextSpan(children: [
                          TextSpan(text: localText(x['rock']).isEmpty ? '—' : localText(x['rock']), style: const TextStyle(fontWeight: FontWeight.w600)),
                          if (localText(x['desc']).isNotEmpty) TextSpan(text: ' — ${localText(x['desc'])}'),
                          if (x['recovery'] is num) TextSpan(text: ' · ${t('керн {x}%', {'x': (x['recovery'] as num).round()})}', style: TextStyle(color: g.mu)),
                        ])),
                      ),
                    ]),
                  ),
              ]),
            ),
          ]),
        ],
      ]),
    );
  }
}

class _RouteCard extends StatelessWidget {
  const _RouteCard({required this.record, required this.points});
  final Obj record;
  final List<Obj> points;

  @override
  Widget build(BuildContext context) {
    final g = Gn.of(context);
    final d = record.data;
    final end = DateTime.tryParse('${d['endDate'] ?? ''}');
    final dur = durationText(d['date'] as String?, d['endDate'] as String?);
    final out = <Widget>[];
    double? pLat, pLon;
    for (final p in points) {
      final c = p.data['coords'] as Map?;
      final lat = (c?['lat'] as num?)?.toDouble(), lon = (c?['lon'] as num?)?.toDouble();
      var dist = '';
      if (lat != null && lon != null) {
        if (pLat != null) dist = distanceText(distanceM(pLat, pLon!, lat, lon));
        pLat = lat;
        pLon = lon;
      }
      out.add(ListRow(
        onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => RecordViewScreen(ws: p.ws, id: p.id))),
        child: Row(children: [
          SizedBox(width: 44, child: Text(pointLabel(p.data['routePoint']), style: const TextStyle(fontWeight: FontWeight.w700))),
          Container(width: 10, height: 10, decoration: BoxDecoration(color: typeColor(p.data['type'] as String?), shape: BoxShape.circle)),
          const SizedBox(width: 8),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text([p.id, typeShort(p.data['type']), recordLine(p.data)].where((s) => s.isNotEmpty).join(' · '), maxLines: 1, overflow: TextOverflow.ellipsis),
              if (dist.isNotEmpty || localText(p.data['interval']).isNotEmpty)
                Text([dist, localText(p.data['interval'])].where((s) => s.isNotEmpty).join(' · '), maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 12, color: g.mu)),
            ]),
          ),
          if (p.data['draft'] == true) Pill(t('черновик'), tone: PillTone.warn),
        ]),
      ));
    }
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      GnCard(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          H2(d['routeNo'] != null ? t('Маршрут {x}', {'x': d['routeNo']}) : t('Маршрут')),
          const SizedBox(height: 6),
          Text(
            [
              if (d['trackKm'] is num) t('Длина {x} км', {'x': fmtNum(d['trackKm'], 2)}),
              plural(points.length, 'точка', 'точки', 'точек'),
              ?dur,
            ].join(' · '),
            style: const TextStyle(fontWeight: FontWeight.w600),
          ),
          if (end != null) Text(t('Окончание {x}', {'x': fmtDateTime(end)}), style: TextStyle(color: g.mu)),
          if (localText(d['crew']).isNotEmpty) Text(t('Состав: {x}', {'x': localText(d['crew'])})),
          if (localText(d['goal']).isNotEmpty) Text(t('Цель: {x}', {'x': localText(d['goal'])})),
          if (localText(d['weather']).isNotEmpty) Text(t('Погода: {x}', {'x': localText(d['weather'])})),
        ]),
      ),
      const SizedBox(height: 12),
      TrackerCard(
        ws: record.ws,
        id: record.id,
        onStart: () async {
          final app = AppScope.of(context);
          try {
            await app.tracker.start(record.ws, record.id, label: '${d['routeNo'] ?? record.id}');
          } catch (e) {
            if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$e')));
          }
        },
      ),
      const SizedBox(height: 12),
      GnCard(
        padding: EdgeInsets.zero,
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Padding(padding: const EdgeInsets.fromLTRB(14, 14, 14, 6), child: H2(t('Точки маршрута · {n}', {'n': points.length}))),
          if (points.isEmpty)
            Padding(
              padding: const EdgeInsets.fromLTRB(14, 0, 14, 8),
              child: Text(t('Точек пока нет. Добавьте первую точку наблюдения — она получит номер Т-1.'), style: TextStyle(color: g.mu)),
            ),
          ...out,
          Padding(
            padding: const EdgeInsets.all(14),
            child: FilledButton.icon(
              style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(48)),
              onPressed: () => openNewRecord(context, route: record),
              icon: const Icon(Icons.add_location_alt_outlined),
              label: Text(points.isEmpty ? t('Первая точка') : t('Следующая точка')),
            ),
          ),
        ]),
      ),
    ]);
  }
}

/// Проба на профиле опробования: «П-3 · ПК 5 · 100 м», расстояние до пикета (далеко — красным)
class _PicketCard extends StatelessWidget {
  const _PicketCard({required this.d, required this.profiles});
  final Map<String, dynamic> d;
  final Profiles profiles;

  @override
  Widget build(BuildContext context) {
    final g = Gn.of(context);
    final no = (d['profileNo'] as num).toInt(), k = (d['picket'] as num).toInt();
    final c = d['coords'] as Map?;
    final dist = c == null ? null : profiles.distanceTo(no, k, (c['lat'] as num).toDouble(), (c['lon'] as num).toDouble());
    final far = dist != null && dist > profiles.nearM;
    final dt = dist == null ? '' : dist < 1000 ? '${dist.round()} ${unitM()}' : '${fmtNum(dist / 1000, 2)} ${unitKm()}';
    return GnCard(
      child: Row(children: [
        const Icon(Icons.timeline, color: profileColor),
        const SizedBox(width: 10),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(t('Профиль'), style: TextStyle(fontSize: 12, color: g.mu)),
            Text(profiles.label(no, k), style: const TextStyle(fontWeight: FontWeight.w700)),
            if (dist != null) Text(t('в {d} от пикета', {'d': dt}), style: TextStyle(fontSize: 12, color: far ? g.dg : g.mu)),
          ]),
        ),
      ]),
    );
  }
}

/// Запись — точка маршрута: номер точки, интервал от предыдущей, переход к маршруту
class _PointOfRouteCard extends StatelessWidget {
  const _PointOfRouteCard({required this.d, required this.route});
  final Map<String, dynamic> d;
  final Obj route;

  @override
  Widget build(BuildContext context) {
    final g = Gn.of(context);
    return GnCard(
      onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => RecordViewScreen(ws: route.ws, id: route.id))),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          TypeBadge('route', size: 28),
          const SizedBox(width: 10),
          Expanded(child: Text('${routeLabel(route)} · ${pointLabel(d['routePoint'])}', style: const TextStyle(fontWeight: FontWeight.w700))),
          Icon(Icons.chevron_right, color: g.mu),
        ]),
        if (localText(d['interval']).isNotEmpty) ...[
          const SizedBox(height: 8),
          Text(d['routePoint'] == 1 ? t('Путь от начала маршрута до точки') : t('Интервал от предыдущей точки'), style: TextStyle(fontSize: 12, color: g.mu)),
          Text(localText(d['interval'])),
        ],
      ]),
    );
  }
}

/// Конфликт: запись изменили и тут, и на сервере
class ConflictCard extends StatelessWidget {
  const ConflictCard({super.key, required this.record});
  final Obj record;

  @override
  Widget build(BuildContext context) {
    final g = Gn.of(context);
    final server = record.conflict!;
    final line = [recordLine(server), localText(server['summary'])].where((s) => s.isNotEmpty).join(' · ');
    return GnCard(
      color: g.dgs,
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Icon(Icons.warning_amber_rounded, color: g.dg, size: 20),
          const SizedBox(width: 8),
          Expanded(child: Text(t('Запись изменили на сервере, пока вы правили её здесь'), style: TextStyle(fontWeight: FontWeight.w700, color: g.dg))),
        ]),
        const SizedBox(height: 6),
        Text(t('На сервере: {x}', {'x': line.isEmpty ? t('другие поля') : line}), style: TextStyle(fontSize: 13)),
        const SizedBox(height: 10),
        Row(children: [
          Expanded(
            child: FilledButton(
              onPressed: () async {
                final app = AppScope.of(context);
                await app.db.keepMine(record, opId: app.sync.newOpId());
                app.sync.soon();
              },
              child: Text(t('Оставить мою')),
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: OutlinedButton(
              onPressed: () async {
                final app = AppScope.of(context);
                await app.db.takeServer(record);
                app.sync.soon();
              },
              child: Text(t('Взять с сервера')),
            ),
          ),
        ]),
      ]),
    );
  }
}
