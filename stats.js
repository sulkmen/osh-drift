/* Статистика с согласия игрока: сайт и браузерная игра.
   Впишите номер счётчика Яндекс Метрики в ID. Пока номера нет, вопрос не появляется и ничего не отправляется. */
(() => {
  'use strict';
  // Игрок вернулся после входа через Google: убираем код из адреса, чтобы он не попал в статистику. Его заберёт игра
  try {
    const u = new URL(location.href), h = new URLSearchParams(u.hash.slice(1)), code = u.searchParams.get('code'), error = u.searchParams.get('error') || h.get('error');
    if (/^\/play(\/|$)/.test(u.pathname) && (code || error)) {
      if (code) sessionStorage.setItem('osh-drift-code', code); else sessionStorage.setItem('osh-drift-code-error', error);
      ['code', 'error', 'error_code', 'error_description'].forEach(k => u.searchParams.delete(k)); u.hash = '';
      history.replaceState(null, '', u);
    }
  } catch (e) {}
  const ID = '116269995';                                  // например '101234567'
  if (!/^\d+$/.test(ID)) return;

  const KEY = 'osh-drift-stats', game = /^\/play(\/|$)/.test(location.pathname), root = document.documentElement;
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} }
  };
  const TEXT = {
    ru: ['Можно собирать статистику?', 'Она покажет, на каких телефонах игра тормозит или не загружается. Яндекс Метрика получит IP-адрес, данные об устройстве и события на сайте и в игре. Имя и отзывы мы туда не отправляем.', 'Нет', 'Можно', 'Подробнее'],
    ky: ['Статистика чогултсак болобу?', 'Ал оюн кайсы телефондордо жай иштеп же жүктөлбөй жатканын көрсөтөт. Яндекс Метрика IP-даректи, түзмөк тууралуу маалыматты, сайттагы жана оюндагы окуяларды алат. Атыңызды жана пикирлериңизди ал жакка жөнөтпөйбүз.', 'Жок', 'Болот', 'Толугураак'],
    en: ['Can we collect statistics?', 'They show which phones the game lags or fails to load on. Yandex Metrica will receive your IP address, device data and events on the site and in the game. We do not send your name or reviews.', 'No', 'Allow', 'Read more']
  };
  const lang = () => { const l = game ? (store.get('osh-drift-lang') || navigator.language || 'ru').slice(0, 2).toLowerCase() : root.lang; return TEXT[l] || (game ? TEXT.en : TEXT.ru); };

  let on = false;
  const send = data => { if (on) window.ym(ID, 'params', {[game ? 'Игра' : 'Сайт']: data}); };
  function begin() {
    if (on) return;
    on = true;
    window.ym = window.ym || function () { (window.ym.a = window.ym.a || []).push(arguments); };
    window.ym.l = +new Date();
    const s = document.createElement('script');
    s.async = true; s.src = 'https://mc.yandex.ru/metrika/tag.js?id=' + ID; document.head.append(s);
    // Без записи экрана (вебвизора), карты кликов и слежения за ссылками
    window.ym(ID, 'init', {webvisor: false, clickmap: false, trackLinks: false, accurateTrackBounce: true});
    game ? watchGame() : watchSite();
  }

  function watchSite() {
    document.addEventListener('click', e => {
      const a = e.target.closest('a'); if (!a) return;
      if (/\.apk$/.test(a.href)) send({'Нажали': 'Скачать для Android'});
      else if (a.matches('[data-play]')) send({'Нажали': 'Играть в браузере'});
    });
  }

  const step = (v, marks, unit) => { const i = marks.findIndex(m => v < m); return (i === 0 ? 'меньше ' + marks[0] : i < 0 ? marks[marks.length - 1] + ' и больше' : marks[i - 1] + '–' + marks[i]) + ' ' + unit; };
  function watchGame() {
    // Метка снимается, когда страницу закрывают обычно. Осталась с прошлого раза: браузер закрыл игру сам, чаще всего из-за памяти
    const MARK = 'osh-drift-run', mark = () => store.set(MARK, '1');
    if (store.get(MARK)) send({'Прошлый запуск': 'закрылся сам'});
    mark();
    addEventListener('pagehide', () => store.del(MARK));
    addEventListener('pageshow', e => { if (e.persisted) mark(); });
    // Свёрнутую вкладку телефон может выгрузить, это не сбой
    document.addEventListener('visibilitychange', () => document.hidden ? store.del(MARK) : mark());
    send({'Этап': 'открыли'});

    const err = document.getElementById('err'), text = document.getElementById('errText');
    if (err) {
      const look = () => { if (err.style.display === 'block') { watch.disconnect(); send({'Ошибка': (text ? text.textContent : '').slice(0, 140) || 'без текста'}); } };
      const watch = new MutationObserver(look); watch.observe(err, {attributes: true, attributeFilter: ['style']}); look();
    }
    let ready = false;
    const timer = setInterval(() => {
      if (!window.OSH || !window.OSH.ready) return;
      clearInterval(timer); ready = true;
      send({'Этап': 'загрузилась', 'Загрузка': step(performance.now() / 1000, [10, 20, 40, 60, 120, 300], 'с')});
      setTimeout(fps, 20000);
    }, 500);
    setTimeout(() => { if (!ready) send({'Этап': 'не загрузилась за 3 минуты'}); }, 180000);

    // Скорость игры: кадры в секунду за минуту, пока вкладка на экране
    function fps() {
      let n = 0, time = 0, last = 0;
      requestAnimationFrame(function tick(t) {
        const d = t - last; last = t;
        if (d > 0 && d < 2000 && !document.hidden) { n++; time += d; }
        if (time < 60000) return requestAnimationFrame(tick);
        send({'Кадров в секунду': step(n / time * 1000, [15, 20, 25, 30, 45, 58], 'к/с')});
      });
    }
  }

  // ---------- вопрос игроку
  let card = null;
  function ask() {
    if (card) return;
    card = document.createElement('section');
    card.className = 'stats-ask'; card.setAttribute('aria-labelledby', 'stats-title');
    const h = document.createElement('h2'), p = document.createElement('p'), row = document.createElement('div'), no = document.createElement('button'), yes = document.createElement('button'), more = document.createElement('a');
    more.href = '/terms.html#stats'; more.target = '_blank';
    h.id = 'stats-title'; no.type = yes.type = 'button'; row.append(no, yes); card.append(h, p, more, row);
    const fill = () => [h, p, no, yes, more].forEach((el, i) => { el.textContent = lang()[i]; });
    fill(); new MutationObserver(fill).observe(root, {attributes: true, attributeFilter: ['lang']});
    no.onclick = () => { store.set(KEY, 'no'); store.del('osh-drift-run'); close(); if (on) location.reload(); };
    yes.onclick = () => { store.set(KEY, 'yes'); close(); begin(); };
    document.body.append(card);
  }
  function close() { if (card) card.remove(); card = null; }

  const css = document.createElement('style');
  css.textContent = `.stats-ask{position:fixed;z-index:5;left:max(12px,env(safe-area-inset-left));bottom:max(12px,env(safe-area-inset-bottom));box-sizing:border-box;width:min(400px,calc(100vw - 24px));max-height:calc(100vh - 24px);overflow:auto;padding:18px 20px 20px;background:#231f21;color:#fff;border:1px solid #6b6467;border-radius:10px;font-size:15px;line-height:1.4;text-align:left;touch-action:manipulation}
.stats-ask h2{margin:0 0 6px;font:inherit;font-weight:700;font-size:18px;line-height:1.25;letter-spacing:0;text-transform:none}
.stats-ask p{margin:0;max-width:none;color:#e6e0e1}
.stats-ask a{display:inline-block;padding:6px 0;margin-bottom:-6px;color:#fff;text-underline-offset:3px}
.stats-ask div{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:14px}
.stats-ask button{min-height:44px;padding:0 12px;border:2px solid #fff;border-radius:6px;background:none;color:#fff;font:inherit;font-weight:700;cursor:pointer}
.stats-ask button:hover{background:#fff;color:#231f21}
.stats-ask button:focus-visible{outline:3px solid #fcd400;outline-offset:2px}
.stats-ask.game{top:max(10px,env(safe-area-inset-top));bottom:auto;width:clamp(230px,calc(50vw - 115px),340px);padding:12px 14px 14px;font-size:13px}
.stats-ask.game h2{font-size:15px}.stats-ask.game div{margin-top:10px}
@media(orientation:portrait){.stats-ask.game{width:min(340px,calc(100vw - 24px));top:auto;bottom:max(12px,env(safe-area-inset-bottom))}}`;
  document.head.append(css);

  const saved = store.get(KEY);
  if (saved === 'yes') begin();
  if (game) {
    // Спрашиваем, пока игра грузится. Поехал, не ответив: не мешаем, спросим в следующий раз
    if (!saved) { ask(); card.classList.add('game'); const t = setInterval(() => { if (!card) clearInterval(t); else if (window.OSH && window.OSH.ready) { clearInterval(t); setTimeout(close, 1500); } }, 500); }
  } else {
    const again = document.querySelector('[data-stats]');
    if (again) { again.hidden = false; again.addEventListener('click', ask); }
    // На сайте спрашиваем, когда посетитель пролистал первый экран: кнопки «Скачать» и «Играть» остаются открытыми
    const hero = document.querySelector('.hero');
    if (!saved && hero) new IntersectionObserver(([e], o) => { if (!e.isIntersecting) { o.disconnect(); ask(); } }).observe(hero);
  }
})();
