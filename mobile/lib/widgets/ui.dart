import 'package:material_ui/material_ui.dart';

import '../theme.dart';

/// Карточка макета: белая, рамка, радиус 14
class GnCard extends StatelessWidget {
  const GnCard({super.key, required this.child, this.padding = const EdgeInsets.all(14), this.onTap, this.color});
  final Widget child;
  final EdgeInsetsGeometry padding;
  final VoidCallback? onTap;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final g = Gn.of(context);
    final body = Padding(padding: padding, child: child);
    return Material(
      color: color ?? g.sf,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14), side: BorderSide(color: g.bd)),
      clipBehavior: Clip.antiAlias,
      child: onTap == null ? body : InkWell(onTap: onTap, child: body),
    );
  }
}

/// Заголовок раздела: мелкие прописные, приглушённый цвет («ЧЕРНОВИКИ · 2»)
class H2 extends StatelessWidget {
  const H2(this.text, {super.key, this.trailing});
  final String text;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    final g = Gn.of(context);
    final t = Text(text.toUpperCase(),
        style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: g.mu, letterSpacing: .6));
    if (trailing == null) return t;
    return Row(children: [Expanded(child: t), trailing!]);
  }
}

enum PillTone { ok, warn, danger, neutral }

/// Метка-«таблетка»: «в очереди», «вне района», «конфликт»
class Pill extends StatelessWidget {
  const Pill(this.text, {super.key, this.tone = PillTone.neutral, this.icon});
  final String text;
  final PillTone tone;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final g = Gn.of(context);
    final (bg, fg) = switch (tone) {
      PillTone.ok => (g.acs, g.act),
      PillTone.warn => (g.wns, g.wn),
      PillTone.danger => (g.dgs, g.dg),
      PillTone.neutral => (g.dv, g.mu),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(99)),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        if (icon != null) ...[Icon(icon, size: 13, color: fg), const SizedBox(width: 4)],
        Text(text, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: fg)),
      ]),
    );
  }
}

/// Цветной квадрат с иконкой типа записи
class TypeBadge extends StatelessWidget {
  const TypeBadge(this.type, {super.key, this.size = 38});
  final String? type;
  final double size;

  @override
  Widget build(BuildContext context) => Container(
        width: size,
        height: size,
        decoration: BoxDecoration(color: typeColor(type), borderRadius: BorderRadius.circular(size * .29)),
        child: Icon(typeIcon(type), color: Colors.white, size: size * .5),
      );
}

/// Кружок с инициалами
class Initials extends StatelessWidget {
  const Initials(this.name, {super.key, this.size = 36, this.color});
  final String name;
  final double size;
  final Color? color;

  static String of(String name) {
    final parts = name.trim().split(RegExp(r'[\s@._-]+')).where((s) => s.isNotEmpty).toList();
    if (parts.isEmpty) return '?';
    if (parts.length == 1) return parts.first.characters.take(2).toString().toUpperCase();
    return (parts[0].characters.first + parts[1].characters.first).toUpperCase();
  }

  static const _palette = [Color(0xFF1E9650), Color(0xFF2F6FDB), Color(0xFFD97706), Color(0xFF8250DF), Color(0xFFBF3989)];

  @override
  Widget build(BuildContext context) => Container(
        width: size,
        height: size,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          color: color ?? _palette[name.hashCode.abs() % _palette.length],
          shape: BoxShape.circle,
          border: Border.all(color: Gn.of(context).sf, width: 2),
        ),
        child: Text(of(name), style: TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: size * .36)),
      );
}

/// Сегментный переключатель («Список · Черновики», «Активные · Архив»)
class Segmented extends StatelessWidget {
  const Segmented({super.key, required this.items, required this.index, required this.onChanged});
  final List<String> items;
  final int index;
  final ValueChanged<int> onChanged;

  @override
  Widget build(BuildContext context) {
    final g = Gn.of(context);
    return Container(
      padding: const EdgeInsets.all(3),
      decoration: BoxDecoration(color: g.dv, borderRadius: BorderRadius.circular(12)),
      child: Row(children: [
        for (var i = 0; i < items.length; i++)
          Expanded(
            child: GestureDetector(
              onTap: () => onChanged(i),
              child: AnimatedContainer(
                duration: const Duration(milliseconds: 150),
                height: 38,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: i == index ? g.sf : Colors.transparent,
                  borderRadius: BorderRadius.circular(9),
                  boxShadow: i == index ? [BoxShadow(color: Colors.black.withValues(alpha: .08), blurRadius: 6, offset: const Offset(0, 1))] : null,
                ),
                child: Text(items[i],
                    style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: i == index ? g.tx : g.mu)),
              ),
            ),
          ),
      ]),
    );
  }
}

/// Чип-фильтр: обычный или выбранный (тёмный)
class GnChip extends StatelessWidget {
  const GnChip({super.key, required this.label, this.on = false, this.onTap, this.dot, this.icon, this.trailing, this.expand = false});
  /// Растянуть на всю ширину ячейки (сетка типов на главной), содержимое — по центру
  final bool expand;
  final String label;
  final bool on;
  final VoidCallback? onTap;
  final Color? dot;
  final IconData? icon;
  final IconData? trailing;

  @override
  Widget build(BuildContext context) {
    final g = Gn.of(context);
    final fg = on ? g.bg : g.tx;
    return Material(
      color: on ? g.tx : g.sf,
      shape: StadiumBorder(side: BorderSide(color: on ? g.tx : g.bd)),
      child: InkWell(
        customBorder: const StadiumBorder(),
        onTap: onTap,
        child: Container(
          height: expand ? 40 : 36,
          padding: EdgeInsets.symmetric(horizontal: expand ? 6 : 12),
          child: Row(mainAxisSize: expand ? MainAxisSize.max : MainAxisSize.min, mainAxisAlignment: MainAxisAlignment.center, children: [
            if (dot != null) ...[
              Container(width: 10, height: 10, decoration: BoxDecoration(color: dot, shape: BoxShape.circle)),
              const SizedBox(width: 6),
            ],
            if (icon != null) ...[Icon(icon, size: 16, color: fg), const SizedBox(width: 6)],
            Flexible(
              child: Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 14, color: fg, fontWeight: on ? FontWeight.w600 : FontWeight.w400)),
            ),
            if (trailing != null) ...[const SizedBox(width: 4), Icon(trailing, size: 16, color: fg)],
          ]),
        ),
      ),
    );
  }
}

/// Нижняя панель с кнопками действия (над системной полосой)
class BottomBar extends StatelessWidget {
  const BottomBar({super.key, required this.children});
  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    final g = Gn.of(context);
    return Container(
      decoration: BoxDecoration(color: g.sf, border: Border(top: BorderSide(color: g.bd))),
      padding: EdgeInsets.fromLTRB(16, 12, 16, 12 + MediaQuery.paddingOf(context).bottom),
      child: Row(children: [
        for (var i = 0; i < children.length; i++) ...[if (i > 0) const SizedBox(width: 10), children[i]],
      ]),
    );
  }
}

/// Строка списка внутри карточки, с разделителем сверху
class ListRow extends StatelessWidget {
  const ListRow({super.key, required this.child, this.onTap, this.first = false, this.color});
  final Widget child;
  final VoidCallback? onTap;
  final bool first;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final g = Gn.of(context);
    return InkWell(
      onTap: onTap,
      child: Container(
        constraints: const BoxConstraints(minHeight: 56),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
        decoration: BoxDecoration(color: color, border: first ? null : Border(top: BorderSide(color: g.dv))),
        child: child,
      ),
    );
  }
}

/// Пустое состояние
class EmptyState extends StatelessWidget {
  const EmptyState({super.key, required this.icon, required this.text});
  final IconData icon;
  final String text;

  @override
  Widget build(BuildContext context) {
    final g = Gn.of(context);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 48, horizontal: 24),
      child: Column(children: [
        Icon(icon, size: 44, color: g.mu),
        const SizedBox(height: 12),
        Text(text, textAlign: TextAlign.center, style: TextStyle(color: g.mu)),
      ]),
    );
  }
}
