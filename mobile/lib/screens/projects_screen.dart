import 'package:material_ui/material_ui.dart';
import '../i18n.dart';

import '../app_state.dart';
import '../local_db.dart';
import '../main.dart';
import '../model.dart';
import '../theme.dart';
import '../widgets/adaptive.dart';
import '../widgets/area_sketch.dart';
import '../widgets/logo.dart';
import '../widgets/ui.dart';
import 'project_screen.dart';
import 'shell.dart';

/// Проекты (макет MobProjects): пространство, поиск, Активные/Архив, карточки
class ProjectsScreen extends StatefulWidget {
  const ProjectsScreen({super.key});

  @override
  State<ProjectsScreen> createState() => _ProjectsScreenState();
}

class _ProjectsScreenState extends State<ProjectsScreen> {
  final _search = TextEditingController();
  int _seg = 0;
  String? _ws; // null — все пространства
  String? _open; // планшет: открытый проект «ws/id» внутри вкладки

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  static bool _archived(Obj p) => p.data['status'] == 'archived' || p.data['status'] == 'done';

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final g = Gn.of(context);
    final workspaces = app.sync.workspaces;
    final ws = workspaces.where((w) => w['id'] == _ws).firstOrNull;
    final wide = isWide(context);
    if (wide && _open != null) {
      final k = _open!.split('/');
      return ProjectScreen(key: ValueKey(_open), ws: k.first, id: k.sublist(1).join('/'), onBack: () => setState(() => _open = null));
    }
    return SafeArea(
      bottom: false,
      child: Column(children: [
        TopHeader(title: t('Проекты')),
        const NetBanner(),
        Expanded(
          child: ListenableBuilder(
            listenable: app.sync,
            builder: (context, _) => FutureBuilder(
              future: Future.wait([app.db.list('project'), app.db.list('record')]),
              builder: (context, snap) {
                final all = (snap.data?[0] ?? const <Obj>[]).where((p) => _ws == null || p.ws == _ws).toList();
                final records = snap.data?[1] ?? const <Obj>[];
                final q = _search.text.trim().toLowerCase();
                final active = all.where((p) => !_archived(p)).toList();
                final archive = all.where(_archived).toList();
                final list = (_seg == 0 ? active : archive).where((p) => q.isEmpty || projectTitle(p).toLowerCase().contains(q)).toList()
                  ..sort((a, b) => projectTitle(a).compareTo(projectTitle(b)));
                return RefreshIndicator(
                  onRefresh: app.sync.run,
                  child: ListView(padding: const EdgeInsets.fromLTRB(16, 4, 16, 24), children: [
                    if (workspaces.length > 1) ...[
                      GnCard(
                        padding: const EdgeInsets.fromLTRB(14, 10, 10, 10),
                        onTap: () => _pickWorkspace(workspaces),
                        child: Row(children: [
                          const GnLogo(size: 40),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                              Text(t('Пространство'), style: TextStyle(fontSize: 12, color: g.mu)),
                              Text(ws == null ? t('Все пространства') : wsTitle(ws), style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                            ]),
                          ),
                          Icon(Icons.expand_more, color: g.mu),
                        ]),
                      ),
                      const SizedBox(height: 12),
                    ],
                    TextField(
                      controller: _search,
                      onChanged: (_) => setState(() {}),
                      decoration: InputDecoration(hintText: t('Поиск проектов'), prefixIcon: Icon(Icons.search, size: 20)),
                    ),
                    const SizedBox(height: 12),
                    Segmented(items: [t('Активные {n}', {'n': active.length}), t('Архив {n}', {'n': archive.length})], index: _seg, onChanged: (i) => setState(() => _seg = i)),
                    const SizedBox(height: 12),
                    if (list.isEmpty)
                      EmptyState(
                        icon: Icons.folder_open,
                        text: app.sync.lastSync == null
                            ? t('Загружаем проекты с сервера…')
                            : _seg == 0
                                ? t('Активных проектов нет. Создайте проект на сайте app.geonote.uz — он появится здесь.')
                                : t('В архиве пусто'),
                      ),
                    if (wide)
                      // Планшет: карточки в две колонки
                      Wrap(spacing: 12, runSpacing: 12, children: [
                        for (final p in list)
                          SizedBox(
                            width: (MediaQuery.sizeOf(context).width - 84 - 32 - 12) / 2,
                            child: ProjectCard(
                              project: p,
                              records: records.where((r) => r.ws == p.ws && r.data['project'] == p.id).toList(),
                              onTap: () => setState(() => _open = '${p.ws}/${p.id}'),
                            ),
                          ),
                      ]),
                    if (!wide)
                    for (final p in list) ...[
                      ProjectCard(project: p, records: records.where((r) => r.ws == p.ws && r.data['project'] == p.id).toList()),
                      const SizedBox(height: 12),
                    ],
                  ]),
                );
              },
            ),
          ),
        ),
      ]),
    );
  }

  Future<void> _pickWorkspace(List<Map<String, dynamic>> workspaces) async {
    final id = await showModalBottomSheet<String>(
      context: context,
      builder: (c) => SafeArea(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          ListTile(leading: Icon(Icons.all_inclusive), title: Text(t('Все пространства')), onTap: () => Navigator.pop(c, '')),
          for (final w in workspaces)
            ListTile(
              leading: Icon(w['kind'] == 'personal' ? Icons.person_outline : Icons.groups_outlined),
              title: Text(wsTitle(w)),
              subtitle: Text(t('Участников: {n}', {'n': (w['members'] as List? ?? []).length})),
              onTap: () => Navigator.pop(c, w['id'] as String),
            ),
        ]),
      ),
    );
    if (id != null) setState(() => _ws = id.isEmpty ? null : id);
  }
}

String wsTitle(Map<String, dynamic> w) => w['kind'] == 'personal' ? t('Личное') : localText(w['name']);

/// Карточка проекта: миниатюра района, название, категория и площадь, счётчики, задачи, участники
class ProjectCard extends StatelessWidget {
  const ProjectCard({super.key, required this.project, required this.records, this.onTap});
  final VoidCallback? onTap;
  final Obj project;
  final List<Obj> records;

  @override
  Widget build(BuildContext context) {
    final g = Gn.of(context);
    final p = project;
    final km2 = projectKm2(p);
    final tasks = projectTasks(p);
    final done = tasks.where((t) => t['status'] == 'done').length;
    final samples = records.fold<int>(0, (a, r) => a + recordSamples(r.data).length);
    final members = ((p.data['members'] as List?) ?? []).map((m) => '${(m as Map)['id'] ?? ''}').toList();
    final cat = label(projectCategories, p.data['category']);
    return GnCard(
      onTap: onTap ?? () => Navigator.push(context, MaterialPageRoute(builder: (_) => ProjectScreen(ws: p.ws, id: p.id))),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          ClipRRect(
            borderRadius: BorderRadius.circular(10),
            child: SizedBox(
              width: 72,
              height: 54,
              child: areaRings(p).isEmpty
                  ? Container(color: g.acs, child: Icon(Icons.folder_outlined, color: g.act))
                  : AreaSketch(project: p, dense: true),
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(projectTitle(p), style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
              if (cat.isNotEmpty || km2 != null)
                Text([if (cat.isNotEmpty) cat, if (km2 != null) fmtKm2(km2)].join(' · '), style: const TextStyle(fontSize: 13)),
              Text('${recordsWord(records.length)} · ${samplesWord(samples)}', style: TextStyle(fontSize: 13, color: g.mu)),
            ]),
          ),
          if (p.data['status'] != null && p.data['status'] != 'active')
            Pill(label(projectStatuses, p.data['status'])),
        ]),
        if (tasks.isNotEmpty) ...[
          const SizedBox(height: 12),
          Text(t('Задачи {a} из {b}', {'a': done, 'b': tasks.length}), style: TextStyle(fontSize: 12, color: g.mu)),
          const SizedBox(height: 6),
          ClipRRect(
            borderRadius: BorderRadius.circular(99),
            child: LinearProgressIndicator(value: done / tasks.length, minHeight: 6, backgroundColor: g.dv, color: g.ac),
          ),
        ],
        if (members.isNotEmpty) ...[
          const SizedBox(height: 10),
          MembersRow(emails: members),
        ],
      ]),
    );
  }
}

/// Кружки участников внахлёст
class MembersRow extends StatelessWidget {
  const MembersRow({super.key, required this.emails, this.size = 28});
  final List<String> emails;
  final double size;

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final shown = emails.take(5).toList();
    return SizedBox(
      height: size,
      width: size + (shown.length - 1) * size * .7 + (emails.length > 5 ? size * .9 : 0),
      child: Stack(children: [
        for (var i = 0; i < shown.length; i++) Positioned(left: i * size * .7, child: Initials(memberName(app, shown[i]), size: size)),
        if (emails.length > 5)
          Positioned(
            left: shown.length * size * .7 + 4,
            top: size * .2,
            child: Text('+${emails.length - 5}', style: TextStyle(fontSize: 12, color: Gn.of(context).mu)),
          ),
      ]),
    );
  }
}

String memberName(AppState app, String email) {
  if (email == app.email && (app.name?.isNotEmpty ?? false)) return app.name!;
  for (final w in app.sync.workspaces) {
    for (final m in (w['members'] as List? ?? [])) {
      if (m['email'] == email && (m['name'] as String? ?? '').isNotEmpty) return m['name'] as String;
    }
  }
  return email;
}

String recordsWord(int n) => plural(n, 'запись', 'записи', 'записей');
String samplesWord(int n) => plural(n, 'образец', 'образца', 'образцов');

/// Переход на вкладку «Проекты» снаружи
void goProjects(BuildContext context) => Shell.goTab(context, 3);
