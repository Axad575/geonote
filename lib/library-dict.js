// Тексты библиотеки для режима сервера: файлы лежат на сервере, а не в браузере.
// Вызывается в серверных компонентах страниц.
export function libraryDict(l) {
  const { server, ...t } = l;
  if (!process.env.GN_API_URL) return t;
  const { upload_, emptyTabs, ...rest } = server;
  return { ...t, ...rest, upload_: { ...t.upload_, ...upload_ }, emptyTab: { ...t.emptyTab, literature: emptyTabs, papers: emptyTabs } };
}
