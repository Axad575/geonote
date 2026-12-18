// Последние внутренние ошибки (ответы 500) — для страницы «Система» консоли.
// Хранятся в памяти процесса: после перезапуска список пуст, полный журнал — в логах службы.
const MAX = 50;
const items = [];

export function rememberError(req, err) {
  items.unshift({
    at: new Date().toISOString(),
    method: req.method,
    route: req.routeOptions?.url ?? "",
    message: String(err?.message ?? err).slice(0, 300),
  });
  items.length = Math.min(items.length, MAX);
}

export const recentErrors = () => items;
