/* Общий чат в браузерной игре. Окно живёт поверх игры как обычная страница, поэтому работает клавиатура телефона.
   Открывает его скрипт игры game_chat.gd (autoload GameChat), он же даёт имя игрока и пропуск вошедшего.
   База: chat.sql. Мат, ссылки, телефоны и частые сообщения проверяет сервер. */
(() => {
  'use strict';
  if (window.OshChat) return;
  const TEXT = {
    ru: {title: 'Общий чат', ph: 'Сообщение', send: 'Отправить', close: 'Закрыть', login: 'Войти через Google, чтобы писать', read: 'Пока можно только читать',
      empty: 'Здесь пока тихо', first: 'Поздоровайтесь с игроками, вы будете первым', name: 'Ваше имя в чате', next: 'Дальше', rules: 'Правила чата', ok: 'Понятно',
      play: '{n} в игре', fresh: 'Новые сообщения', list: ['Сообщения видят все игроки.', 'Не пишите телефон, адрес и пароли.', 'Без оскорблений, мата и рекламы.', 'Мешает чужое сообщение? Нажмите на него и пожалуйтесь.', 'Через сутки сообщения удаляются.'],
      report: 'Пожаловаться', del: 'Удалить', ban: 'Закрыть чат на сутки', thanks: 'Спасибо, мы скрыли это сообщение у вас', author: 'автор игры', off: 'Нет связи',
      err: {login: 'Войдите ещё раз', ban: 'Вам закрыли чат на сутки', text: 'Сообщение до 200 знаков', name: 'Такое имя не подходит, выберите другое', link: 'Ссылки в чате нельзя', phone: 'Не пишите номера телефонов', slow: 'Подождите несколько секунд', same: 'Вы это уже написали', net: 'Не отправилось. Проверьте интернет'}},
    ky: {title: 'Жалпы чат', ph: 'Билдирүү', send: 'Жөнөтүү', close: 'Жабуу', login: 'Жазуу үчүн Google аркылуу кириңиз', read: 'Азырынча окуу гана мүмкүн',
      empty: 'Азырынча тынч', first: 'Оюнчулар менен саламдашыңыз, биринчи болосуз', name: 'Чаттагы атыңыз', next: 'Улантуу', rules: 'Чаттын эрежелери', ok: 'Түшүндүм',
      play: '{n} оюнда', fresh: 'Жаңы билдирүүлөр', list: ['Билдирүүлөрдү бардык оюнчулар көрөт.', 'Телефон, дарек жана сырсөз жазбаңыз.', 'Акаарат, сөгүнүү жана жарнама болбосун.', 'Бирөөнүн билдирүүсү жакпадыбы? Аны басып, арызданыңыз.', 'Билдирүүлөр бир суткадан кийин өчөт.'],
      report: 'Арыздануу', del: 'Өчүрүү', ban: 'Чатты бир суткага жабуу', thanks: 'Рахмат, бул билдирүү сизге көрүнбөйт', author: 'оюндун автору', off: 'Байланыш жок',
      err: {login: 'Кайра кириңиз', ban: 'Сизге чат бир суткага жабылды', text: 'Билдирүү 200 белгиге чейин', name: 'Бул ат туура келбейт, башкасын тандаңыз', link: 'Чатка шилтеме жазууга болбойт', phone: 'Телефон номерин жазбаңыз', slow: 'Бир нече секунд күтүңүз', same: 'Муну жаздыңыз эле', net: 'Жөнөтүлгөн жок. Интернетти текшериңиз'}},
    en: {title: 'Global chat', ph: 'Message', send: 'Send', close: 'Close', login: 'Sign in with Google to write', read: 'Read only for now',
      empty: 'Quiet for now', first: 'Say hi to the players, you will be the first', name: 'Your name in the chat', next: 'Next', rules: 'Chat rules', ok: 'Got it',
      play: '{n} playing', fresh: 'New messages', list: ['All players see your messages.', 'Do not share your phone, address or passwords.', 'No insults, swearing or ads.', 'Bothered by a message? Tap it and report it.', 'Messages are deleted after a day.'],
      report: 'Report', del: 'Delete', ban: 'Block from chat for a day', thanks: 'Thanks, the message is hidden for you', author: 'game author', off: 'No connection',
      err: {login: 'Please sign in again', ban: 'You are blocked from the chat for a day', text: 'Up to 200 characters', name: 'This name is not allowed, choose another', link: 'Links are not allowed', phone: 'Do not share phone numbers', slow: 'Wait a few seconds', same: 'You already wrote that', net: 'Not sent. Check your internet'}}
  };
  const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };
  const host = (what, v) => { try { window.oshChatHost && window.oshChatHost(what, v === undefined ? '' : v); } catch (e) {} };
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const button = (cls, text, fn) => { const b = el('button', cls, text); b.type = 'button'; b.onclick = fn; return b; };

  let cfg = null, T = TEXT.ru, token = '', waiting = [], open = false, busy = false, sending = false, last = 0, admin = false, timer = 0, noteTimer = 0;
  let box, panel, list, foot, status, note, fresh;
  const shown = new Map(), muted = new Set(), READ = 'osh-drift-chat-read', RULES = 'osh-drift-chat-rules';

  const css = `
@font-face{font-family:OshChat;src:url(/assets/golos-latin.woff2) format("woff2");font-weight:400 900;font-display:swap;unicode-range:U+0000-00FF,U+2000-206F,U+20AC,U+2122}
@font-face{font-family:OshChat;src:url(/assets/golos-cyrillic.woff2) format("woff2");font-weight:400 900;font-display:swap;unicode-range:U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116}
@font-face{font-family:OshChat;src:url(/assets/golos-cyrillic-ext.woff2) format("woff2");font-weight:400 900;font-display:swap;unicode-range:U+0460-048F,U+0492-04AF,U+04B2-052F}
.oshchat{--ink:#f3f4f6;--dim:#a3a8b4;--panel:#181b21;--soft:#262a33;--gold:#fcd400;position:fixed;left:0;top:0;width:100%;height:100%;overflow:hidden;z-index:7;background:#0006;display:flex;justify-content:flex-end;font:400 15px/1.4 OshChat,"Segoe UI",Roboto,Arial,sans-serif;color:var(--ink);touch-action:manipulation}
.oshchat *{box-sizing:border-box}
.oshchat section{position:relative;width:min(430px,100%);height:100%;display:flex;flex-direction:column;background:var(--panel);padding-right:env(safe-area-inset-right);animation:oshchat .2s ease-out}
@keyframes oshchat{from{transform:translateX(48px);opacity:0}}
.oshchat header{display:flex;align-items:center;gap:10px;padding:0 4px 0 18px;height:52px;flex:none;border-bottom:1px solid #ffffff12}
.oshchat h2{margin:0;font-size:17px;font-weight:600;line-height:1.2}
.oshchat .state{flex:1;font-size:13px;color:var(--dim);display:flex;align-items:center;gap:6px;white-space:nowrap}
.oshchat .state::before{content:"";width:7px;height:7px;border-radius:50%;background:#3ddc78}
.oshchat .state:empty::before{display:none}
.oshchat .state.off{color:#ffb4a8}.oshchat .state.off::before{background:#ff6b57}
.oshchat button{font:inherit;font-weight:600;color:var(--ink);background:none;border:0;cursor:pointer;min-height:44px;padding:0 16px;border-radius:10px;-webkit-tap-highlight-color:transparent}
.oshchat button:focus-visible{outline:2px solid var(--gold);outline-offset:-2px}
.oshchat .x{width:48px;height:48px;padding:0;display:grid;place-items:center}
.oshchat .x svg{width:20px;height:20px;stroke:var(--dim);stroke-width:2.2;stroke-linecap:round;fill:none}
.oshchat ol{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;touch-action:pan-y;list-style:none;margin:0;padding:4px 16px 10px;display:flex;flex-direction:column;-webkit-overflow-scrolling:touch;scrollbar-width:thin;scrollbar-color:#454b58 transparent}
.oshchat ol::before{content:"";margin-top:auto}
.oshchat .m{align-self:flex-start;max-width:86%;margin-top:3px;cursor:pointer}
.oshchat .m.top{margin-top:12px}
.oshchat .m.me{align-self:flex-end}
.oshchat .who{display:flex;align-items:center;gap:7px;margin:0 0 4px 2px;font-size:13px;font-weight:600;line-height:1.3}
.oshchat .who span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.oshchat .plate{flex:none;font-style:normal;font-size:11px;line-height:15px;letter-spacing:.04em;color:#15171c;background:#f3f4f6;border-radius:3px;padding:0 5px 0 4px;border-left:4px solid #e8112d;font-variant-numeric:tabular-nums}
.oshchat .plate.boss{background:var(--gold);border-left:0;padding:0 6px;letter-spacing:0}
.oshchat .say{display:flow-root;margin:0;background:var(--soft);border-radius:12px;padding:7px 12px;overflow-wrap:anywhere;-webkit-user-select:text;user-select:text}
.oshchat .top .say{border-top-left-radius:4px}
.oshchat .me .say{background:var(--gold);color:#15171c;border-radius:12px}
.oshchat .me.top .say{border-top-right-radius:4px}
.oshchat .say time{float:right;margin:5px 0 0 10px;font-size:11px;line-height:1.3;color:var(--dim)}
.oshchat .me .say time{color:#574a00}
.oshchat .acts{display:flex;flex-wrap:wrap;gap:6px;margin-top:4px}
.oshchat .me .acts{justify-content:flex-end}
.oshchat .acts button{background:#ffffff14;font-size:14px;padding:0 14px}
.oshchat .acts .bad{color:#ff9d90}
.oshchat .empty{margin:auto;color:var(--dim);text-align:center;max-width:260px}
.oshchat .empty svg{display:block;width:44px;height:44px;margin:0 auto 10px;fill:#3a404c}
.oshchat .empty b{display:block;color:var(--ink);font-weight:600;margin-bottom:2px}
.oshchat .float{position:absolute;left:50%;transform:translateX(-50%);bottom:72px;display:flex;flex-direction:column;align-items:center;gap:8px;width:max-content;max-width:calc(100% - 32px)}
.oshchat .fresh{background:#3a404c;font-size:14px;min-height:38px;border-radius:19px;box-shadow:0 4px 14px #0007}
.oshchat .fresh[hidden]{display:none}
.oshchat .note{background:var(--ink);color:#15171c;border-radius:10px;padding:8px 14px;font-size:14px;font-weight:600;box-shadow:0 4px 14px #0007}
.oshchat .note:empty{display:none}
.oshchat form{flex:none;padding:6px 12px max(12px,env(safe-area-inset-bottom))}
.oshchat .field{display:flex;align-items:center;background:var(--soft);border-radius:14px;padding:4px;box-shadow:inset 0 0 0 1px transparent;transition:box-shadow .15s}
.oshchat .field:focus-within{box-shadow:inset 0 0 0 1.5px #6b7280}
.oshchat input{flex:1;min-width:0;height:44px;font:inherit;font-size:16px;color:inherit;background:none;border:0;outline:0;padding:0 12px;-webkit-user-select:text;user-select:text}
.oshchat input::placeholder{color:var(--dim);opacity:1}
.oshchat .left{font-size:12px;color:var(--dim);padding-right:8px;font-variant-numeric:tabular-nums}
.oshchat .go{background:var(--gold);color:#15171c;flex:none;transition:background .15s,color .15s}
.oshchat .go:disabled{background:#343945;color:#8b909c;cursor:default}
.oshchat .send{width:46px;padding:0;display:grid;place-items:center}
.oshchat .send svg{width:20px;height:20px;fill:currentColor}
.oshchat .wide{width:100%;min-height:48px;border-radius:14px;line-height:1.2}
.oshchat .rules{position:absolute;inset:0;background:var(--panel);padding:18px 22px;overflow:auto;touch-action:pan-y;display:flex;flex-direction:column}
.oshchat .rules ul{margin:10px 0 16px;padding:0;list-style:none}
.oshchat .rules li{padding:4px 0;color:#d6d9e0}
.oshchat .rules button{align-self:flex-start;min-width:150px;flex:none;border-radius:14px;min-height:48px}
.oshchat.typing section{width:100%;animation:none}
.oshchat.tight header{display:none}
.oshchat.tight form{padding:4px 8px 6px}
.oshchat.tight .float{bottom:62px}
@media(prefers-reduced-motion:reduce){.oshchat section{animation:none}}`;
  const BUBBLE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3h14a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3h-7l-5 4v-4H5a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3z"/></svg>';

  // ---------- сервер
  const askToken = () => new Promise(done => { waiting.push(done); if (waiting.length === 1) host('token'); setTimeout(() => done(token), 20000); });
  async function call(name, body, again) {
    const head = {apikey: cfg.key, 'Content-Type': 'application/json'};
    if (cfg.signed && !token) await askToken();
    if (token) head.Authorization = 'Bearer ' + token;
    const r = await fetch(cfg.url + '/rest/v1/rpc/' + name, {method: 'POST', headers: head, body: JSON.stringify(body)});
    if (r.status === 401 && token && !again) { token = ''; return call(name, body, true); }
    if (!r.ok) throw new Error(r.status);
    return r.json();
  }

  let fails = 0;
  async function poll() {
    if (!cfg || busy || document.hidden) return;
    busy = true;
    try {
      const d = await call('get_chat', {p_after: last}); fails = 0;
      admin = d.a;
      const end = open && low(); let gone = false, got = false;
      for (const m of d.m) { last = Math.max(last, m.i); if (!muted.has(m.i)) { if (open) { blankOff(); add(m); } shown.set(m.i, m); got = got || !m.me; } }
      for (const i of d.x) gone = shown.delete(i) || gone;
      while (shown.size > 150) { shown.delete(shown.keys().next().value); gone = true; }
      if (open) { if (gone) redraw(); state(); blank(); if (end) { if (d.m.length) bottom(); } else if (got) fresh.hidden = false; store.set(READ, last); }
      host('unread', open ? 0 : [...shown.values()].filter(m => !m.me && m.i > (+store.get(READ) || 0)).length);
    } catch (e) { fails = Math.min(6, fails + 1); if (open) state(true); }
    busy = false;
  }
  // База не отвечает: спрашиваем всё реже, чтобы не добить её
  function loop() { clearTimeout(timer); timer = setTimeout(async () => { await poll(); loop(); }, Math.max(open ? 6000 : 180000, fails && Math.min(300000, 10000 * 2 ** fails) * (0.7 + Math.random() * 0.6))); }

  // ---------- окно
  const bottom = () => { list.scrollTop = list.scrollHeight; };
  const blankOff = () => { const e = list.querySelector('.empty'); if (e) e.remove(); };
  const state = off => { status.className = 'state' + (off ? ' off' : ''); status.textContent = off ? T.off : cfg.playing > 0 ? T.play.replace('{n}', cfg.playing) : ''; };
  const say = text => { note.textContent = text; clearTimeout(noteTimer); noteTimer = setTimeout(() => { note.textContent = ''; }, 4000); };
  function blank() {
    const e = list.querySelector('.empty');
    if (shown.size && e) e.remove();
    if (!shown.size && !e) { const li = el('li', 'empty'); li.innerHTML = BUBBLE; li.append(el('b', '', T.empty), T.first); list.append(li); }
  }
  const low = () => list.scrollHeight - list.scrollTop - list.clientHeight < 60;
  // Подряд от одного игрока: имя и номер только над первым сообщением
  function add(m) {
    const old = [...list.querySelectorAll('.m')].pop(), was = old && shown.get(+old.dataset.i);
    list.append(row(m, !was || was.g !== m.g || was.n !== m.n || m.d - was.d > 300));
  }
  function redraw() { list.replaceChildren(); for (const m of shown.values()) add(m); blank(); }
  function row(m, top) {
    const li = el('li', 'm' + (m.me ? ' me' : '') + (top ? ' top' : '')), say = el('p', 'say'), at = new Date(m.d * 1000);
    li.dataset.i = m.i;
    if (top && !m.me) {
      const who = el('div', 'who'); who.append(el('span', '', m.n), m.a ? el('i', 'plate boss', T.author) : el('i', 'plate', m.g)); li.append(who);
    }
    say.append(m.t, el('time', '', String(at.getHours()).padStart(2, '0') + ':' + String(at.getMinutes()).padStart(2, '0')));
    li.append(say);
    li.onclick = e => { if (!e.target.closest('button') && !String(getSelection())) actions(li, m); };
    return li;
  }
  function actions(li, m) {
    const old = li.querySelector('.acts'); list.querySelectorAll('.acts').forEach(e => e.remove());
    if (old || !cfg.signed) return;
    const d = el('div', 'acts'), act = (name, body, text) => async () => {
      try { const r = await call(name, body); if (r.ok) { muted.add(m.i); shown.delete(m.i); redraw(); if (text) say(text); } else say(T.err[r.error] || T.err.net); } catch (e) { say(T.err.net); }
    };
    if (m.me || admin) d.append(button('bad', T.del, act('delete_chat', {p_id: m.i})));
    if (!m.me && admin) d.append(button('bad', T.ban, act('delete_chat', {p_id: m.i, p_ban: true})));
    if (!m.me && !admin) d.append(button('bad', T.report, act('report_chat', {p_id: m.i}, T.thanks)));
    li.append(d); d.scrollIntoView({block: 'nearest'});
  }

  function footer(askName) {
    foot.replaceChildren();
    if (!cfg.signed) { foot.append(cfg.login ? button('go wide', T.login, () => { close(); host('login'); }) : el('span', '', T.read)); return; }
    const input = el('input'); input.autocomplete = 'off'; input.enterKeyHint = askName ? 'next' : 'send'; input.maxLength = askName ? cfg.max : 200;
    input.placeholder = askName ? T.name : T.ph; input.setAttribute('aria-label', input.placeholder);
    const go = button('go' + (askName ? '' : ' send'), askName ? T.next : undefined); go.type = 'submit'; go.onclick = null;
    if (!askName) { go.setAttribute('aria-label', T.send); go.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 20.5 21.5 12 3 3.5l2.6 7L14 12l-8.4 1.5z"/></svg>'; }
    go.onpointerdown = e => e.preventDefault();            // клавиатура телефона не прячется после отправки
    if (touch) {
      // Фокус без прокрутки страницы: поле и так видно, окно чата само встаёт над клавиатурой
      input.addEventListener('touchend', e => { if (document.activeElement !== input && e.cancelable) { e.preventDefault(); input.focus({preventScroll: true}); } });
      input.onfocus = () => { box.classList.add('typing'); }; input.onblur = () => { box.classList.remove('typing'); settle(); };
    }
    const field = el('div', 'field'), left = el('span', 'left'), feel = () => { const n = input.value.trim().length; go.disabled = sending || n < 1; left.textContent = !askName && input.value.length > 160 ? 200 - input.value.length : ''; };
    input.oninput = feel; feel(); field.append(input, left, go); foot.append(field);
    foot.onsubmit = async e => {
      e.preventDefault();
      const v = input.value.replace(/\s+/g, ' ').trim(); if (!v || sending) return;
      if (askName) { if (v.length < 2) return say(T.err.name); cfg.name = v; host('name', v); footer(false); foot.querySelector('input').focus({preventScroll: true}); return; }
      sending = true; feel();
      try {
        const r = await call('send_chat', {p_name: cfg.name, p_body: v});
        if (r.ok) { input.value = ''; note.textContent = ''; await poll(); bottom(); }
        else { say(T.err[r.error] || T.err.net); if (r.error === 'name') { footer(true); foot.querySelector('input').focus({preventScroll: true}); } }
      } catch (x) { say(T.err.net); }
      sending = false; feel();
    };
  }

  // iPhone, показывая клавиатуру, сдвигает страницу и потом не всегда возвращает её: игра остаётся обрезанной.
  // Когда клавиатура закрыта, ставим страницу на место
  const touch = matchMedia('(pointer:coarse)').matches;
  let settling = [];
  function settle() {
    settling.forEach(clearTimeout);
    settling = [0, 80, 300, 700, 1300].map((t, n) => setTimeout(() => {
      if (box && box.isConnected && box.contains(document.activeElement) && document.activeElement.tagName === 'INPUT' || bar) return;
      const h = document.documentElement, b = document.body, v = window.visualViewport;
      if (n > 1 && v && v.scale === 1 && (v.offsetLeft > 1 || v.offsetTop > 1)) {      // страница «на месте», а экран всё ещё сдвинут: подтолкнуть
        const was = [h.style.cssText, b.style.cssText];
        h.style.overflow = 'auto'; b.style.width = 'calc(100% + 2px)'; b.style.height = 'calc(100% + 2px)'; window.scrollTo(1, 1); void b.offsetHeight;
        window.scrollTo(0, 0); h.style.cssText = was[0]; b.style.cssText = was[1];
      }
      h.scrollLeft = h.scrollTop = b.scrollLeft = b.scrollTop = 0; window.scrollTo(0, 0); fit();
    }, t));
  }

  function fit() {
    const v = window.visualViewport; if (!open || !v) return;
    const end = low();
    box.style.top = v.offsetTop + 'px'; box.style.height = v.height + 'px'; box.style.left = v.offsetLeft + 'px'; box.style.width = v.width + 'px'; box.classList.toggle('tight', v.height < 240);
    if (end) bottom();
    if (low()) fresh.hidden = true;
  }

  function show() {
    if (!document.getElementById('oshchat-css')) { const s = el('style', '', css); s.id = 'oshchat-css'; document.head.append(s); }
    box = el('div', 'oshchat'); panel = el('section'); list = el('ol'); foot = el('form'); status = el('span', 'state'); note = el('div', 'note'); fresh = button('fresh', T.fresh, () => { bottom(); fresh.hidden = true; }); fresh.hidden = true;
    list.onscroll = () => { if (low()) fresh.hidden = true; };
    const float = el('div', 'float'); float.append(fresh, note);
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true'); panel.setAttribute('aria-label', T.title);
    status.setAttribute('role', 'status'); note.setAttribute('role', 'alert');
    const head = el('header'), x = button('x', undefined, close); x.setAttribute('aria-label', T.close); x.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5 5 19"/></svg>';
    head.append(el('h2', '', T.title), status, x); panel.append(head, list, float, foot); box.append(panel);
    box.onclick = e => { if (e.target === box) close(); };
    // касания и клавиши чата не должны доходить до игры
    for (const k of ['keydown', 'keyup', 'keypress', 'touchstart', 'touchmove', 'touchend', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'wheel']) box.addEventListener(k, e => { if (k === 'keydown' && e.key === 'Escape') close(); e.stopPropagation(); }, {passive: true});
    document.body.append(box); open = true;
    redraw(); state(); footer(!cfg.name); fit(); bottom();
    if (!store.get(RULES)) {
      const r = el('div', 'rules'), ul = el('ul'); T.list.forEach(t => ul.append(el('li', '', t)));
      const ok = button('go', T.ok, () => { store.set(RULES, '1'); r.remove(); }); r.append(el('h2', '', T.rules), ul, ok); panel.append(r); ok.focus();
    }
    poll().then(() => { if (open) { blank(); bottom(); } }); loop();
  }
  function close() { if (!open) return; if (box.contains(document.activeElement)) document.activeElement.blur(); open = false; box.remove(); store.set(READ, last); host('unread', 0); host('closed'); const c = document.getElementById('canvas'); if (c) c.focus({preventScroll: true}); settle(); loop(); }

  // ---------- строка для чата комнаты в онлайн-заезде: появляется вверху экрана, сами сообщения рисует игра (online.gd)
  let bar = null, spot = null, hint = '';
  function placeBar() { const v = window.visualViewport; if (bar && v) { bar.style.top = v.offsetTop + 8 + 'px'; bar.style.left = v.offsetLeft + v.width / 2 + 'px'; bar.style.maxWidth = v.width - 16 + 'px'; } }
  function closeBar() {
    if (!bar) return; const b = bar; bar = null;
    if (b.contains(document.activeElement)) document.activeElement.blur(); b.remove();
    const c = document.getElementById('canvas'); if (c) c.focus({preventScroll: true}); settle(); host('typing', '0');
  }
  function line(ph) {
    if (ph) hint = ph;
    if (bar) { bar.querySelector('input').focus({preventScroll: true}); return; }
    if (!document.getElementById('oshline-css')) { const s = el('style', '', `
.oshline{position:fixed;top:8px;left:50%;transform:translateX(-50%);width:560px;max-width:calc(100% - 16px);z-index:7;display:flex;align-items:center;background:#14171dee;border-radius:12px;padding:4px;box-shadow:0 6px 22px #000a;font:400 16px/1.3 "Segoe UI",Roboto,Arial,sans-serif;color:#f3f4f6;touch-action:manipulation}
.oshline *{box-sizing:border-box}
.oshline input{flex:1;min-width:0;height:42px;font:inherit;color:inherit;background:none;border:0;outline:0;padding:0 12px;-webkit-user-select:text;user-select:text}
.oshline input::placeholder{color:#a3a8b4;opacity:1}
.oshline button{flex:none;width:44px;height:42px;padding:0;border:0;border-radius:9px;background:none;display:grid;place-items:center;cursor:pointer;-webkit-tap-highlight-color:transparent}
.oshline svg{width:20px;height:20px;fill:#15171c;stroke:none}
.oshline .send{background:#fcd400}
.oshline .x svg{fill:none;stroke:#a3a8b4;stroke-width:2.2;stroke-linecap:round}
.oshline button:focus-visible{outline:2px solid #fcd400;outline-offset:-2px}`); s.id = 'oshline-css'; document.head.append(s); }
    bar = el('form', 'oshline');
    const input = el('input'), go = el('button', 'send'), x = button('x', undefined, closeBar);
    input.maxLength = 90; input.autocomplete = 'off'; input.enterKeyHint = 'send'; input.placeholder = hint; input.setAttribute('aria-label', hint);
    go.type = 'submit'; go.setAttribute('aria-label', T.send); x.setAttribute('aria-label', T.close);
    go.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 20.5 21.5 12 3 3.5l2.6 7L14 12l-8.4 1.5z"/></svg>'; x.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5 5 19"/></svg>';
    go.onpointerdown = e => e.preventDefault();
    bar.append(input, go, x);
    bar.onsubmit = e => { e.preventDefault(); const v = input.value.replace(/\s+/g, ' ').trim(); closeBar(); if (v) host('room', v); };
    for (const k of ['keydown', 'keyup', 'keypress', 'touchstart', 'touchmove', 'touchend', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'wheel']) bar.addEventListener(k, e => { if (k === 'keydown' && e.key === 'Escape') closeBar(); e.stopPropagation(); }, {passive: true});
    document.body.append(bar); placeBar(); input.focus({preventScroll: true}); host('typing', '1');
  }
  // Касание кнопки чата: открыть строку прямо из касания, иначе айфон не покажет клавиатуру
  addEventListener('touchend', e => {
    const c = document.getElementById('canvas'), t = e.changedTouches[0]; if (!spot || !c || bar || open || e.target !== c) return;
    const r = c.getBoundingClientRect(), x = (t.clientX - r.left) / r.width, y = (t.clientY - r.top) / r.height;
    if (x >= spot[0] && x <= spot[2] && y >= spot[1] && y <= spot[3]) line();
  }, true);
  if (window.visualViewport) for (const k of ['resize', 'scroll']) visualViewport.addEventListener(k, placeBar);

  if (window.visualViewport) for (const k of ['resize', 'scroll']) visualViewport.addEventListener(k, fit);
  if (touch) addEventListener('orientationchange', settle);

  window.OshChat = {
    // c: {url, key, lang, name, max, signed, login}
    setup(c) {
      const was = cfg; cfg = c; T = TEXT[c.lang] || TEXT.ru; if (open) state();
      if (!c.signed) token = '';
      if (was && was.who !== c.who) { token = ''; shown.clear(); last = 0; }     // вошёл другой игрок: свои сообщения другие
      if (!was) { poll(); loop(); }
    },
    open(c) { this.setup(c); if (!open) show(); },
    line,
    hot(r, ph) { spot = r; if (ph) hint = ph; if (!r) closeBar(); },
    token(t) { token = t; waiting.splice(0).forEach(f => f(t)); },
    close
  };
})();
