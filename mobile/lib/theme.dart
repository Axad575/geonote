import 'package:material_ui/material_ui.dart';

/// Цвета из макетов «Мобильное приложение» (классы .L / .D в канвасе)
@immutable
class Gn extends ThemeExtension<Gn> {
  const Gn({
    required this.bg,
    required this.sf,
    required this.bd,
    required this.dv,
    required this.tx,
    required this.mu,
    required this.ac,
    required this.act,
    required this.acs,
    required this.ln,
    required this.dg,
    required this.dgs,
    required this.wn,
    required this.wns,
    required this.st,
    required this.map,
    required this.mapl,
  });

  final Color bg, sf, bd, dv, tx, mu, ac, act, acs, ln, dg, dgs, wn, wns, st, map, mapl;

  static const light = Gn(
    bg: Color(0xFFF6F8FA),
    sf: Color(0xFFFFFFFF),
    bd: Color(0xFFD0D7DE),
    dv: Color(0xFFEAEEF2),
    tx: Color(0xFF1F2328),
    mu: Color(0xFF57606A),
    ac: Color(0xFF166534),
    act: Color(0xFF166534),
    acs: Color(0xFFE3F1E6),
    ln: Color(0xFF0969DA),
    dg: Color(0xFFB42318),
    dgs: Color(0xFFFDECEA),
    wn: Color(0xFF9A6700),
    wns: Color(0xFFFFF8C5),
    st: Color(0xFFE6EAEF),
    map: Color(0xFFEEF1E8),
    mapl: Color(0xFFC3CDB9),
  );

  static const dark = Gn(
    bg: Color(0xFF0D1117),
    sf: Color(0xFF161B22),
    bd: Color(0xFF30363D),
    dv: Color(0xFF21262D),
    tx: Color(0xFFE6EDF3),
    mu: Color(0xFF8B949E),
    ac: Color(0xFF1A7F37),
    act: Color(0xFF3FB950),
    acs: Color(0xFF12301D),
    ln: Color(0xFF4493F8),
    dg: Color(0xFFF85149),
    dgs: Color(0xFF2D1214),
    wn: Color(0xFFD29922),
    wns: Color(0xFF2E2512),
    st: Color(0xFF21262D),
    map: Color(0xFF141B16),
    mapl: Color(0xFF2A3A2D),
  );

  static Gn of(BuildContext context) => Theme.of(context).extension<Gn>()!;

  @override
  Gn copyWith() => this;

  @override
  Gn lerp(Gn? other, double t) => t < .5 ? this : (other ?? this);
}

/// Цвета типов записей — как точки на карте сайта (lib/geo.js TYPE_COLORS)
const typeColors = <String, Color>{
  'outcrop': Color(0xFF1E9650),
  'attitude': Color(0xFF2F6FDB),
  'sample': Color(0xFFD97706),
  'well': Color(0xFF8250DF),
  'route': Color(0xFFCF222E),
};

Color typeColor(String? type) => typeColors[type] ?? typeColors['outcrop']!;

IconData typeIcon(String? type) => switch (type) {
      'attitude' => Icons.explore_outlined,
      'sample' => Icons.colorize_outlined,
      'well' => Icons.vertical_align_bottom,
      'route' => Icons.route_outlined,
      _ => Icons.layers_outlined,
    };

/// Цвета пород на полосе долей (по порядку)
const rockColors = [
  Color(0xFFC9A54A),
  Color(0xFF8FA3B8),
  Color(0xFFB07A5A),
  Color(0xFF7FA37A),
  Color(0xFF9C86B8),
  Color(0xFFC98A8A),
];

const monoStyle = TextStyle(fontFamily: 'monospace', fontFeatures: [FontFeature.tabularFigures()], letterSpacing: 0);

ThemeData buildTheme(Brightness brightness) {
  final g = brightness == Brightness.dark ? Gn.dark : Gn.light;
  final scheme = ColorScheme.fromSeed(
    seedColor: g.ac,
    brightness: brightness,
    primary: g.ac,
    onPrimary: Colors.white,
    surface: g.sf,
    onSurface: g.tx,
    error: g.dg,
    outline: g.bd,
    outlineVariant: g.dv,
  );
  final radius12 = BorderRadius.circular(12);
  final text = Typography.material2021(platform: TargetPlatform.android).black.apply(bodyColor: g.tx, displayColor: g.tx);
  // Стиль надписей на кнопках — от шрифта темы (а не голый TextStyle без семейства)
  final buttonText = text.labelLarge!.copyWith(fontSize: 15, fontWeight: FontWeight.w600, letterSpacing: 0);
  return ThemeData(
    useMaterial3: true,
    brightness: brightness,
    colorScheme: scheme,
    scaffoldBackgroundColor: g.bg,
    extensions: [g],
    appBarTheme: AppBarTheme(
      backgroundColor: g.bg,
      foregroundColor: g.tx,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      scrolledUnderElevation: 0,
      titleTextStyle: text.titleLarge!.copyWith(color: g.tx, fontSize: 18, fontWeight: FontWeight.w700),
    ),
    dividerTheme: DividerThemeData(color: g.dv, thickness: 1, space: 1),
    textTheme: text.copyWith(bodyMedium: text.bodyMedium!.copyWith(fontSize: 15, height: 1.4)),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: g.sf,
      isDense: true,
      contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
      border: OutlineInputBorder(borderRadius: radius12, borderSide: BorderSide(color: g.bd)),
      enabledBorder: OutlineInputBorder(borderRadius: radius12, borderSide: BorderSide(color: g.bd)),
      focusedBorder: OutlineInputBorder(borderRadius: radius12, borderSide: BorderSide(color: g.ac, width: 1.5)),
      labelStyle: TextStyle(color: g.mu),
      hintStyle: TextStyle(color: g.mu),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: g.ac,
        foregroundColor: Colors.white,
        minimumSize: const Size(44, 48),
        shape: RoundedRectangleBorder(borderRadius: radius12),
        textStyle: buttonText,
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: g.tx,
        backgroundColor: g.sf,
        side: BorderSide(color: g.bd),
        minimumSize: const Size(44, 48),
        shape: RoundedRectangleBorder(borderRadius: radius12),
        textStyle: buttonText,
      ),
    ),
    textButtonTheme: TextButtonThemeData(style: TextButton.styleFrom(foregroundColor: g.ln, textStyle: buttonText)),
    snackBarTheme: const SnackBarThemeData(behavior: SnackBarBehavior.floating),
    bottomSheetTheme: BottomSheetThemeData(backgroundColor: g.sf, surfaceTintColor: Colors.transparent, showDragHandle: true),
    dialogTheme: DialogThemeData(backgroundColor: g.sf, surfaceTintColor: Colors.transparent),
    popupMenuTheme: PopupMenuThemeData(color: g.sf, surfaceTintColor: Colors.transparent),
  );
}
