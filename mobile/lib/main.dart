import 'package:material_ui/material_ui.dart';
import 'package:path/path.dart' as p;
import 'package:sqflite/sqflite.dart';

import 'api.dart';
import 'i18n.dart';
import 'app_state.dart';
import 'local_db.dart';
import 'package:flutter_localizations/flutter_localizations.dart' show GlobalWidgetsLocalizations;

import 'screens/login_screen.dart';
import 'screens/shell.dart';
import 'theme.dart';
import 'widgets/gn_map.dart';
import 'widgets/logo.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final db = await LocalDb.open(p.join(await getDatabasesPath(), 'geonote.db'));
  try {
    await TileCache.init();
  } catch (_) {} // без кэша карта всё равно работает, просто не офлайн
  final app = AppState(db, Api());
  await app.init();
  runApp(GeoNoteApp(app: app));
}

/// Доступ к AppState из любого экрана: AppScope.of(context)
class AppScope extends InheritedNotifier<AppState> {
  const AppScope({super.key, required AppState app, required super.child}) : super(notifier: app);

  static AppState of(BuildContext context) => context.dependOnInheritedWidgetOfExactType<AppScope>()!.notifier!;
}

class GeoNoteApp extends StatefulWidget {
  const GeoNoteApp({super.key, required this.app});
  final AppState app;

  @override
  State<GeoNoteApp> createState() => _GeoNoteAppState();
}

class _GeoNoteAppState extends State<GeoNoteApp> with WidgetsBindingObserver {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) widget.app.resumed();
  }

  @override
  Widget build(BuildContext context) {
    return AppScope(
      app: widget.app,
      child: ListenableBuilder(
        listenable: widget.app,
        builder: (context, _) => MaterialApp(
          title: 'Geo-Note',
          debugShowCheckedModeBanner: false,
          theme: buildTheme(Brightness.light),
          darkTheme: buildTheme(Brightness.dark),
          themeMode: widget.app.themeMode,
          locale: Locale(L.lang.name),
          supportedLocales: const [Locale('ru'), Locale('uz'), Locale('en')],
          localizationsDelegates: const [GlobalMaterialLocalizations.delegate, GlobalWidgetsLocalizations.delegate],
          home: widget.app.signedIn ? const Shell() : const LoginScreen(),
          builder: (context, child) => SplashFade(child: child!),
        ),
      ),
    );
  }
}

/// Стартовый экран как у Telegram: только логотип на фоне приложения.
/// Системный экран Android (res/values*/styles.xml, launch_background) показывает тот же
/// логотип, пока открывается база; здесь он плавно исчезает над первым кадром приложения.
class SplashFade extends StatefulWidget {
  const SplashFade({super.key, required this.child});
  final Widget child;

  /// Показ один раз за запуск (смена темы и языка пересобирает MaterialApp)
  static bool shown = false;

  @override
  State<SplashFade> createState() => _SplashFadeState();
}

class _SplashFadeState extends State<SplashFade> {
  bool _visible = !SplashFade.shown;
  bool _gone = SplashFade.shown;

  @override
  void initState() {
    super.initState();
    SplashFade.shown = true;
    if (!_gone) {
      // Первый кадр приложения уже под заставкой — убираем её
      WidgetsBinding.instance.addPostFrameCallback((_) {
        Future.delayed(const Duration(milliseconds: 250), () {
          if (mounted) setState(() => _visible = false);
        });
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_gone) return widget.child;
    final dark = Theme.of(context).brightness == Brightness.dark;
    return Stack(children: [
      widget.child,
      Positioned.fill(
        child: IgnorePointer(
          child: AnimatedOpacity(
            opacity: _visible ? 1 : 0,
            duration: const Duration(milliseconds: 320),
            curve: Curves.easeOut,
            onEnd: () => setState(() => _gone = true),
            child: ColoredBox(
              color: dark ? const Color(0xFF0D1117) : const Color(0xFFF6F8FA),
              child: const Center(child: GnLogo(size: 112)),
            ),
          ),
        ),
      ),
    ]);
  }
}
