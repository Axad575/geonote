import 'dart:io';
import 'dart:ui' as ui;

import 'package:material_ui/material_ui.dart';

import '../app_state.dart';
import '../i18n.dart';
import '../main.dart';
import '../sketch.dart';
import '../theme.dart';

/// Картинка файла записи: с телефона, а если её нет — скачивается с сервера
class FileImageView extends StatelessWidget {
  const FileImageView(this.fileId, {super.key, this.fit = BoxFit.cover});
  final String? fileId;
  final BoxFit fit;

  @override
  Widget build(BuildContext context) {
    final g = Gn.of(context);
    final id = fileId;
    if (id == null) return _Placeholder(icon: Icons.image_outlined, color: g.mu);
    return FutureBuilder<File?>(
      future: AppScope.of(context).sync.files.local(id),
      builder: (context, snap) {
        if (snap.connectionState != ConnectionState.done) {
          return Container(color: g.dv, alignment: Alignment.center, child: const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)));
        }
        final f = snap.data;
        if (f == null) return _Placeholder(icon: Icons.cloud_off_outlined, color: g.mu, text: t('Загрузится, когда будет связь'));
        return Image.file(f, fit: fit, gaplessPlayback: true, errorBuilder: (_, _, _) => _Placeholder(icon: Icons.broken_image_outlined, color: g.mu));
      },
    );
  }
}

class _Placeholder extends StatelessWidget {
  const _Placeholder({required this.icon, required this.color, this.text});
  final IconData icon;
  final Color color;
  final String? text;

  @override
  Widget build(BuildContext context) => Container(
        color: Gn.of(context).dv,
        alignment: Alignment.center,
        padding: const EdgeInsets.all(6),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Icon(icon, color: color),
          if (text != null) Text(text!, textAlign: TextAlign.center, style: TextStyle(fontSize: 10, color: color)),
        ]),
      );
}

/// Загрузить картинку файла как ui.Image (фон зарисовки)
Future<ui.Image?> loadUiImage(AppState app, String? fileId) async {
  if (fileId == null) return null;
  final f = await app.sync.files.local(fileId);
  if (f == null) return null;
  try {
    final codec = await ui.instantiateImageCodec(await f.readAsBytes(), targetWidth: 2048);
    return (await codec.getNextFrame()).image;
  } catch (_) {
    return null;
  }
}

/// Зарисовка по файлу: JSON-документ (+ фото-подложка) → рисунок
class SketchView extends StatelessWidget {
  const SketchView({super.key, required this.file, this.measurements});
  final String? file;
  final List<Map<String, dynamic>>? measurements;

  // Файл зарисовки не меняется (каждое сохранение — новый файл), поэтому кэш по id надёжен
  static final _cache = <String, Future<(Map<String, dynamic>?, ui.Image?)>>{};

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final g = Gn.of(context);
    if (file == null) return _Placeholder(icon: Icons.draw_outlined, color: g.mu);
    return FutureBuilder<(Map<String, dynamic>?, ui.Image?)>(
      future: _cache.putIfAbsent(file!, () async {
        final doc = await app.sync.files.readJson(file!);
        final bg = doc?['bg'] as Map?;
        final img = bg?['type'] == 'photo' ? await loadUiImage(app, bg?['photo'] as String?) : null;
        if (doc == null) Future.microtask(() { _cache.remove(file); }); // нет связи — попробуем позже
        return (doc, img);
      }),
      builder: (context, snap) {
        if (snap.connectionState != ConnectionState.done) {
          return Container(color: g.dv, alignment: Alignment.center, child: const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)));
        }
        final doc = snap.data?.$1;
        if (doc == null) return _Placeholder(icon: Icons.cloud_off_outlined, color: g.mu, text: t('Загрузится, когда будет связь'));
        return Container(
          color: Colors.white,
          child: FittedBox(
            fit: BoxFit.contain,
            child: SizedBox(
              width: (doc['w'] as num).toDouble(),
              height: (doc['h'] as num).toDouble(),
              child: CustomPaint(painter: SketchPainter(doc, photo: snap.data?.$2, measurements: measurements, font: Theme.of(context).textTheme.bodyMedium)),
            ),
          ),
        );
      },
    );
  }
}

/// Элемент галереи записи: фото или зарисовка
class MediaItem {
  MediaItem.photo(this.data) : sketch = false;
  MediaItem.sketch(this.data) : sketch = true;
  final Map<String, dynamic> data;
  final bool sketch;

  String get caption => sketch
      ? [sketchKindName(data['kind']), localText(data['title'])].where((s) => s.isNotEmpty).join(' · ')
      : localText(data['caption']);
}

List<MediaItem> mediaOf(Map<String, dynamic> record) => [
      for (final s in (record['sketches'] as List?) ?? const []) MediaItem.sketch(Map<String, dynamic>.from(s as Map)),
      for (final p in (record['photos'] as List?) ?? const []) MediaItem.photo(Map<String, dynamic>.from(p as Map)),
    ];

/// Сетка миниатюр
class MediaGrid extends StatelessWidget {
  const MediaGrid({super.key, required this.items, this.onTap, this.measurements, this.trailing});
  final List<MediaItem> items;
  final void Function(int index)? onTap;
  final List<Map<String, dynamic>>? measurements;
  final Widget? trailing; // кнопка «добавить» в конце сетки

  @override
  Widget build(BuildContext context) {
    final g = Gn.of(context);
    return GridView.count(
      crossAxisCount: 3,
      shrinkWrap: true,
      physics: const NeverScrollableScrollPhysics(),
      mainAxisSpacing: 8,
      crossAxisSpacing: 8,
      children: [
        for (var i = 0; i < items.length; i++)
          GestureDetector(
            onTap: onTap == null ? null : () => onTap!(i),
            child: ClipRRect(
              borderRadius: BorderRadius.circular(10),
              child: Stack(fit: StackFit.expand, children: [
                if (items[i].sketch)
                  SketchView(file: items[i].data['file'] as String?, measurements: measurements)
                else
                  FileImageView(items[i].data['file'] as String?),
                if (items[i].sketch)
                  Positioned(
                    left: 4,
                    top: 4,
                    child: Container(
                      padding: const EdgeInsets.all(3),
                      decoration: BoxDecoration(color: g.sf.withValues(alpha: .9), borderRadius: BorderRadius.circular(6)),
                      child: Icon(Icons.draw_outlined, size: 14, color: g.tx),
                    ),
                  ),
              ]),
            ),
          ),
        ?trailing,
      ],
    );
  }
}

/// Полноэкранный просмотр с перелистыванием и подписью
class MediaViewer extends StatefulWidget {
  const MediaViewer({super.key, required this.items, required this.index, this.measurements});
  final List<MediaItem> items;
  final int index;
  final List<Map<String, dynamic>>? measurements;

  @override
  State<MediaViewer> createState() => _MediaViewerState();
}

class _MediaViewerState extends State<MediaViewer> {
  late final _page = PageController(initialPage: widget.index);
  late int _i = widget.index;

  @override
  Widget build(BuildContext context) {
    final item = widget.items[_i];
    return Scaffold(
      backgroundColor: Colors.black,
      appBar: AppBar(
        backgroundColor: Colors.black,
        foregroundColor: Colors.white,
        title: Text('${_i + 1} / ${widget.items.length}', style: const TextStyle(color: Colors.white, fontSize: 16)),
      ),
      body: Column(children: [
        Expanded(
          child: PageView.builder(
            controller: _page,
            itemCount: widget.items.length,
            onPageChanged: (i) => setState(() => _i = i),
            itemBuilder: (_, i) => InteractiveViewer(
              maxScale: 6,
              child: Center(
                child: widget.items[i].sketch
                    ? AspectRatio(aspectRatio: 4 / 3, child: SketchView(file: widget.items[i].data['file'] as String?, measurements: widget.measurements))
                    : FileImageView(widget.items[i].data['file'] as String?, fit: BoxFit.contain),
              ),
            ),
          ),
        ),
        if (item.caption.isNotEmpty)
          SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Text(item.caption, style: const TextStyle(color: Colors.white, fontSize: 15)),
            ),
          ),
      ]),
    );
  }
}
