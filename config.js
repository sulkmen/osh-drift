/*
  НАСТРОЙКИ САЙТА OSH DRIFT
  Впишите значения в кавычки. Пустые строки на сайте не показываются.
*/
window.OSH_DRIFT_CONFIG = {
  // Файл игры. Ссылка ведёт на osh-drift.apk из последнего релиза на GitHub.
  androidUrl: "https://github.com/sulkmen/osh-drift/releases/latest/download/osh-drift.apk",
  playUrl: "play/",   // браузерная версия, пусто = кнопка скрыта
  version: "v0.1.1",   // ярлыки под кнопкой скачивания
  stage: "Alpha",
  size: "405 МБ",
  telegramUrl: "https://t.me/oshdrift",
  instagramUrl: "https://www.instagram.com/osh_drift/",

  // Оценки и отзывы (Supabase). Если пусто, раздел на сайте скрыт.
  // key: только публичный ключ sb_publishable_..., никогда не secret.
  reviews: {
    url: "https://qhupzfeaqykkrtfymxqj.supabase.co",
    key: "sb_publishable_x5c4jYgrVuYkznPbvlxRCg_bZcRBgAI"
  },

  // Раздел «Что нового». Свежую новость добавляйте первой, скопировав блок { ... },
  news: [
    {
      date: "28 декабря 2026",
      title: "Играйте прямо в браузере",
      text: "Osh Drift теперь запускается без установки, на компьютере и телефоне. На iPhone нужен Safari 15 или новее. Первый запуск загружает около 75 МБ, поэтому лучше подключиться к Wi-Fi."
    },
    {
      date: "28 декабря 2026",
      title: "Вышла первая альфа для Android",
      text: "Это самая ранняя версия, поэтому возможны ошибки. Напишите в комментариях Telegram-канала модель телефона, версию Android и как у вас идёт игра: так мы быстрее всё исправим."
    },
    {
      date: "27 декабря 2026",
      title: "Десять новых автомобилей",
      text: "Автопарк пополнился: теперь больше выбора для заездов и дрифта по улицам Оша."
    },
  ],

  // Раздел «Скоро в игре». Иконки: police, map, online, phone, car, star, play, download
  soon: [
    { icon: "police", title: "ГАИ", text: "На дорогах появятся инспекторы. Ждите в следующем обновлении." },
    { icon: "map", title: "Новые локации", text: "Больше мест для дрифта и поездок по городу." },
    { icon: "online", title: "Онлайн-режим", text: "Катайтесь по улицам Оша вместе с друзьями. Дату объявим позже." },
  ]
};
