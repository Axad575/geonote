// Подстановка {name} в строку словаря. Работает и на сервере, и в браузере.
export function fill(template, values = {}) {
  return template.replace(/\{(\w+)\}/g, (_, k) => String(values[k] ?? ""));
}
