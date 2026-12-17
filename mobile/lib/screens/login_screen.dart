import 'package:material_ui/material_ui.dart';
import '../i18n.dart';

import '../api.dart';
import '../config.dart';
import '../main.dart';
import '../theme.dart';
import '../widgets/logo.dart';
import '../widgets/ui.dart';

/// Вход и регистрация (макет MobLogin)
class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _name = TextEditingController();
  final _email = TextEditingController();
  final _password = TextEditingController();
  bool _register = false;
  bool _busy = false;
  bool _showPassword = false;
  String? _error;

  @override
  void dispose() {
    _name.dispose();
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    final app = AppScope.of(context);
    try {
      if (_register) {
        await app.register(_name.text, _email.text, _password.text);
      } else {
        await app.login(_email.text, _password.text);
      }
    } on ApiException catch (e) {
      setState(() => _error = switch (e.code) {
            _ when e.offline => t('Нет связи с сервером. Для первого входа нужен интернет.'),
            'bad_credentials' => t('Неверная почта или пароль'),
            'bad_email' => t('Проверьте адрес почты'),
            'weak_password' => t('Пароль — не короче 8 символов, с буквами и цифрами'),
            'email_taken' => t('Аккаунт с этой почтой уже есть — войдите'),
            _ => e.unauthorized ? t('Неверная почта или пароль') : t('Ошибка сервера: {x}', {'x': e.code}),
          });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final g = Gn.of(context);
    Widget label(String t) => Padding(
          padding: const EdgeInsets.only(bottom: 6),
          child: Text(t, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: g.mu)),
        );
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(24, 40, 24, 24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: AutofillGroup(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Center(child: GnLogo()),
                    const SizedBox(height: 10),
                    const Text('Geo-Note', textAlign: TextAlign.center, style: TextStyle(fontSize: 28, fontWeight: FontWeight.w800, letterSpacing: -.5)),
                    const SizedBox(height: 4),
                    Text(t('Полевой дневник геолога —\nработает без сети'), textAlign: TextAlign.center, style: TextStyle(color: g.mu)),
                    const SizedBox(height: 24),
                    if (_register) ...[
                      label(t('Имя и фамилия')),
                      TextField(controller: _name, textCapitalization: TextCapitalization.words, autofillHints: const [AutofillHints.name]),
                      const SizedBox(height: 14),
                    ],
                    label(t('Эл. почта')),
                    TextField(
                      controller: _email,
                      keyboardType: TextInputType.emailAddress,
                      autofillHints: const [AutofillHints.email],
                      decoration: const InputDecoration(hintText: 'name@example.com'),
                    ),
                    const SizedBox(height: 14),
                    label(t('Пароль')),
                    TextField(
                      controller: _password,
                      obscureText: !_showPassword,
                      autofillHints: [_register ? AutofillHints.newPassword : AutofillHints.password],
                      onSubmitted: (_) => _submit(),
                      decoration: InputDecoration(
                        suffixIcon: IconButton(
                          icon: Icon(_showPassword ? Icons.visibility_off_outlined : Icons.lock_outline, size: 20),
                          onPressed: () => setState(() => _showPassword = !_showPassword),
                        ),
                      ),
                    ),
                    if (_error != null) ...[
                      const SizedBox(height: 12),
                      Text(_error!, style: TextStyle(color: g.dg, fontWeight: FontWeight.w600)),
                    ],
                    const SizedBox(height: 18),
                    FilledButton(
                      style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(50)),
                      onPressed: _busy ? null : _submit,
                      child: _busy
                          ? const SizedBox(height: 20, width: 20, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                          : Text(_register ? t('Создать аккаунт') : t('Войти')),
                    ),
                    const SizedBox(height: 14),
                    Row(children: [
                      Expanded(child: Divider(color: g.bd)),
                      Padding(padding: EdgeInsets.symmetric(horizontal: 10), child: Text(t('или'), style: TextStyle(fontSize: 12, color: g.mu))),
                      Expanded(child: Divider(color: g.bd)),
                    ]),
                    const SizedBox(height: 14),
                    OutlinedButton(
                      style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(50)),
                      onPressed: _busy
                          ? null
                          : () => setState(() {
                                _register = !_register;
                                _error = null;
                              }),
                      child: Text(_register ? t('У меня уже есть аккаунт') : t('Создать аккаунт')),
                    ),
                    const SizedBox(height: 28),
                    Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                      for (final l in Lang.values) ...[
                        GnChip(label: L.codes[l]!, on: L.lang == l, onTap: () => AppScope.of(context).setLang(l)),
                        const SizedBox(width: 6),
                      ],
                    ]),
                    const SizedBox(height: 14),
                    Text(
                      t('Записи хранятся на телефоне и отправляются,\nкогда появится сеть.'),
                      textAlign: TextAlign.center,
                      style: TextStyle(fontSize: 12, color: g.mu),
                    ),
                    const SizedBox(height: 4),
                    Text(apiBase.replaceFirst(RegExp(r'^https?://'), ''), textAlign: TextAlign.center, style: TextStyle(fontSize: 11, color: g.mu)),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
