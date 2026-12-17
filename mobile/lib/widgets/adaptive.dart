import 'package:material_ui/material_ui.dart';

/// Планшетная раскладка (макеты Tab*, 1024 × 768): от 720 точек по ширине —
/// боковая навигация, список и карточка рядом, формы в две колонки.
bool isWide(BuildContext context) => MediaQuery.sizeOf(context).width >= 720;
