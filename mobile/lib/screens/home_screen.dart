import 'package:material_ui/material_ui.dart';
import '../i18n.dart';

import '../app_state.dart';
import '../config.dart';
import '../local_db.dart';
import '../location.dart';
import '../main.dart';
import '../model.dart';
import '../theme.dart';
import '../widgets/adaptive.dart';
import '../widgets/area_sketch.dart';
import '../widgets/gn_map.dart';
import '../widgets/logo.dart';
import '../widgets/record_tile.dart';
import '../widgets/ui.dart';
import 'project_screen.dart';
import 'record_form_screen.dart';
import 'shell.dart';

/// Главная (макет MobHome): быстрая запись, типы, черновики, последние записи
class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  final _note = TextEditingController();
  Fix? _fix;
  bool _locating = false;
  String? _gpsError;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _locate());
  }

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _locate() async {
    setState(() {
      _locating = true;
      _gpsError = null;
    });
    try {
      final f = await Locator.locate();
      if (mounted) setState(() => _fix = f);
    } on LocationError catch (e) {
      if (mounted) setState(() => _gpsError = e.message);
    } finally {
      if (mounted) setState(() => _locating = false);
    }
  }

  /// «Создать»: форма новой записи в текущем проекте, текст из поля — в описание,
  /// найденные координаты подставятся сами
  Future<void> _quick(Obj? project) async {
    if (project == null) {
      _snack(t('Нет проекта — создайте его на сайте app.geonote.uz'));
      return;
    }
    final text = _note.text.trim();
    FocusScope.of(context).unfocus();
    final saved = await openNewRecord(context, project: project, summary: text);
    if (saved && mounted) _note.clear();
  }

  void _snack(String t) => ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(t)));

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final g = Gn.of(context);
    return SafeArea(
      bottom: false,
      child: ListenableBuilder(
        listenable: app.sync,
        builder: (context, _) => FutureBuilder(
          future: Future.wait([app.db.list('project'), app.db.list('record')]),
          builder: (context, snap) {
            final projects = snap.data?[0] ?? const <Obj>[];
            final records = snap.data?[1] ?? const <Obj>[];
            final project = currentProjectOf(app, projects);
            final ws = app.sync.workspaces.where((w) => w['id'] == project?.ws).firstOrNull;
            final drafts = records.where((r) => r.data['draft'] == true).toList()..sort(byDateDesc);
            final recent = records.where((r) => r.data['draft'] != true).toList()..sort(byDateDesc);
            final firstName = (app.name ?? '').split(' ').first;

            final wide = isWide(context);
            final quickCard = <Widget>[
                      GnCard(
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          if (wide) H2(t('Быстрая запись')) else ...[
                          Text('${greeting()}${firstName.isEmpty ? '' : ', $firstName'}', style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600)),
                          const SizedBox(height: 2),
                          InkWell(
                            onTap: projects.isEmpty ? null : () => _pickProject(projects),
                            child: Text(
                              '${fmtDayLong(DateTime.now())} · ${project == null ? t('проект не выбран') : t('проект «{x}»', {'x': projectTitle(project)})}',
                              style: TextStyle(fontSize: 13, color: g.mu),
                            ),
                          ),
                          ],
                          const SizedBox(height: 12),
                          TextField(controller: _note, minLines: 3, maxLines: 6, decoration: InputDecoration(hintText: t('Что вы наблюдаете?'))),
                          const SizedBox(height: 10),
                          Row(children: [
                            OutlinedButton.icon(
                              style: OutlinedButton.styleFrom(padding: const EdgeInsets.symmetric(horizontal: 12)),
                              onPressed: _locating ? null : _locate,
                              icon: _locating
                                  ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                                  : Icon(_gpsError != null ? Icons.location_disabled : Icons.my_location, size: 18, color: _gpsError != null ? g.dg : null),
                              label: Text(_fix?.acc != null ? '±${_fix!.acc!.round()} ${unitM()}' : _locating ? 'GPS…' : 'GPS'),
                            ),
                            const SizedBox(width: 10),
                            Expanded(
                              child: FilledButton(onPressed: () => _quick(project), child: Text(t('Создать'))),
                            ),
                          ]),
                          if (_gpsError != null) ...[
                            const SizedBox(height: 8),
                            Text(_gpsError!, style: TextStyle(fontSize: 12, color: g.dg)),
                          ],
                        ]),
                      ),
            ];
            // Типы записей сеткой: по три в ряд (3 + 2), все видны сразу
            Widget typeChip(String ty) => GnChip(expand: true, label: typeShort(ty), dot: typeColor(ty), onTap: () => openNewRecord(context, type: ty));
            final typeChips = <Widget>[
              for (var i = 0; i < creatableTypes.length; i += 3) ...[
                if (i > 0) const SizedBox(height: 8),
                Row(children: [
                  for (final (j, ty) in creatableTypes.skip(i).take(3).indexed) ...[
                    if (j > 0) const SizedBox(width: 8),
                    Expanded(child: typeChip(ty)),
                  ],
                ]),
              ],
            ];
            final drafts_ = <Widget>[
                      if (drafts.isNotEmpty) ...[
                        const SizedBox(height: 12),
                        GnCard(
                          padding: EdgeInsets.zero,
                          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                            Padding(padding: const EdgeInsets.fromLTRB(14, 14, 14, 6), child: H2(t('Черновики · {n}', {'n': drafts.length}))),
                            for (final r in drafts.take(3)) RecordTile(record: r, projects: projects, compact: true),
                          ]),
                        ),
                      ],
            ];
            final recent_ = <Widget>[
                      const SizedBox(height: 12),
                      GnCard(
                        padding: EdgeInsets.zero,
                        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                          Padding(
                            padding: const EdgeInsets.fromLTRB(14, 6, 4, 0),
                            child: H2(t('Последние записи'),
                                trailing: TextButton(onPressed: () => Shell.goTab(context, 1), child: Text(t('Все')))),
                          ),
                          if (recent.isEmpty)
                            Padding(
                              padding: const EdgeInsets.fromLTRB(14, 4, 14, 16),
                              child: Text(
                                app.sync.lastSync == null ? t('Загружаем записи с сервера…') : t('Записей пока нет'),
                                style: TextStyle(color: g.mu),
                              ),
                            ),
                          for (final r in recent.take(5)) RecordTile(record: r, projects: projects),
                        ]),
                      ),
            ];
            final header = TopHeader(
              title: t('Главная'),
              leading: const GnLogo(size: 32),
              actions: [
                if (ws != null)
                  Padding(
                    padding: const EdgeInsets.only(right: 6),
                    child: Pill(ws['kind'] == 'personal' ? t('Личное') : localText(ws['name']), tone: PillTone.ok),
                  ),
              ],
            );
            if (wide) {
              // Планшет (TabHome): слева запись, черновики и последние; справа — мои точки и задачи
              final points = SketchPoint.of(records.where((r) => project != null && r.ws == project.ws && r.data['project'] == project.id).toList());
              final myTasks = <(Obj, Map<String, dynamic>)>[
                for (final p in projects)
                  for (final tk in projectTasks(p))
                    if (tk['status'] != 'done' && (tk['assignee'] == app.email || tk['assignee'] == null)) (p, tk),
              ];
              return Column(children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(20, 10, 20, 8),
                  child: Row(children: [
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        InkWell(
                          onTap: projects.isEmpty ? null : () => _pickProject(projects),
                          child: Text(
                            '${fmtDayLong(DateTime.now())} · ${project == null ? t('проект не выбран') : projectTitle(project)}',
                            style: TextStyle(fontSize: 12, color: g.mu),
                          ),
                        ),
                        Text('${greeting()}${firstName.isEmpty ? '' : ', $firstName'}', style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w700)),
                      ]),
                    ),
                    if (ws != null) Pill(ws['kind'] == 'personal' ? t('Личное') : localText(ws['name']), tone: PillTone.ok),
                  ]),
                ),
                const NetBanner(),
                Expanded(
                  child: RefreshIndicator(
                    onRefresh: app.sync.run,
                    child: SingleChildScrollView(
                      physics: const AlwaysScrollableScrollPhysics(),
                      padding: const EdgeInsets.fromLTRB(20, 4, 20, 24),
                      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Expanded(
                          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                            ...quickCard,
                            const SizedBox(height: 12),
                            ...typeChips,
                            ...drafts_,
                            ...recent_,
                          ]),
                        ),
                        const SizedBox(width: 16),
                        SizedBox(
                          width: 340,
                          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                            ClipRRect(
                              borderRadius: BorderRadius.circular(14),
                              child: SizedBox(
                                height: 300,
                                child: Stack(children: [
                                  Positioned.fill(
                                    child: GnMap(
                                      project: project,
                                      points: points,
                                      me: _fix,
                                      interactive: false,
                                      basemap: Basemap.byId(app.basemap),
                                      padding: const EdgeInsets.all(24),
                                      onTapMap: () => Shell.goTab(context, 2),
                                    ),
                                  ),
                                  Positioned(left: 10, top: 10, child: Pill(t('Мои точки · {n}', {'n': points.length}))),
                                  Positioned(
                                    right: 8,
                                    top: 8,
                                    child: IconButton.filledTonal(onPressed: () => Shell.goTab(context, 2), icon: const Icon(Icons.fullscreen)),
                                  ),
                                ]),
                              ),
                            ),
                            const SizedBox(height: 12),
                            GnCard(
                              padding: EdgeInsets.zero,
                              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                                Padding(padding: const EdgeInsets.fromLTRB(14, 14, 14, 6), child: H2(t('Мои задачи · {n}', {'n': myTasks.length}))),
                                if (myTasks.isEmpty)
                                  Padding(padding: const EdgeInsets.fromLTRB(14, 0, 14, 14), child: Text(t('Открытых задач нет'), style: TextStyle(color: g.mu))),
                                for (final (p, tk) in myTasks.take(6)) TaskRow(project: p, task: tk, subtitle: projectTitle(p)),
                              ]),
                            ),
                          ]),
                        ),
                      ]),
                    ),
                  ),
                ),
              ]);
            }

            return Column(children: [
              header,
              const NetBanner(),
              Expanded(
                child: RefreshIndicator(
                  onRefresh: app.sync.run,
                  child: ListView(
                    padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
                    children: [
                      ...quickCard,
                      const SizedBox(height: 12),
                      ...typeChips,
                      ...drafts_,
                      ...recent_,
                    ],
                  ),
                ),
              ),
            ]);
          },
        ),
      ),
    );
  }

  Future<void> _pickProject(List<Obj> projects) async {
    final app = AppScope.of(context);
    final p = await pickProject(context, projects);
    if (p != null) {
      await app.setCurrentProject(p.ws, p.id);
      setState(() {});
    }
  }
}

int byDateDesc(Obj a, Obj b) => '${b.data['date'] ?? ''}'.compareTo('${a.data['date'] ?? ''}');

/// Текущий проект: выбранный ранее, иначе первый активный
Obj? currentProjectOf(AppState app, List<Obj> projects) {
  final cur = app.currentProject;
  if (cur != null) {
    final hit = projects.where((p) => '${p.ws}/${p.id}' == cur).firstOrNull;
    if (hit != null) return hit;
  }
  final active = projects.where((p) => p.data['status'] == 'active' || p.data['status'] == null).toList();
  return active.firstOrNull ?? projects.firstOrNull;
}

/// Выбор проекта снизу
Future<Obj?> pickProject(BuildContext context, List<Obj> projects) {
  final list = projects.where((p) => p.data['status'] != 'archived').toList()
    ..sort((a, b) => projectTitle(a).compareTo(projectTitle(b)));
  return showModalBottomSheet<Obj>(
    context: context,
    isScrollControlled: true,
    builder: (c) => SafeArea(
      child: ConstrainedBox(
        constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(c).height * .7),
        child: ListView(shrinkWrap: true, children: [
          Padding(padding: EdgeInsets.fromLTRB(20, 0, 20, 8), child: Text(t('Проект'), style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700))),
          for (final p in list)
            ListTile(
              leading: const Icon(Icons.folder_outlined),
              title: Text(projectTitle(p)),
              subtitle: p.data['category'] != null ? Text(label(projectCategories, p.data['category'])) : null,
              onTap: () => Navigator.pop(c, p),
            ),
        ]),
      ),
    ),
  );
}
