// Телефоны и планшеты по User-Agent. Веб-версия рассчитана на компьютер,
// для мобильных устройств будет отдельное приложение.
const MOBILE_UA =
  /Android|iPhone|iPad|iPod|Mobile|Tablet|webOS|BlackBerry|BB10|IEMobile|Windows Phone|Opera Mini|Silk|Kindle|KFAPWI/i;

export function isMobileUserAgent(ua) {
  return MOBILE_UA.test(ua || "");
}

// Страница-заглушка для мобильных устройств: /{lang}/mobile
export const MOBILE_PAGE = "mobile";

// Telegram Mini App: /{lang}/tg/… Открывается внутри Telegram на телефоне,
// поэтому заглушка для мобильных к нему не применяется.
export const TMA_PAGE = "tg";

// Страница скачивания мобильного приложения: /{lang}/download.
// Открыта без входа и на телефоне — с телефона APK и скачивают.
export const DOWNLOAD_PAGE = "download";

// Сборка Android для установки из файла. Пока файла нет — url: null,
// кнопка «Скачать APK» показывается неактивной с пометкой «Скоро».
export const androidApk = {
  url: null,
  version: null,
  sizeMb: null,
  minAndroid: null,
};

// Ссылки на приложение в магазинах. Пока приложения нет — null,
// кнопки показываются с пометкой «Скоро».
export const appLinks = {
  appStore: null,
  googlePlay: null,
};
