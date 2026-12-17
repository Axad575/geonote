import 'dart:ui' as ui;

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../i18n.dart';
import '../model.dart';
import '../sketch.dart';
import '../theme.dart';
import '../widgets/adaptive.dart';
import '../widgets/ui.dart';

/// Результат редактора: документ и описание зарисовки
class SketchResult {
  SketchResult(this.doc, this.kind, this.title);
  final Map<String, dynamic> doc;
  final String kind;
  final String title;
}

enum _Tool { pen, line, arrow, text, eraser, calib, north, sample, attitude }

/// Редактор зарисовки (макет MobSketch). Формат — как на сайте (lib/sketch.js).
class SketchScreen extends StatefulWidget {
  const SketchScreen({
    super.key,
    required this.doc,
    required this.recordId,
    this.photo,
    this.kind = 'outcrop',
    this.title = '',
    this.measurements = const [],
    this.samples = const [],
  });

  final Map<String, dynamic> doc;
  final String recordId;
  final ui.Image? photo; // подложка-фото
  final String kind;
  final String title;
  final List<Map<String, dynamic>> measurements;
  final List<Map<String, dynamic>> samples;

  @override
  State<SketchScreen> createState() => _SketchScreenState();
}

class _SketchScreenState extends State<SketchScreen> {
  late Map<String, dynamic> _doc;
  late List<Map<String, dynamic>> _shapes;
  final _undo = <List<Map<String, dynamic>>>[];
  final _redo = <List<Map<String, dynamic>>>[];
  _Tool _tool = _Tool.pen;
  String _color = sketchColors.first;
  int _width = 4;
  Map<String, dynamic>? _draft; // фигура, которую рисуют пальцем
  late String _kind = widget.kind;
  late String _title = widget.title;
  bool _changed = false;

  double get _w => (_doc['w'] as num).toDouble();
  double get _h => (_doc['h'] as num).toDouble();

  @override
  void initState() {
    super.initState();
    _doc = Map<String, dynamic>.from(widget.doc);
    _shapes = ((_doc['shapes'] as List?) ?? []).map((s) => Map<String, dynamic>.from(s as Map)).toList();
  }

  void _commit(List<Map<String, dynamic>> next) {
    setState(() {
      _undo.add(_shapes);
      _redo.clear();
      _shapes = next;
      _changed = true;
    });
  }

  void _add(Map<String, dynamic> s) => _commit([..._shapes, {'id': sketchUid(), 'c': _color, 'w': _width, ...s}]);

  List<double> _xy(Offset p) => [(p.dx * 10).round() / 10, (p.dy * 10).round() / 10];

  // ---------- Жесты ----------

  void _panStart(Offset p) {
    switch (_tool) {
      case _Tool.pen:
        _draft = {'t': 'pen', 'pts': [[..._xy(p), 0.5]]};
      case _Tool.line || _Tool.arrow || _Tool.calib:
        _draft = {'t': _tool == _Tool.calib ? 'calib' : _tool.name, 'a': _xy(p), 'b': _xy(p)};
      case _Tool.eraser:
        _erase(p);
      default:
        return;
    }
    if (_draft != null) setState(() => _draft = {'id': 'draft', 'c': _color, 'w': _width, ..._draft!});
  }

  void _panUpdate(Offset p) {
    if (_tool == _Tool.eraser) {
      _erase(p);
      return;
    }
    final d = _draft;
    if (d == null) return;
    setState(() {
      if (d['t'] == 'pen') {
        (d['pts'] as List).add([..._xy(p), 0.5]);
      } else {
        d['b'] = _xy(p);
      }
    });
  }

  Future<void> _panEnd() async {
    final d = _draft;
    if (d == null) return;
    setState(() => _draft = null);
    if (d['t'] == 'calib') {
      await _calibrate(d);
      return;
    }
    if (d['t'] != 'pen' && (Offset((d['a'] as List)[0], (d['a'] as List)[1]) - Offset((d['b'] as List)[0], (d['b'] as List)[1])).distance < 4) return;
    _add(Map<String, dynamic>.from(d)..remove('id'));
  }

  Future<void> _tap(Offset p) async {
    switch (_tool) {
      case _Tool.pen:
        _add({'t': 'pen', 'pts': [[..._xy(p), 0.5]]});
      case _Tool.text:
        final text = await _askText(t('Текст'), '');
        if (text != null && text.trim().isNotEmpty) _add({'t': 'text', 'x': _xy(p)[0], 'y': _xy(p)[1], 'text': text.trim(), 'size': textSize(_width)});
      case _Tool.eraser:
        _erase(p);
      case _Tool.north:
        final rot = await _askRotation(0);
        if (rot == null) return;
        // Стрелка севера на листе одна — новая заменяет прежнюю
        _commit([..._shapes.where((s) => s['t'] != 'north'), {'id': sketchUid(), 'c': _color, 'w': _width, 't': 'north', 'x': _xy(p)[0], 'y': _xy(p)[1], 'rot': rot}]);
      case _Tool.sample:
        final label = await _askSample();
        if (label != null && label.trim().isNotEmpty) _add({'t': 'sample', 'x': _xy(p)[0], 'y': _xy(p)[1], 'label': label.trim()});
      case _Tool.attitude:
        final m = await _askMeasurement();
        if (m != null) _add({'t': 'attitude', 'x': _xy(p)[0], 'y': _xy(p)[1], 'm': m['id'], 'el': m['el'], 'az': m['az'], 'dip': m['dip']});
      default:
        return;
    }
  }

  void _erase(Offset p) {
    final upm = unitsPerMeter(calibOf(_shapes));
    final hit = _shapes.lastWhere((s) => hitShape(s, p, 24, upm: upm, sheetW: _w), orElse: () => const {});
    if (hit.isEmpty) return;
    _commit(_shapes.where((s) => !identical(s, hit)).toList());
  }

  // ---------- Диалоги ----------

  Future<String?> _askText(String title, String value, {TextInputType? keyboard, String? hint}) {
    final c = TextEditingController(text: value);
    return showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(title),
        content: TextField(controller: c, autofocus: true, keyboardType: keyboard, maxLines: keyboard == null ? 4 : 1, minLines: 1, decoration: InputDecoration(hintText: hint)),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: Text(t('Отмена'))),
          FilledButton(onPressed: () => Navigator.pop(ctx, c.text), child: Text(t('Готово'))),
        ],
      ),
    );
  }

  /// Масштаб: отрезок вдоль предмета известной длины → сколько это метров
  Future<void> _calibrate(Map<String, dynamic> d) async {
    final v = await _askText(t('Длина отрезка, м'), '', keyboard: const TextInputType.numberWithOptions(decimal: true), hint: t('Например, 2 — молоток рядом с обнажением ≈ 0,3'));
    final m = double.tryParse((v ?? '').trim().replaceAll(',', '.'));
    if (m == null || m <= 0) return;
    final calib = {...d, 'id': sketchUid(), 'm': m}..remove('c');
    final hasBar = _shapes.any((s) => s['t'] == 'scalebar');
    _commit([
      ..._shapes.where((s) => s['t'] != 'calib'),
      {...calib, 'c': '#0969da', 'w': 2},
      if (!hasBar) {'id': sketchUid(), 't': 'scalebar', 'x': 60.0, 'y': _h - 70, 'u': unitLabels(), 'c': '#1f2328', 'w': 2},
    ]);
  }

  Future<double?> _askRotation(double initial) {
    var rot = initial;
    return showDialog<double>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, set) => AlertDialog(
          title: Text(t('Стрелка севера')),
          content: Column(mainAxisSize: MainAxisSize.min, children: [
            Text(t('Поворот: {x}°', {'x': rot.round()}), style: const TextStyle(fontWeight: FontWeight.w600)),
            Slider(value: rot, min: 0, max: 359, divisions: 359, onChanged: (v) => set(() => rot = v)),
            Text(t('Буква «N» — международное обозначение, на любом языке'), style: TextStyle(fontSize: 12, color: Gn.of(ctx).mu)),
          ]),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx), child: Text(t('Отмена'))),
            FilledButton(onPressed: () => Navigator.pop(ctx, rot.roundToDouble()), child: Text(t('Готово'))),
          ],
        ),
      ),
    );
  }

  Future<String?> _askSample() async {
    final ids = widget.samples.map((s) => '${s['id'] ?? ''}').where((s) => s.isNotEmpty).toList();
    if (ids.isEmpty) return _askText(t('Номер образца'), '');
    return showModalBottomSheet<String>(
      context: context,
      builder: (c) => SafeArea(
        child: ListView(shrinkWrap: true, children: [
          Padding(padding: const EdgeInsets.fromLTRB(20, 0, 20, 8), child: Text(t('Образец'), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700))),
          for (final id in ids) ListTile(leading: const Icon(Icons.change_history), title: Text(id), onTap: () => Navigator.pop(c, id)),
          ListTile(
            leading: const Icon(Icons.edit_outlined),
            title: Text(t('Другой номер…')),
            onTap: () async {
              final v = await _askText(t('Номер образца'), '');
              if (c.mounted) Navigator.pop(c, v);
            },
          ),
        ]),
      ),
    );
  }

  Future<Map<String, dynamic>?> _askMeasurement() async {
    final list = widget.measurements.where((m) => m['az'] is num && m['dip'] is num).toList();
    if (list.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(t('Сначала добавьте замер на вкладке «Замеры»'))));
      return null;
    }
    return showModalBottomSheet<Map<String, dynamic>>(
      context: context,
      builder: (c) => SafeArea(
        child: ListView(shrinkWrap: true, children: [
          Padding(padding: const EdgeInsets.fromLTRB(20, 0, 20, 8), child: Text(t('Знак залегания'), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700))),
          for (final m in list)
            ListTile(
              title: Text(measurementText(m), style: monoStyle.copyWith(fontWeight: FontWeight.w700, color: Gn.of(c).tx)),
              subtitle: Text(elementName(m['el'] as String?)),
              onTap: () => Navigator.pop(c, m),
            ),
        ]),
      ),
    );
  }

  Future<void> _editMeta() async {
    final title = TextEditingController(text: _title);
    var kind = _kind;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, set) => AlertDialog(
          title: Text(t('Зарисовка')),
          content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Wrap(spacing: 6, runSpacing: 6, children: [
              for (final e in sketchKinds.entries) GnChip(label: t(e.value), on: kind == e.key, onTap: () => set(() => kind = e.key)),
            ]),
            const SizedBox(height: 12),
            TextField(controller: title, decoration: InputDecoration(labelText: t('Название'))),
          ]),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(t('Отмена'))),
            FilledButton(onPressed: () => Navigator.pop(ctx, true), child: Text(t('Готово'))),
          ],
        ),
      ),
    );
    if (ok == true) {
      setState(() {
        _kind = kind;
        _title = title.text.trim();
        _changed = true;
      });
    }
  }

  void _done() {
    Navigator.pop(context, SketchResult({..._doc, 'shapes': _shapes}, _kind, _title));
  }

  // ---------- Экран ----------

  @override
  Widget build(BuildContext context) {
    final g = Gn.of(context);
    final upm = unitsPerMeter(calibOf(_shapes));
    return PopScope(
      canPop: !_changed,
      onPopInvokedWithResult: (didPop, _) async {
        if (didPop) return;
        final leave = await showDialog<bool>(
          context: context,
          builder: (c) => AlertDialog(
            title: Text(t('Выйти без сохранения?')),
            content: Text(t('Изменения в зарисовке пропадут.')),
            actions: [
              TextButton(onPressed: () => Navigator.pop(c, false), child: Text(t('Остаться'))),
              TextButton(onPressed: () => Navigator.pop(c, true), child: Text(t('Уйти'), style: TextStyle(color: Gn.of(c).dg))),
            ],
          ),
        );
        if (leave == true && context.mounted) {
          _changed = false;
          Navigator.pop(context);
        }
      },
      child: Scaffold(
        backgroundColor: g.bg,
        appBar: AppBar(
          leading: IconButton(icon: const Icon(Icons.close), onPressed: () => Navigator.maybePop(context)),
          titleSpacing: 0,
          title: InkWell(
            onTap: _editMeta,
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(
                [sketchKindName(_kind), if (_title.isNotEmpty) _title].join(' · '),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700),
              ),
              Text(widget.recordId, style: TextStyle(fontSize: 12, color: g.mu, fontWeight: FontWeight.w400)),
            ]),
          ),
          actions: [
            IconButton(
              icon: const Icon(Icons.undo),
              onPressed: _undo.isEmpty
                  ? null
                  : () => setState(() {
                        _redo.add(_shapes);
                        _shapes = _undo.removeLast();
                      }),
            ),
            IconButton(
              icon: const Icon(Icons.redo),
              onPressed: _redo.isEmpty
                  ? null
                  : () => setState(() {
                        _undo.add(_shapes);
                        _shapes = _redo.removeLast();
                      }),
            ),
            Padding(
              padding: const EdgeInsets.only(right: 10),
              child: FilledButton(style: FilledButton.styleFrom(minimumSize: const Size(0, 40)), onPressed: _done, child: Text(t('Готово'))),
            ),
          ],
        ),
        body: () {
          final canvas = LayoutBuilder(builder: (context, box) {
              final k = (box.maxWidth - 16) / _w < (box.maxHeight - 16) / _h ? (box.maxWidth - 16) / _w : (box.maxHeight - 16) / _h;
              Offset doc(Offset local) => local / k;
              return Center(
                child: Container(
                  decoration: BoxDecoration(border: Border.all(color: g.bd), boxShadow: [BoxShadow(color: Colors.black.withValues(alpha: .08), blurRadius: 8)]),
                  child: GestureDetector(
                    onPanStart: (d) => _panStart(doc(d.localPosition)),
                    onPanUpdate: (d) => _panUpdate(doc(d.localPosition)),
                    onPanEnd: (_) => _panEnd(),
                    onTapUp: (d) => _tap(doc(d.localPosition)),
                    child: SizedBox(
                      width: _w * k,
                      height: _h * k,
                      child: Stack(children: [
                        Positioned.fill(
                          child: CustomPaint(
                            painter: SketchPainter(
                              {..._doc, 'shapes': _shapes},
                              photo: widget.photo,
                              editing: true,
                              measurements: widget.measurements,
                              extra: [?_draft],
                              font: Theme.of(context).textTheme.bodyMedium,
                            ),
                          ),
                        ),
                        Positioned(
                          right: 6,
                          top: 6,
                          child: Container(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                            decoration: BoxDecoration(color: Colors.white.withValues(alpha: .85), borderRadius: BorderRadius.circular(99)),
                            child: Text(
                              upm == null ? t('масштаб не задан') : '1 ${unitM()} = ${(upm * k).toStringAsFixed(0)} px',
                              style: const TextStyle(fontSize: 11, color: Color(0xFF1F2328)),
                            ),
                          ),
                        ),
                      ]),
                    ),
                  ),
                ),
              );
            });
          final tools = [
            (_Tool.pen, Icons.edit_outlined, 'Перо'),
            (_Tool.line, Icons.horizontal_rule, 'Линия'),
            (_Tool.arrow, Icons.north_east, 'Стрелка'),
            (_Tool.text, Icons.title, 'Текст'),
            (_Tool.eraser, Icons.auto_fix_normal_outlined, 'Ластик'),
            (_Tool.calib, Icons.straighten, 'Масштаб'),
            (_Tool.north, Icons.navigation_outlined, 'Север'),
            (_Tool.sample, Icons.change_history, 'Образец'),
            (_Tool.attitude, Icons.explore_outlined, 'Залегание'),
          ];
          final colors = Wrap(spacing: 8, runSpacing: 8, children: [
            for (final c in sketchColors)
              GestureDetector(
                onTap: () => setState(() => _color = c),
                child: Container(
                  width: 32,
                  height: 32,
                  decoration: BoxDecoration(
                    color: hexColor(c),
                    shape: BoxShape.circle,
                    border: Border.all(color: _color == c ? g.ac : g.sf, width: 3),
                    boxShadow: [BoxShadow(color: Colors.black.withValues(alpha: .15), blurRadius: 2)],
                  ),
                ),
              ),
          ]);
          final widths = Segmented(
            items: const ['S', 'M', 'L'],
            index: sketchWidths.indexOf(_width),
            onChanged: (i) => setState(() => _width = sketchWidths[i]),
          );
          final hint = _tool == _Tool.calib || _tool == _Tool.attitude || _tool == _Tool.north
              ? Text(
                  switch (_tool) {
                    _Tool.calib => t('Проведите линию вдоль предмета известной длины и введите её в метрах — появится масштабная линейка'),
                    _Tool.attitude => t('Нажмите на рисунок и выберите замер — знак повернётся по азимуту и стрелке севера'),
                    _ => t('Нажмите, где поставить стрелку севера, и задайте поворот'),
                  },
                  style: TextStyle(fontSize: 12, color: g.mu),
                )
              : null;

          if (isWide(context)) {
            // Планшет (TabSketch): инструменты колонкой слева, справа цвет, толщина и знаки на листе
            final marks = _shapes.where((s) => const ['attitude', 'sample', 'north', 'calib'].contains(s['t'])).toList();
            return Row(children: [
              Container(
                width: 84,
                color: g.sf,
                child: ListView(padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 6), children: [
                  for (final (tool, icon, name) in tools)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 6),
                      child: SizedBox(height: 60, child: _ToolButton(icon: icon, label: t(name), on: _tool == tool, onTap: () => setState(() => _tool = tool))),
                    ),
                ]),
              ),
              VerticalDivider(width: 1, color: g.bd),
              Expanded(child: canvas),
              VerticalDivider(width: 1, color: g.bd),
              Container(
                width: 240,
                color: g.sf,
                child: ListView(padding: const EdgeInsets.all(14), children: [
                  H2(t('Цвет')),
                  const SizedBox(height: 10),
                  colors,
                  const SizedBox(height: 18),
                  H2(t('Толщина')),
                  const SizedBox(height: 8),
                  widths,
                  const SizedBox(height: 18),
                  H2(t('Знаки на листе')),
                  const SizedBox(height: 8),
                  if (marks.isEmpty) Text(t('Пока нет'), style: TextStyle(fontSize: 13, color: g.mu)),
                  for (final s in marks)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: Row(children: [
                        Container(width: 10, height: 10, decoration: BoxDecoration(color: hexColor(s['c']), shape: BoxShape.circle)),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            switch (s['t']) {
                              'attitude' => '${s['el'] ?? ''} ${(s['az'] as num?)?.round().toString().padLeft(3, '0') ?? ''}/${(s['dip'] as num?)?.round() ?? ''}',
                              'sample' => '${t('Образец')} ${s['label'] ?? ''}',
                              'north' => t('Север · {x}°', {'x': (s['rot'] as num?)?.round() ?? 0}),
                              _ => t('Масштаб · {x} м', {'x': fmtNum(s['m'])}),
                            },
                            style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
                          ),
                        ),
                      ]),
                    ),
                  if (hint != null) ...[const SizedBox(height: 18), hint],
                ]),
              ),
            ]);
          }

          return Column(children: [
            Expanded(child: canvas),
            Container(
              decoration: BoxDecoration(color: g.sf, border: Border(top: BorderSide(color: g.bd))),
              padding: EdgeInsets.fromLTRB(12, 10, 12, 10 + MediaQuery.paddingOf(context).bottom),
              child: Column(children: [
                GridView.count(
                  crossAxisCount: 5,
                  shrinkWrap: true,
                  physics: const NeverScrollableScrollPhysics(),
                  mainAxisSpacing: 6,
                  crossAxisSpacing: 6,
                  childAspectRatio: 1.25,
                  children: [
                    for (final (tool, icon, name) in tools)
                      _ToolButton(icon: icon, label: t(name), on: _tool == tool, onTap: () => setState(() => _tool = tool)),
                  ],
                ),
                const SizedBox(height: 10),
                Row(children: [Expanded(child: colors), SizedBox(width: 120, child: widths)]),
                if (hint != null) Padding(padding: const EdgeInsets.only(top: 8), child: hint),
              ]),
            ),
          ]);
        }(),
      ),
    );
  }
}

class _ToolButton extends StatelessWidget {
  const _ToolButton({required this.icon, required this.label, required this.on, required this.onTap});
  final IconData icon;
  final String label;
  final bool on;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final g = Gn.of(context);
    return Material(
      color: on ? g.acs : g.sf,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12), side: BorderSide(color: on ? g.act : g.bd, width: on ? 1.5 : 1)),
      child: InkWell(
        borderRadius: BorderRadius.circular(12),
        onTap: () {
          HapticFeedback.selectionClick();
          onTap();
        },
        child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
          Icon(icon, size: 20, color: on ? g.act : g.tx),
          const SizedBox(height: 2),
          Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: on ? g.act : g.tx)),
        ]),
      ),
    );
  }
}
