import 'package:material_ui/material_ui.dart';
import '../i18n.dart';

import '../app_state.dart';
import '../config.dart';
import '../local_db.dart';
import '../main.dart';
import '../model.dart';
import '../theme.dart';
import '../widgets/record_tile.dart';
import '../widgets/ui.dart';
import 'home_screen.dart';
import 'record_view_screen.dart';
import 'shell.dart';

/// Записи (макет MobRecords): поиск, Список/Черновики, фильтры, группы по дням
class RecordsScreen extends StatefulWidget {
  const RecordsScreen({super.key, this.project});

  /// Открыт из проекта — фильтр по нему зафиксирован, шапка своя
  final Obj? project;

  @override
  State<RecordsScreen> createState() => _RecordsScreenState();
}

class _RecordsScreenState extends State<RecordsScreen> {
  final _search = TextEditingController();
  int _seg = 0; // 0 — список, 1 — черновики
  String? _projectKey; // ws/id
  String? _type;
  String? _selected; // планшет: открытая справа запись «ws/id»

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  bool _match(Obj r, String q) {
    if (q.isEmpty) return true;
    final d = r.data;
    final hay = [
      r.id,
      typeName(d['type']),
      recordLine(d),
      localText(d['place']),
      localText(d['summary']),
      localText(d['rock']),
      for (final s in recordSamples(d)) '${s['id'] ?? ''}',
    ].join(' ').toLowerCase();
    return q.toLowerCase().split(RegExp(r'\s+')).every(hay.contains);
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final g = Gn.of(context);
    final fixed = widget.project;
    return ListenableBuilder(
      listenable: app.sync,
      builder: (context, _) => FutureBuilder(
        future: Future.wait([app.db.list('project'), app.db.list('record')]),
        builder: (context, snap) {
          final projects = snap.data?[0] ?? const <Obj>[];
          final all = snap.data?[1] ?? const <Obj>[];
          final projectKey = fixed != null ? '${fixed.ws}/${fixed.id}' : _projectKey;
          final selProject = projects.where((p) => '${p.ws}/${p.id}' == projectKey).firstOrNull;
          final q = _search.text.trim();
          final scoped = all.where((r) => projectKey == null || '${r.ws}/${r.data['project']}' == projectKey).toList();
          final drafts = scoped.where((r) => r.data['draft'] == true).length;
          final list = scoped
              .where((r) => (_seg == 1) == (r.data['draft'] == true))
              .where((r) => _type == null || r.data['type'] == _type)
              .where((r) => _match(r, q))
              .toList()
            ..sort(byDateDesc);

          // Группы по дням
          final groups = <String, List<Obj>>{};
          for (final r in list) {
            final d = recordDate(r.data);
            groups.putIfAbsent(d == null ? t('Без даты') : dayLabel(d), () => []).add(r);
          }

          // Планшет (TabRecords): список слева, запись справа; по умолчанию открыта первая
          final wide = MediaQuery.sizeOf(context).width >= (fixed != null ? 900 : 720);
          final selKey = list.any((r) => '${r.ws}/${r.id}' == _selected) ? _selected : (list.isEmpty ? null : '${list.first.ws}/${list.first.id}');
          final body = RefreshIndicator(
            onRefresh: app.sync.run,
            child: ListView(
              padding: EdgeInsets.fromLTRB(16, fixed != null ? 16 : 4, 16, 24),
              children: [
                TextField(
                  controller: _search,
                  onChanged: (_) => setState(() {}),
                  decoration: InputDecoration(
                    hintText: t('Поиск: GN-0143, известняк, образец…'),
                    prefixIcon: const Icon(Icons.search, size: 20),
                    suffixIcon: q.isEmpty
                        ? null
                        : IconButton(
                            icon: const Icon(Icons.close, size: 18),
                            onPressed: () => setState(_search.clear),
                          ),
                  ),
                ),
                const SizedBox(height: 10),
                Segmented(items: [t('Список'), drafts > 0 ? t('Черновики {n}', {'n': drafts}) : t('Черновики')], index: _seg, onChanged: (i) => setState(() => _seg = i)),
                const SizedBox(height: 10),
                SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(children: [
                    if (fixed == null) ...[
                      GnChip(
                        label: selProject == null ? t('Все проекты') : projectTitle(selProject),
                        on: selProject != null,
                        trailing: Icons.expand_more,
                        onTap: () async {
                          final p = await pickProjectOrAll(context, projects);
                          if (p != null) setState(() => _projectKey = p.isEmpty ? null : p);
                        },
                      ),
                      const SizedBox(width: 8),
                    ],
                    GnChip(
                      label: _type == null ? t('Тип') : typeShort(_type),
                      on: _type != null,
                      dot: _type == null ? null : typeColor(_type),
                      trailing: Icons.expand_more,
                      onTap: _pickType,
                    ),
                  ]),
                ),
                const SizedBox(height: 6),
                if (list.isEmpty)
                  EmptyState(
                    icon: _seg == 1 ? Icons.edit_note : Icons.inbox_outlined,
                    text: q.isNotEmpty || _type != null
                        ? t('Ничего не найдено')
                        : _seg == 1
                            ? t('Черновиков нет')
                            : app.sync.lastSync == null
                                ? t('Загружаем записи с сервера…')
                                : t('Записей пока нет — нажмите «+», чтобы создать'),
                  ),
                for (final e in groups.entries) ...[
                  Padding(
                    padding: const EdgeInsets.fromLTRB(0, 10, 0, 6),
                    child: H2('${e.key} · ${e.value.length}',
                        trailing: () {
                          final queued = e.value.where((r) => r.pending).length;
                          return queued == 0 ? null : Text(t('{n} в очереди', {'n': queued}), style: TextStyle(fontSize: 12, color: g.mu));
                        }()),
                  ),
                  GnCard(
                    padding: EdgeInsets.zero,
                    child: Column(children: [
                      for (var i = 0; i < e.value.length; i++)
                        KeyedSubtree(
                          key: ValueKey('${e.value[i].ws}/${e.value[i].id}'),
                          child: RecordTile(
                            record: e.value[i],
                            projects: projects,
                            first: i == 0,
                            selected: wide && '${e.value[i].ws}/${e.value[i].id}' == selKey,
                            onTap: wide ? () => setState(() => _selected = '${e.value[i].ws}/${e.value[i].id}') : null,
                          ),
                        ),
                    ]),
                  ),
                ],
              ],
            ),
          );

          final listPane = fixed != null
              ? body
              : SafeArea(
                  bottom: false,
                  right: !wide,
                  child: Column(children: [
                    TopHeader(title: t('Записи')),
                    const NetBanner(),
                    Expanded(child: body),
                  ]),
                );
          if (!wide) return listPane;
          final sel = selKey?.split('/');
          return Row(children: [
            SizedBox(width: 360, child: listPane),
            VerticalDivider(width: 1, color: g.bd),
            Expanded(
              child: sel == null
                  ? EmptyState(icon: Icons.inbox_outlined, text: t('Выберите запись слева'))
                  : RecordViewScreen(key: ValueKey(selKey), ws: sel.first, id: sel.sublist(1).join('/'), embedded: true),
            ),
          ]);
        },
      ),
    );
  }

  Future<void> _pickType() async {
    final picked = await showModalBottomSheet<String>(
      context: context,
      builder: (c) => SafeArea(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          ListTile(leading: Icon(Icons.all_inclusive), title: Text(t('Все типы')), onTap: () => Navigator.pop(c, '')),
          for (final e in recordTypes.entries)
            ListTile(
              leading: TypeBadge(e.key, size: 30),
              title: Text(t(e.value)),
              onTap: () => Navigator.pop(c, e.key),
            ),
        ]),
      ),
    );
    if (picked != null) setState(() => _type = picked.isEmpty ? null : picked);
  }
}

/// Выбор проекта с вариантом «Все проекты» ('' — все)
Future<String?> pickProjectOrAll(BuildContext context, List<Obj> projects) async {
  final list = [...projects]..sort((a, b) => projectTitle(a).compareTo(projectTitle(b)));
  return showModalBottomSheet<String>(
    context: context,
    isScrollControlled: true,
    builder: (c) => SafeArea(
      child: ConstrainedBox(
        constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(c).height * .7),
        child: ListView(shrinkWrap: true, children: [
          ListTile(leading: Icon(Icons.all_inclusive), title: Text(t('Все проекты')), onTap: () => Navigator.pop(c, '')),
          for (final p in list)
            ListTile(
              leading: const Icon(Icons.folder_outlined),
              title: Text(projectTitle(p)),
              onTap: () => Navigator.pop(c, '${p.ws}/${p.id}'),
            ),
        ]),
      ),
    ),
  );
}
