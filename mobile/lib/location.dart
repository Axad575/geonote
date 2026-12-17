import 'package:geolocator/geolocator.dart';
import 'i18n.dart';

/// Точка GPS для записи
class Fix {
  Fix(this.lat, this.lon, this.acc, this.alt, this.at);
  final double lat, lon;
  final double? acc, alt;
  final DateTime at;

  Map<String, dynamic> toCoords() => {'lat': _r(lat), 'lon': _r(lon), 'acc': acc?.roundToDouble(), 'alt': alt?.roundToDouble()};
  static double _r(double v) => (v * 1e6).round() / 1e6;
}

class LocationError implements Exception {
  LocationError(this.message);
  final String message;
  @override
  String toString() => message;
}

/// Последняя точка и запрос новой. Без сети GPS работает — спутники не требуют интернета.
class Locator {
  static Fix? last;

  static Future<Fix> locate({Duration timeout = const Duration(seconds: 60)}) async {
    try {
      return await _locate(timeout);
    } on LocationError {
      rethrow;
    } catch (_) {
      throw LocationError(t('Геолокация недоступна на этом устройстве'));
    }
  }

  static Future<Fix> _locate(Duration timeout) async {
    if (!await Geolocator.isLocationServiceEnabled()) throw LocationError(t('Включите геолокацию в настройках телефона'));
    var perm = await Geolocator.checkPermission();
    if (perm == LocationPermission.denied) perm = await Geolocator.requestPermission();
    if (perm == LocationPermission.denied || perm == LocationPermission.deniedForever) {
      throw LocationError(t('Нет доступа к геолокации — разрешите в настройках приложения'));
    }
    try {
      final p = await Geolocator.getCurrentPosition(
        locationSettings: LocationSettings(accuracy: LocationAccuracy.best, timeLimit: timeout),
      );
      return last = Fix(p.latitude, p.longitude, p.accuracy, p.altitude == 0 ? null : p.altitude, DateTime.now());
    } catch (_) {
      throw LocationError(t('Спутники не найдены — выйдите на открытое место или введите координаты вручную'));
    }
  }

  /// Свежая точка (не старше 2 минут) — чтобы не ждать спутники при каждой записи
  static Fix? get recent => last != null && DateTime.now().difference(last!.at).inMinutes < 2 ? last : null;
}
