import 'package:material_ui/material_ui.dart';
import '../i18n.dart';

import '../main.dart';
import '../record_types.dart';
import '../sync.dart';
import '../theme.dart';
import '../widgets/adaptive.dart';
import '../widgets/logo.dart';
import '../widgets/ui.dart';
import 'home_screen.dart';
import 'map_screen.dart';
import 'projects_screen.dart';
import 'record_form_screen.dart';
import 'record_view_screen.dart';
import 'records_screen.dart';
import 'settings_screen.dart';

/// Нижняя навигация (макеты Mob*): Главная · Записи · + · Карта · Проекты
class Shell extends StatefulWidget {
  const Shell({super.key, this.initialTab = 0});
  final int initialTab;

  static void goTab(BuildContext context, int index) => context.findAncestorStateOfType<_ShellState>()?._go(index);

  @override
  State<Shell> createState() => _ShellState();
}

class _ShellState extends State<Shell> {
  late int _tab = widget.initialTab;

  void _go(int i) => setState(() => _tab = i);

  @override
  Widget build(BuildContext context) {
    final g = Gn.of(context);
    final tracker = AppScope.of(context).tracker;
    final stack = IndexedStack(
      index: _tab,
      children: const [HomeScreen(), RecordsScreen(), MapScreen(), ProjectsScreen()],
    );
    // Пока пишется трек — сверху полоса записи; отступ под строку состояния берёт она
    final pages = ListenableBuilder(
      listenable: tracker,
      child: stack,
      builder: (context, child) => Column(children: [
        const TrackingBanner(),
        Expanded(child: MediaQuery.removePadding(context: context, removeTop: tracker.active, child: child!)),
      ]),
    );
    // Планшет (макеты Tab*): боковая полоса вместо нижней панели
    if (isWide(context)) {
      return Scaffold(
        body: Row(children: [
          _SideRail(tab: _tab, onTab: _go),
          VerticalDivider(width: 1, color: g.bd),
          Expanded(child: pages),
        ]),
      );
    }
    return Scaffold(
      body: pages,
      bottomNavigationBar: Container(
        decoration: BoxDecoration(color: g.sf, border: Border(top: BorderSide(color: g.bd))),
        padding: EdgeInsets.only(top: 6, bottom: MediaQuery.paddingOf(context).bottom + 4),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.spaceAround,
          children: [
            _TabButton(icon: Icons.home_outlined, label: t('Главная'), on: _tab == 0, onTap: () => _go(0)),
            _TabButton(icon: Icons.format_list_bulleted, label: t('Записи'), on: _tab == 1, onTap: () => _go(1)),
            Material(
              color: g.ac,
              borderRadius: BorderRadius.circular(18),
              child: InkWell(
                borderRadius: BorderRadius.circular(18),
                onTap: () => openNewRecord(context),
                child: const SizedBox(width: 56, height: 56, child: Icon(Icons.add, color: Colors.white, size: 28)),
              ),
            ),
            _TabButton(icon: Icons.map_outlined, label: t('Карта'), on: _tab == 2, onTap: () => _go(2)),
            _TabButton(icon: Icons.folder_outlined, label: t('Проекты'), on: _tab == 3, onTap: () => _go(3)),
          ],
        ),
      ),
    );
  }
}

/// Боковая полоса планшета: знак, «+», разделы, внизу — состояние сети и профиль
class _SideRail extends StatelessWidget {
  const _SideRail({required this.tab, required this.onTab});
  final int tab;
  final ValueChanged<int> onTab;

  @override
  Widget build(BuildContext context) {
    final g = Gn.of(context);
    final sync = AppScope.of(context).sync;
    Widget item(int i, IconData icon, String label) {
      final on = tab == i;
      return Padding(
        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 3),
        child: Material(
          color: on ? g.acs : Colors.transparent,
          borderRadius: BorderRadius.circular(12),
          child: InkWell(
            borderRadius: BorderRadius.circular(12),
            onTap: () => onTab(i),
            child: SizedBox(
              height: 58,
              child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                Icon(icon, size: 22, color: on ? g.act : g.tx),
                const SizedBox(height: 3),
                Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: on ? g.act : g.tx)),
              ]),
            ),
          ),
        ),
      );
    }

    return Container(
      width: 84,
      color: g.sf,
      child: SafeArea(
        right: false,
        child: Column(children: [
          const SizedBox(height: 12),
          const GnLogo(size: 40),
          const SizedBox(height: 14),
          Material(
            color: g.ac,
            borderRadius: BorderRadius.circular(16),
            child: InkWell(
              borderRadius: BorderRadius.circular(16),
              onTap: () => openNewRecord(context),
              child: const SizedBox(width: 56, height: 56, child: Icon(Icons.add, color: Colors.white, size: 28)),
            ),
          ),
          const SizedBox(height: 14),
          item(0, Icons.home_outlined, t('Главная')),
          item(1, Icons.format_list_bulleted, t('Записи')),
          item(2, Icons.map_outlined, t('Карта')),
          item(3, Icons.folder_outlined, t('Проекты')),
          const Spacer(),
          ListenableBuilder(
            listenable: sync,
            builder: (context, _) {
              final (icon, bg, fg) = switch (sync.state) {
                SyncState.offline => (Icons.cloud_off_outlined, g.wns, g.wn),
                SyncState.error => (Icons.sync_problem, g.dgs, g.dg),
                SyncState.syncing => (Icons.sync, g.acs, g.act),
                SyncState.idle => sync.pending > 0 ? (Icons.cloud_upload_outlined, g.wns, g.wn) : (Icons.cloud_done_outlined, g.acs, g.act),
              };
              final button = IconButton(
                onPressed: sync.run,
                style: IconButton.styleFrom(backgroundColor: bg),
                icon: Icon(icon, color: fg, size: 20),
              );
              return sync.pending > 0 ? Badge(label: Text('${sync.pending}'), child: button) : button;
            },
          ),
          const SizedBox(height: 10),
          const ProfileButton(),
          const SizedBox(height: 14),
        ]),
      ),
    );
  }
}

class _TabButton extends StatelessWidget {
  const _TabButton({required this.icon, required this.label, required this.on, required this.onTap});
  final IconData icon;
  final String label;
  final bool on;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final g = Gn.of(context);
    final c = on ? g.act : g.mu;
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(12),
      child: SizedBox(
        width: 66,
        height: 52,
        child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
          Icon(icon, color: c, size: 22),
          const SizedBox(height: 3),
          Text(label, style: TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: c)),
        ]),
      ),
    );
  }
}

/// Шапка экранов верхнего уровня: крупный заголовок, действия, кружок профиля
class TopHeader extends StatelessWidget {
  const TopHeader({super.key, required this.title, this.leading, this.actions = const []});
  final String title;
  final Widget? leading;
  final List<Widget> actions;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 8, 10, 6),
      child: SizedBox(
        height: 46,
        child: Row(children: [
          if (leading != null) ...[leading!, const SizedBox(width: 10)],
          Expanded(
            child: Text(title, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w700, letterSpacing: -.2)),
          ),
          ...actions,
          if (!isWide(context)) ...[const SizedBox(width: 4), const ProfileButton()],
        ]),
      ),
    );
  }
}

class ProfileButton extends StatelessWidget {
  const ProfileButton({super.key});

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    return GestureDetector(
      onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const SettingsScreen())),
      child: Initials((app.name?.isNotEmpty ?? false) ? app.name! : (app.email ?? '?'), size: 38, color: Gn.of(context).ac),
    );
  }
}

/// Полоса «Офлайн · 3 записи ждут отправки · Повторить» (MobHome)
class NetBanner extends StatelessWidget {
  const NetBanner({super.key});

  static String records(int n) => plural(n, 'запись', 'записи', 'записей');

  @override
  Widget build(BuildContext context) {
    final sync = AppScope.of(context).sync;
    final g = Gn.of(context);
    return ListenableBuilder(
      listenable: sync,
      builder: (context, _) {
        final offline = sync.state == SyncState.offline;
        final error = sync.state == SyncState.error;
        if (!offline && !error && sync.pending == 0) return const SizedBox.shrink();
        final syncing = sync.state == SyncState.syncing;
        final one = sync.pending % 10 == 1 && sync.pending % 100 != 11;
        final waiting = sync.pending > 0 ? t(one ? '{n} ждёт отправки' : '{n} ждут отправки', {'n': records(sync.pending)}) : '';
        final text = error
            ? (sync.lastError ?? t('Ошибка синхронизации'))
            : offline
                ? [t('Офлайн'), if (waiting.isNotEmpty) waiting].join(' · ')
                : syncing
                    ? t('Отправляем · {x}', {'x': waiting})
                    : waiting[0].toUpperCase() + waiting.substring(1);
        final (bg, fg) = error ? (g.dgs, g.dg) : (g.wns, g.wn);
        return Container(
          margin: const EdgeInsets.fromLTRB(16, 0, 16, 8),
          padding: const EdgeInsets.fromLTRB(12, 4, 4, 4),
          decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(12)),
          child: Row(children: [
            Icon(offline ? Icons.cloud_off_outlined : error ? Icons.sync_problem : Icons.cloud_upload_outlined, size: 18, color: fg),
            const SizedBox(width: 8),
            Expanded(child: Text(text, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: fg))),
            if (syncing)
              const Padding(padding: EdgeInsets.all(12), child: SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)))
            else
              TextButton(
                style: TextButton.styleFrom(foregroundColor: fg, textStyle: Theme.of(context).textTheme.labelLarge!.copyWith(fontSize: 13, fontWeight: FontWeight.w600)),
                onPressed: sync.run,
                child: Text(t('Повторить')),
              ),
          ]),
        );
      },
    );
  }
}

/// Полоса «Идёт запись трека» над всеми разделами: сколько пройдено, переход к маршруту
class TrackingBanner extends StatelessWidget {
  const TrackingBanner({super.key});

  @override
  Widget build(BuildContext context) {
    final tr = AppScope.of(context).tracker;
    return ListenableBuilder(
      listenable: tr,
      builder: (context, _) {
        if (!tr.active) return const SizedBox.shrink();
        final g = Gn.of(context);
        return Material(
          color: tr.paused ? g.wns : g.dgs,
          child: InkWell(
            onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => RecordViewScreen(ws: tr.ws!, id: tr.id!))),
            child: SafeArea(
              bottom: false,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 8, 8, 8),
                child: Row(children: [
                  Icon(tr.paused ? Icons.pause_circle_outline : Icons.fiber_manual_record, size: 16, color: tr.paused ? g.wn : g.dg),
                  const SizedBox(width: 8),
                  ElapsedClock(style: monoStyle.copyWith(fontSize: 13, fontWeight: FontWeight.w700, color: g.tx)),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      [tr.paused ? t('Трек на паузе') : t('Идёт запись трека'), if (tr.label != null) tr.label!, distanceText(tr.lengthM)].join(' · '),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
                    ),
                  ),
                  TextButton(
                    onPressed: () async {
                      final route = await AppScope.of(context).db.get('record', tr.ws!, tr.id!);
                      if (route != null && context.mounted) openNewRecord(context, route: route);
                    },
                    child: Text(t('+ Точка')),
                  ),
                ]),
              ),
            ),
          ),
        );
      },
    );
  }
}
