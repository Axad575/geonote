import 'i18n.dart';

/// Адрес API. По умолчанию — боевой сервер; для проверки на своём компьютере:
/// flutter run --dart-define=GN_API=http://192.168.1.10:4000
const String apiBase = String.fromEnvironment('GN_API', defaultValue: 'https://api.geonote.uz');

/// Типы записей — те же ключи, что на сайте (lib/record-types.js)
const recordTypes = <String, String>{
  'outcrop': 'Обнажение',
  'attitude': 'Замер залегания',
  'sample': 'Образец',
  'well': 'Скважина',
  'route': 'Маршрут',
};

/// Короткие названия — для чипов и списков (home.recordTypesShort на сайте)
const recordTypesShort = <String, String>{
  'outcrop': 'Обнажение',
  'attitude': 'Замер',
  'sample': 'Образец',
  'well': 'Скважина',
  'route': 'Маршрут',
};

/// Типы, которые можно создать в приложении — все, как на сайте
const creatableTypes = ['outcrop', 'attitude', 'sample', 'well', 'route'];

/// Название типа записи на текущем языке
String typeName(Object? type) => recordTypes.containsKey(type) ? t(recordTypes[type]!) : t('Запись');
String typeShort(Object? type) => recordTypesShort.containsKey(type) ? t(recordTypesShort[type]!) : t('Запись');
