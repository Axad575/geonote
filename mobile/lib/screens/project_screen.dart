import 'package:material_ui/material_ui.dart';
import '../i18n.dart';

import '../app_state.dart';
import '../local_db.dart';
import '../main.dart';
import '../model.dart';
import '../map_layers.dart';
import '../theme.dart';
import '../widgets/adaptive.dart';
import '../widgets/area_sketch.dart';
import '../widgets/gn_map.dart';
import '../widgets/ui.dart';
import 'projects_screen.dart';
import 'record_form_screen.dart';
import 'record_view_screen.dart';
import 'records_screen.dart';

/// Проект (макет MobProject): Обзор · Записи · Задачи · Участники
class ProjectScreen extends StatelessWidget {
  const ProjectScreen({super.key, required this.ws, required this.id, this.onBack});
  final String ws;
  final String id;

  /// Планшет: проект открыт внутри вкладки «Проекты» — «назад» возвращает к списку
  final VoidCallback? onBack;

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    return ListenableBuilder(
      listenable: app.sync,
      builder: (context, _) => FutureBuilder(
        future: Future.wait([app.db.get('project', ws, id), app.db.list('record', where: 'o.ws = ?', args: [ws])]),
        builder: (context, snap) {
          if (!snap.hasData) return const Scaffold(body: Center(child: CircularProgressIndicator()));
          final p = snap.data![0] as Obj?;
          if (p == null) return Scaffold(appBar: AppBar(), body: EmptyState(icon: Icons.folder_off_outlined, text: t('Проект удалён')));
          final records = (snap.data![1] as List<Obj>).where((r) => r.data['project'] == id).toList();
          return _ProjectView(project: p, records: records, onBack: onBack);
        },
      ),
    );
  }
}

class _ProjectView extends StatelessWidget {
  const _ProjectView({required this.project, required this.records, this.onBack});
  final VoidCallback? onBack;
  final Obj project;
  final List<Obj> records;

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final g = Gn.of(context);
    final p = project;
    final ws = app.sync.workspaces.where((w) => w['id'] == p.ws).firstOrNull;
    final tasks = projectTasks(p);
    final members = ((p.data['members'] as List?) ?? []).map((m) => Map<String, dynamic>.from(m as Map)).toList();
    final wide = isWide(context);
    return DefaultTabController(
      length: 4,
      child: Scaffold(
        appBar: AppBar(
          titleSpacing: 0,
          leading: onBack == null ? null : IconButton(icon: const Icon(Icons.arrow_back), onPressed: onBack),
          toolbarHeight: wide ? 72 : kToolbarHeight,
          title: wide
              ? Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(
                    [t('Проекты'), if (ws != null) wsTitle(ws), label(projectCategories, p.data['category'])].where((s) => s.isNotEmpty).join(' / '),
                    style: TextStyle(fontSize: 12, color: g.mu, fontWeight: FontWeight.w400),
                  ),
                  Text(projectTitle(p), style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w700)),
                ])
              : Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(projectTitle(p), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
                  Text(
                    [label(projectCategories, p.data['category']), if (ws != null) wsTitle(ws)].where((s) => s.isNotEmpty).join(' · '),
                    style: TextStyle(fontSize: 12, color: g.mu, fontWeight: FontWeight.w400),
                  ),
                ]),
          actions: wide
              ? [
                  if (members.isNotEmpty) MembersRow(emails: members.map((m) => '${m['id']}').toList(), size: 34),
                  const SizedBox(width: 12),
                  FilledButton.icon(
                    onPressed: () => openNewRecord(context, project: p),
                    icon: const Icon(Icons.add),
                    label: Text(t('Запись в проект')),
                  ),
                  const SizedBox(width: 16),
                ]
              : null,
          bottom: TabBar(
            isScrollable: true,
            tabAlignment: TabAlignment.start,
            labelColor: g.tx,
            unselectedLabelColor: g.mu,
            indicatorColor: g.ac,
            dividerColor: g.bd,
            labelStyle: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600),
            tabs: [
              Tab(text: t('Обзор')),
              Tab(text: t('Записи {n}', {'n': records.length})),
              Tab(text: tasks.isEmpty ? t('Задачи') : t('Задачи {n}', {'n': tasks.length})),
              Tab(text: members.isEmpty ? t('Участники') : t('Участники {n}', {'n': members.length})),
            ],
          ),
        ),
        bottomNavigationBar: wide
            ? null
            : BottomBar(children: [
                Expanded(
                  child: FilledButton.icon(
                    onPressed: () => openNewRecord(context, project: p),
                    icon: const Icon(Icons.add),
                    label: Text(t('Запись в проект')),
                  ),
                ),
              ]),
        body: TabBarView(children: [
          _overview(context, tasks, members),
          RecordsScreen(project: p),
          _TasksTab(project: p, tasks: tasks),
          _members(context, members),
        ]),
      ),
    );
  }

  Widget _overview(BuildContext context, List<Map<String, dynamic>> tasks, List<Map<String, dynamic>> members) {
    final g = Gn.of(context);
    final p = project;
    final km2 = projectKm2(p);
    final points = SketchPoint.of(records);
    final samples = records.fold<int>(0, (a, r) => a + recordSamples(r.data).length);
    final done = tasks.where((t) => t['status'] == 'done').length;
    final wide = isWide(context);
    Widget stat(String k, String v) => Expanded(
          child: GnCard(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(k, style: TextStyle(fontSize: 12, color: g.mu)),
              const SizedBox(height: 2),
              Text(v, style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800)),
            ]),
          ),
        );
    final ms = records.fold<int>(0, (a, r) => a + recordMeasurements(r.data).length);
    final outside = [
      for (final r in records)
        if (r.data['coords'] is Map && inProjectArea(p, ((r.data['coords'] as Map)['lat'] as num).toDouble(), ((r.data['coords'] as Map)['lon'] as num).toDouble()) == false) r.id,
    ];
    // Профили опробования: прогресс и первый свободный пикет
    final profiles = Profiles.of(p);
    final picked = profiles?.done(records.map((r) => r.data)) ?? const <String>{};
    final nextPk = profiles?.next(picked);
    final profileCard = <Widget>[
      if (profiles != null && profiles.total > 0) ...[
        const SizedBox(height: 12),
        GnCard(
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            H2(t('Отобрано пикетов: {n} из {total}', {'n': picked.length, 'total': profiles.total})),
            const SizedBox(height: 10),
            ClipRRect(
              borderRadius: BorderRadius.circular(99),
              child: LinearProgressIndicator(value: picked.length / profiles.total, minHeight: 6, backgroundColor: g.dv, color: pickedColor),
            ),
            if (nextPk != null) ...[
              const SizedBox(height: 10),
              OutlinedButton.icon(
                onPressed: () => openNewRecord(context, project: p, picket: nextPk),
                icon: const Icon(Icons.add),
                label: Text(t('Проба на {p}', {'p': profiles.label(nextPk.no, nextPk.k)})),
              ),
            ],
          ]),
        ),
      ],
    ];
    final mapCard = <Widget>[
      if (areaRings(p).isNotEmpty || points.isNotEmpty)
        ClipRRect(
          borderRadius: BorderRadius.circular(14),
          child: SizedBox(
            height: wide ? 330 : 190,
            child: Stack(children: [
              Positioned.fill(
                child: GnMap(
                  project: p,
                  points: points,
                  interactive: false,
                  basemap: Basemap.byId(AppScope.of(context).basemap),
                  padding: const EdgeInsets.all(24),
                  profiles: profiles,
                  picked: picked,
                  onTapPoint: (sp) => Navigator.push(context, MaterialPageRoute(builder: (_) => RecordViewScreen(ws: sp.record.ws, id: sp.record.id))),
                ),
              ),
              if (km2 != null)
                Positioned(
                  left: 10,
                  top: 10,
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                    decoration: BoxDecoration(color: g.sf, borderRadius: BorderRadius.circular(99)),
                    child: Text(t('Район работ · {x}', {'x': fmtKm2(km2)}), style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
                  ),
                ),
            ]),
          ),
        ),
      ...profileCard,
    ];
    final stats = Row(children: [
      stat(t('Записи'), '${records.length}'),
      const SizedBox(width: 10),
      stat(t('Образцы'), '$samples'),
      const SizedBox(width: 10),
      if (wide) ...[stat(t('Замеры'), '$ms'), const SizedBox(width: 10), stat(t('Вне района'), '${outside.length}')] else stat(t('Задачи'), tasks.isEmpty ? '—' : '$done/${tasks.length}'),
    ]);
    final side = <Widget>[
      if (wide && tasks.isNotEmpty) ...[
        GnCard(
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            H2(t('Задачи {a} из {b}', {'a': done, 'b': tasks.length})),
            const SizedBox(height: 10),
            ClipRRect(borderRadius: BorderRadius.circular(99), child: LinearProgressIndicator(value: done / tasks.length, minHeight: 6, backgroundColor: g.dv, color: g.ac)),
          ]),
        ),
      ],
      if (tasks.isNotEmpty) ...[
        const SizedBox(height: 12),
        GnCard(
          padding: EdgeInsets.zero,
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(14, 6, 4, 0),
              child: H2(t('Задачи'), trailing: TextButton(onPressed: () => DefaultTabController.of(context).animateTo(2), child: Text(t('Все')))),
            ),
            for (final ty in _openFirst(tasks).take(3)) TaskRow(project: p, task: ty),
          ]),
        ),
      ],
      if (members.isNotEmpty) ...[
        const SizedBox(height: 12),
        GnCard(
          onTap: () => DefaultTabController.of(context).animateTo(3),
          child: Row(children: [
            Expanded(child: H2(t('Участники · {n}', {'n': members.length}))),
            MembersRow(emails: members.map((m) => '${m['id']}').toList()),
          ]),
        ),
      ],
    ];
    if (wide) {
      return SingleChildScrollView(
        padding: const EdgeInsets.all(20),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              ...mapCard,
              const SizedBox(height: 12),
              stats,
              if (localText(p.data['description']).isNotEmpty) ...[
                const SizedBox(height: 12),
                GnCard(child: Text(localText(p.data['description']))),
      ],
            ]),
          ),
          const SizedBox(width: 16),
          SizedBox(width: 340, child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: side)),
        ]),
      );
    }
    return ListView(padding: const EdgeInsets.all(16), children: [
      ...mapCard,
      const SizedBox(height: 12),
      stats,
      if (localText(p.data['description']).isNotEmpty) ...[
        const SizedBox(height: 12),
        GnCard(child: Text(localText(p.data['description']))),
      ],
      ...side,
    ]);
  }

  static List<Map<String, dynamic>> _openFirst(List<Map<String, dynamic>> tasks) =>
      [...tasks.where((t) => t['status'] != 'done'), ...tasks.where((t) => t['status'] == 'done')];

  Widget _members(BuildContext context, List<Map<String, dynamic>> members) {
    final app = AppScope.of(context);
    final g = Gn.of(context);
    if (members.isEmpty) return EmptyState(icon: Icons.group_outlined, text: t('Участников нет — их добавляют на сайте'));
    return ListView(padding: const EdgeInsets.all(16), children: [
      GnCard(
        padding: EdgeInsets.zero,
        child: Column(children: [
          for (var i = 0; i < members.length; i++)
            ListRow(
              first: i == 0,
              child: Row(children: [
                Initials(memberName(app, '${members[i]['id']}'), size: 38),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(memberName(app, '${members[i]['id']}'), style: const TextStyle(fontWeight: FontWeight.w600)),
                    Text('${members[i]['id']}', style: TextStyle(fontSize: 12, color: g.mu)),
                  ]),
                ),
                Pill(members[i]['role'] == 'lead' ? t('руководитель') : t('участник'), tone: members[i]['role'] == 'lead' ? PillTone.ok : PillTone.neutral),
              ]),
            ),
        ]),
      ),
    ]);
  }
}

class _TasksTab extends StatelessWidget {
  const _TasksTab({required this.project, required this.tasks});
  final Obj project;
  final List<Map<String, dynamic>> tasks;

  @override
  Widget build(BuildContext context) {
    if (tasks.isEmpty) return EmptyState(icon: Icons.checklist, text: t('Задач нет — их ставят на сайте'));
    final open = tasks.where((t) => t['status'] != 'done').toList();
    final done = tasks.where((t) => t['status'] == 'done').toList();
    return ListView(padding: const EdgeInsets.all(16), children: [
      if (open.isNotEmpty) ...[
        H2(t('Открытые · {n}', {'n': open.length})),
        const SizedBox(height: 6),
        GnCard(padding: EdgeInsets.zero, child: Column(children: [for (var i = 0; i < open.length; i++) TaskRow(project: project, task: open[i], first: i == 0)])),
        const SizedBox(height: 16),
      ],
      if (done.isNotEmpty) ...[
        H2(t('Выполнены · {n}', {'n': done.length})),
        const SizedBox(height: 6),
        GnCard(padding: EdgeInsets.zero, child: Column(children: [for (var i = 0; i < done.length; i++) TaskRow(project: project, task: done[i], first: i == 0)])),
      ],
    ]);
  }
}

/// Задача с флажком: отметка сохраняется в проекте и уходит на сервер
class TaskRow extends StatelessWidget {
  const TaskRow({super.key, required this.project, required this.task, this.first = false, this.subtitle});
  final String? subtitle; // главная планшета: название проекта
  final Obj project;
  final Map<String, dynamic> task;
  final bool first;

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final g = Gn.of(context);
    final isDone = task['status'] == 'done';
    final due = DateTime.tryParse('${task['due'] ?? ''}');
    final overdue = !isDone && due != null && due.isBefore(DateTime.now().subtract(const Duration(days: 1)));
    final who = task['assignee'] is String ? memberName(app, task['assignee'] as String) : '';
    return ListRow(
      first: first,
      onTap: () => _toggle(context),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Container(
          width: 26,
          height: 26,
          margin: const EdgeInsets.only(top: 1),
          decoration: BoxDecoration(
            color: isDone ? g.ac : g.sf,
            borderRadius: BorderRadius.circular(7),
            border: Border.all(color: isDone ? g.ac : g.bd, width: 1.5),
          ),
          child: isDone ? const Icon(Icons.check, size: 18, color: Colors.white) : null,
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(
              localText(task['title']),
              style: TextStyle(fontSize: 15, decoration: isDone ? TextDecoration.lineThrough : null, color: isDone ? g.mu : g.tx),
            ),
            Text(
              [?subtitle, if (due != null) t('до {x}', {'x': '${due.day}.${two(due.month)}'}), if (who.isNotEmpty) who].join(' · '),
              style: TextStyle(fontSize: 12, color: overdue ? g.dg : g.mu),
            ),
          ]),
        ),
      ]),
    );
  }

  Future<void> _toggle(BuildContext context) async {
    final app = AppScope.of(context);
    final data = Map<String, dynamic>.from(project.data);
    final list = projectTasks(project);
    final i = list.indexWhere((t) => t['id'] == task['id']);
    if (i < 0) return;
    final done = list[i]['status'] == 'done';
    list[i] = {...list[i], 'status': done ? 'todo' : 'done', 'doneAt': done ? null : nowLocal()};
    data['taskList'] = list;
    // Счётчики для списка проектов — как taskCounts() на сайте
    final today = nowLocal().substring(0, 10);
    data['tasks'] = {
      'done': list.where((t) => t['status'] == 'done').length,
      'total': list.length,
      'overdue': list.where((t) => t['status'] != 'done' && t['due'] is String && (t['due'] as String).compareTo(today) < 0).length,
    };
    await app.db.saveLocal('project', project.ws, project.id, data, opId: app.sync.newOpId());
    app.sync.soon();
  }
}
