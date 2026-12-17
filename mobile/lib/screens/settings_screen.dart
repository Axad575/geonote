import 'package:material_ui/material_ui.dart';
import '../i18n.dart';

import '../config.dart';
import '../local_db.dart';
import '../main.dart';
import '../model.dart';
import '../sync.dart';
import '../theme.dart';
import '../widgets/ui.dart';
import 'projects_screen.dart';
import 'record_view_screen.dart';
import 'shell.dart' show NetBanner;

/// Настройки (макет MobSettings)
class SettingsScreen extends StatelessWidget {
  const SettingsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final g = Gn.of(context);
    return ListenableBuilder(
      listenable: Listenable.merge([app, app.sync]),
      builder: (context, _) {
        final sync = app.sync;
        final syncText = switch (sync.state) {
          SyncState.syncing => t('идёт…'),
          SyncState.offline => t('нет связи'),
          SyncState.error => t('ошибка'),
          SyncState.idle => sync.lastSync == null ? t('ещё не было') : t('в {x}', {'x': fmtTime(sync.lastSync!)}),
        };
        return Scaffold(
          appBar: AppBar(title: Text(t('Настройки'))),
          body: ListView(padding: const EdgeInsets.fromLTRB(16, 4, 16, 32), children: [
            GnCard(
              child: Row(children: [
                Initials((app.name?.isNotEmpty ?? false) ? app.name! : (app.email ?? '?'), size: 52, color: g.ac),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text((app.name?.isNotEmpty ?? false) ? app.name! : t('Без имени'), style: TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
                    Text(app.email ?? '', style: TextStyle(fontSize: 13, color: g.mu)),
                  ]),
                ),
              ]),
            ),
            _Section(t('В поле')),
            _Group(children: [
              _Item(
                icon: Icons.cloud_outlined,
                color: const Color(0xFF2F6FDB),
                title: t('Синхронизация'),
                value: syncText,
                onTap: sync.run,
              ),
              _Item(
                icon: Icons.schedule,
                color: const Color(0xFFD97706),
                title: t('Очередь отправки'),
                value: '${sync.pending}',
                onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const QueueScreen())),
              ),
            ]),
            if (sync.lastError != null)
              Padding(padding: const EdgeInsets.only(top: 6, left: 4), child: Text(sync.lastError!, style: TextStyle(fontSize: 12, color: g.dg))),
            _Section(t('Приложение')),
            _Group(children: [
              _Item(
                icon: Icons.dark_mode_outlined,
                color: const Color(0xFF57606A),
                title: t('Тема'),
                value: {ThemeMode.system: t('Как в системе'), ThemeMode.light: t('Светлая'), ThemeMode.dark: t('Тёмная')}[app.themeMode]!,
                onTap: () async {
                  final m = await _choose<ThemeMode>(context, t('Тема'), {ThemeMode.system: t('Как в системе'), ThemeMode.light: t('Светлая'), ThemeMode.dark: t('Тёмная')}, app.themeMode);
                  if (m != null) app.setTheme(m);
                },
              ),
              _Item(
                icon: Icons.explore_outlined,
                color: const Color(0xFFCF222E),
                title: t('Координаты'),
                value: app.coordFormat == 'dms' ? t('WGS 84 · Г° М′ С″') : t('WGS 84 · градусы'),
                onTap: () async {
                  final f = await _choose<String>(context, t('Формат координат'), {'dd': t('Градусы — 41,31234° N'), 'dms': t('Градусы, минуты, секунды — 41°18′44,4″ N')}, app.coordFormat);
                  if (f != null) app.setCoordFormat(f);
                },
              ),
              _Item(
                icon: Icons.language,
                color: const Color(0xFF2F6FDB),
                title: t('Язык'),
                value: L.names[L.lang],
                onTap: () async {
                  final l = await _choose<Lang>(context, t('Язык'), L.names, L.lang);
                  if (l != null) app.setLang(l);
                },
              ),
            ]),
            _Section(t('Аккаунт')),
            _Group(children: [
              _Item(
                icon: Icons.groups_outlined,
                color: const Color(0xFF8250DF),
                title: t('Пространства'),
                value: '${sync.workspaces.length}',
                onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const WorkspacesScreen())),
              ),
              _Item(
                icon: Icons.logout,
                color: g.dg,
                title: t('Выйти'),
                danger: true,
                onTap: () => _logout(context),
              ),
            ]),
            const SizedBox(height: 20),
            Text(t('Geo-Note · сервер {x}', {'x': apiBase.replaceFirst(RegExp(r'^https?://'), '')}), textAlign: TextAlign.center, style: TextStyle(fontSize: 12, color: g.mu)),
            Text(t('Профиль, организации и команда — на сайте app.geonote.uz'), textAlign: TextAlign.center, style: TextStyle(fontSize: 12, color: g.mu)),
          ]),
        );
      },
    );
  }

  Future<void> _logout(BuildContext context) async {
    final app = AppScope.of(context);
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text(t('Выйти?')),
        content: Text(app.sync.pending > 0
            ? t('Не отправлено: {x}. Они останутся на телефоне и уйдут после следующего входа тем же аккаунтом.', {'x': NetBanner.records(app.sync.pending)})
            : t('Записи останутся на телефоне.')),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: Text(t('Отмена'))),
          TextButton(onPressed: () => Navigator.pop(c, true), child: Text(t('Выйти'), style: TextStyle(color: Gn.of(c).dg))),
        ],
      ),
    );
    if (ok != true || !context.mounted) return;
    Navigator.of(context).popUntil((r) => r.isFirst);
    await app.logout();
  }
}

Future<T?> _choose<T>(BuildContext context, String title, Map<T, String> options, T current) => showModalBottomSheet<T>(
      context: context,
      builder: (c) => SafeArea(
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Padding(padding: const EdgeInsets.fromLTRB(20, 0, 20, 8), child: Text(title, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700))),
          for (final e in options.entries)
            ListTile(
              title: Text(e.value),
              trailing: e.key == current ? Icon(Icons.check, color: Gn.of(c).act) : null,
              onTap: () => Navigator.pop(c, e.key),
            ),
        ]),
      ),
    );

class _Section extends StatelessWidget {
  const _Section(this.text);
  final String text;

  @override
  Widget build(BuildContext context) => Padding(padding: const EdgeInsets.fromLTRB(2, 18, 0, 8), child: H2(text));
}

class _Group extends StatelessWidget {
  const _Group({required this.children});
  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    final g = Gn.of(context);
    return GnCard(
      padding: EdgeInsets.zero,
      child: Column(children: [
        for (var i = 0; i < children.length; i++) ...[if (i > 0) Divider(height: 1, color: g.dv), children[i]],
      ]),
    );
  }
}

class _Item extends StatelessWidget {
  const _Item({required this.icon, required this.color, required this.title, this.value, this.onTap, this.danger = false});
  final IconData icon;
  final Color color;
  final String title;
  final String? value;
  final VoidCallback? onTap;
  final bool danger;

  @override
  Widget build(BuildContext context) {
    final g = Gn.of(context);
    return InkWell(
      onTap: onTap,
      child: Container(
        height: 56,
        padding: const EdgeInsets.symmetric(horizontal: 14),
        child: Row(children: [
          Container(
            width: 30,
            height: 30,
            decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(8)),
            child: Icon(icon, color: Colors.white, size: 18),
          ),
          const SizedBox(width: 12),
          Expanded(child: Text(title, style: TextStyle(fontSize: 15, color: danger ? g.dg : g.tx, fontWeight: danger ? FontWeight.w600 : FontWeight.w400))),
          if (value != null) Text(value!, style: TextStyle(fontSize: 13, color: g.mu)),
          if (onTap != null && !danger) ...[const SizedBox(width: 4), Icon(Icons.chevron_right, color: g.mu)],
        ]),
      ),
    );
  }
}

/// Очередь отправки: что ещё не ушло на сервер, конфликты и отказы
class QueueScreen extends StatelessWidget {
  const QueueScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    return ListenableBuilder(
      listenable: app.sync,
      builder: (context, _) => FutureBuilder(
        future: Future.wait([app.db.list('record'), app.db.list('project')]),
        builder: (context, snap) {
          final records = (snap.data?[0] ?? const <Obj>[]).where((r) => r.pending || r.conflict != null || r.error != null).toList();
          final projects = (snap.data?[1] ?? const <Obj>[]).where((p) => p.pending).toList();
          return Scaffold(
            appBar: AppBar(title: Text(t('Очередь отправки')), actions: [
              IconButton(onPressed: app.sync.run, icon: Icon(Icons.sync), tooltip: t('Отправить сейчас')),
            ]),
            body: records.isEmpty && projects.isEmpty
                ? EmptyState(icon: Icons.cloud_done_outlined, text: t('Всё отправлено'))
                : ListView(padding: const EdgeInsets.all(16), children: [
                    GnCard(
                      padding: EdgeInsets.zero,
                      child: Column(children: [
                        for (var i = 0; i < records.length; i++)
                          ListRow(
                            first: i == 0,
                            onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => RecordViewScreen(ws: records[i].ws, id: records[i].id))),
                            child: Row(children: [
                              TypeBadge(records[i].data['type'] as String?, size: 32),
                              const SizedBox(width: 12),
                              Expanded(child: Text('${records[i].id} · ${typeShort(records[i].data['type'])}', style: TextStyle(fontWeight: FontWeight.w600))),
                              if (records[i].conflict != null)
                                Pill(t('конфликт'), tone: PillTone.danger)
                              else if (records[i].error != null)
                                Pill(t('отказ: {x}', {'x': records[i].error}), tone: PillTone.danger)
                              else
                                Pill(t('ждёт'), tone: PillTone.warn),
                            ]),
                          ),
                        for (var i = 0; i < projects.length; i++)
                          ListRow(
                            first: records.isEmpty && i == 0,
                            child: Row(children: [
                              const Icon(Icons.folder_outlined),
                              const SizedBox(width: 12),
                              Expanded(child: Text(t('Проект «{x}» — задачи', {'x': projectTitle(projects[i])}))),
                              Pill(t('ждёт'), tone: PillTone.warn),
                            ]),
                          ),
                      ]),
                    ),
                  ]),
          );
        },
      ),
    );
  }
}

/// Пространства пользователя и участники
class WorkspacesScreen extends StatelessWidget {
  const WorkspacesScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final g = Gn.of(context);
    return Scaffold(
      appBar: AppBar(title: Text(t('Пространства'))),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        for (final w in app.sync.workspaces) ...[
          GnCard(
            padding: EdgeInsets.zero,
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(14, 14, 14, 6),
                child: Row(children: [
                  Icon(w['kind'] == 'personal' ? Icons.person_outline : Icons.groups_outlined, color: g.mu),
                  const SizedBox(width: 8),
                  Expanded(child: Text(wsTitle(w), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700))),
                ]),
              ),
              for (final m in (w['members'] as List? ?? []).cast<Map>())
                ListRow(
                  child: Row(children: [
                    Initials((m['name'] as String? ?? '').isNotEmpty ? m['name'] as String : '${m['email']}', size: 32),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text((m['name'] as String? ?? '').isNotEmpty ? m['name'] as String : '${m['email']}'),
                        Text('${m['email']}', style: TextStyle(fontSize: 12, color: g.mu)),
                      ]),
                    ),
                    Pill(m['status'] == 'invited' ? t('приглашён') : (label(wsRoles, m['role']))),
                  ]),
                ),
            ]),
          ),
          const SizedBox(height: 12),
        ],
        Text(t('Пригласить людей и создать организацию можно на сайте app.geonote.uz'), textAlign: TextAlign.center, style: TextStyle(fontSize: 12, color: g.mu)),
      ]),
    );
  }
}

/// Открыть настройки (из шапки)
void openSettings(BuildContext context) => Navigator.push(context, MaterialPageRoute(builder: (_) => const SettingsScreen()));
