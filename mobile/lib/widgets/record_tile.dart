import 'package:material_ui/material_ui.dart';
import '../i18n.dart';

import '../config.dart';
import '../local_db.dart';
import '../model.dart';
import '../screens/record_view_screen.dart';
import '../theme.dart';
import 'ui.dart';

/// Строка записи (MobRecords): значок типа, «GN-0143 · Обнажение», время, сводка, проект и метки
class RecordTile extends StatelessWidget {
  const RecordTile({super.key, required this.record, required this.projects, this.compact = false, this.showDay = false, this.first = false, this.selected = false, this.onTap});
  final Obj record;
  final List<Obj> projects;
  final bool compact;
  final bool showDay;
  final bool first;
  final bool selected; // планшет: открыта справа
  final VoidCallback? onTap; // планшет: открыть справа вместо нового экрана

  @override
  Widget build(BuildContext context) {
    final g = Gn.of(context);
    final d = record.data;
    final date = recordDate(d);
    final project = projects.where((p) => p.ws == record.ws && p.id == d['project']).firstOrNull;
    final line = recordLine(d);
    final pills = <Widget>[
      if (record.conflict != null) Pill(t('конфликт'), tone: PillTone.danger, icon: Icons.warning_amber_rounded),
      if (record.error != null) Pill(t('не принята'), tone: PillTone.danger),
      if (record.pending && record.conflict == null) Pill(t('в очереди'), tone: PillTone.warn, icon: Icons.schedule),
      if (d['draft'] == true && !compact) Pill(t('черновик')),
    ];
    return ListRow(
      first: first,
      color: selected ? g.acs : null,
      onTap: onTap ?? () => Navigator.push(context, MaterialPageRoute(builder: (_) => RecordViewScreen(ws: record.ws, id: record.id))),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Padding(padding: const EdgeInsets.only(top: 2), child: TypeBadge(d['type'] as String?)),
        const SizedBox(width: 12),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              Expanded(
                child: Text(
                  '${record.id} · ${typeShort(d['type'])}',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15),
                ),
              ),
              if (date != null)
                Text(showDay ? fmtDate(date) : fmtTime(date), style: TextStyle(fontSize: 12, color: g.mu, fontFeatures: const [FontFeature.tabularFigures()])),
            ]),
            if (line.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 1),
                child: Text(line, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13)),
              ),
            if (!compact || pills.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Wrap(spacing: 6, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: [
                  if (!compact && project != null) Text(projectTitle(project), style: TextStyle(fontSize: 12, color: g.mu)),
                  ...pills,
                ]),
              ),
          ]),
        ),
      ]),
    );
  }
}
