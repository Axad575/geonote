import 'dart:convert';

import 'package:http/http.dart' as http;

import 'config.dart';

/// Ошибка ответа сервера: status 0 — нет связи
class ApiException implements Exception {
  ApiException(this.status, this.code, [this.message]);
  final int status;
  final String code;
  final String? message;

  bool get offline => status == 0;
  bool get unauthorized => status == 401;

  @override
  String toString() => 'ApiException($status, $code${message == null ? '' : ', $message'})';
}

/// Клиент /v1 (см. server/README.md). Токен — Bearer.
class Api {
  Api({String? base, http.Client? client})
      : base = (base ?? apiBase).replaceAll(RegExp(r'/$'), ''),
        _http = client ?? http.Client();

  final String base;
  final http.Client _http;
  String? token;

  Future<Map<String, dynamic>> _call(String method, String path, [Object? body]) async {
    final req = http.Request(method, Uri.parse('$base/v1$path'));
    if (token != null) req.headers['authorization'] = 'Bearer $token';
    if (body != null) {
      req.headers['content-type'] = 'application/json';
      req.body = jsonEncode(body);
    }
    http.Response res;
    try {
      res = await http.Response.fromStream(await _http.send(req).timeout(const Duration(seconds: 30)));
    } catch (e) {
      throw ApiException(0, 'offline', e.toString());
    }
    Map<String, dynamic> data = {};
    if (res.body.isNotEmpty) {
      try {
        data = jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>;
      } catch (_) {
        throw ApiException(res.statusCode, 'bad_response');
      }
    }
    if (res.statusCode >= 400) {
      throw ApiException(res.statusCode, data['error'] as String? ?? 'http_${res.statusCode}', data['message'] as String?);
    }
    return data;
  }

  /// { token, user }
  Future<Map<String, dynamic>> login(String email, String password) =>
      _call('POST', '/auth/login', {'email': email, 'password': password});

  /// { token, user }
  Future<Map<String, dynamic>> register(String name, String email, String password) =>
      _call('POST', '/auth/register', {'name': name, 'email': email, 'password': password});

  Future<void> logout() => _call('POST', '/auth/logout');

  /// { cursor, more, workspaces, changes }
  Future<Map<String, dynamic>> changes(int since, {String? workspace, int limit = 200}) {
    final ws = workspace == null ? '' : '&workspace=${Uri.encodeQueryComponent(workspace)}';
    return _call('GET', '/sync/changes?since=$since&limit=$limit$ws');
  }

  /// Загрузка файла (тело — байты). workspace — файл увидят участники пространства
  Future<void> uploadFile(String id, List<int> bytes, {required String workspace, required String mime, String name = ''}) async {
    final req = http.Request('PUT', Uri.parse('$base/v1/files/${Uri.encodeComponent(id)}?workspace=${Uri.encodeQueryComponent(workspace)}'));
    if (token != null) req.headers['authorization'] = 'Bearer $token';
    req.headers['content-type'] = 'application/octet-stream';
    req.headers['x-file-type'] = mime;
    req.headers['x-file-name'] = Uri.encodeComponent(name);
    req.bodyBytes = bytes;
    http.Response res;
    try {
      res = await http.Response.fromStream(await _http.send(req).timeout(const Duration(minutes: 3)));
    } catch (e) {
      throw ApiException(0, 'offline', e.toString());
    }
    if (res.statusCode >= 400) {
      String code = 'http_${res.statusCode}';
      try {
        code = (jsonDecode(res.body) as Map)['error'] as String? ?? code;
      } catch (_) {}
      throw ApiException(res.statusCode, code);
    }
  }

  /// Скачать файл (фото или зарисовку с сайта)
  Future<List<int>> downloadFile(String id) async {
    final req = http.Request('GET', Uri.parse('$base/v1/files/${Uri.encodeComponent(id)}'));
    if (token != null) req.headers['authorization'] = 'Bearer $token';
    http.Response res;
    try {
      res = await http.Response.fromStream(await _http.send(req).timeout(const Duration(minutes: 2)));
    } catch (e) {
      throw ApiException(0, 'offline', e.toString());
    }
    if (res.statusCode >= 400) throw ApiException(res.statusCode, 'http_${res.statusCode}');
    return res.bodyBytes;
  }

  /// { results: [...] } — по одному на операцию, в том же порядке
  Future<List<Map<String, dynamic>>> push(String clientId, List<Map<String, dynamic>> ops) async {
    final res = await _call('POST', '/sync/push', {'clientId': clientId, 'ops': ops});
    return (res['results'] as List).cast<Map<String, dynamic>>();
  }
}
