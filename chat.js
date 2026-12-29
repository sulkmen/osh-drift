/* Общий чат в браузерной игре. Окно живёт поверх игры как обычная страница, поэтому работает клавиатура телефона.
   Открывает его скрипт игры game_chat.gd (autoload GameChat), он же даёт имя игрока и пропуск вошедшего.
   База: chat.sql. Мат, ссылки, телефоны и частые сообщения проверяет сервер. */
(() => {
  'use strict';
  if (window.OshChat) return;
  const TEXT = {
    ru: {title: 'Общий чат', ph: 'Сообщение', send: 'Отправить', close: 'Закрыть', login: 'Войти через Google, чтобы писать', read: 'Пока можно только читать',
      empty: 'Пока тихо. Напишите первым!', name: 'Ваше имя в чате', next: 'Дальше', rules: 'Правила чата', ok: 'Понятно',
      list: ['Сообщения видят все игроки.', 'Не пишите телефон, адрес и пароли.', 'Без оскорблений, мата и рекламы.', 'Мешает чужое сообщение? Нажмите на него и пожалуйтесь.', 'Через сутки сообщения удаляются.'],
      report: 'Пожаловаться', del: 'Удалить', ban: 'Закрыть чат на сутки', thanks: 'Спасибо, мы скрыли это сообщение у вас', author: 'автор игры', off: 'Нет связи',
      err: {login: 'Войдите ещё раз', ban: 'Вам закрыли чат на сутки', text: 'Сообщение до 200 знаков', name: 'Такое имя не подходит, выберите другое', link: 'Ссылки в чате нельзя', phone: 'Не пишите номера телефонов', slow: 'Подождите несколько секунд', same: 'Вы это уже написали', net: 'Не отправилось. Проверьте интернет'}},
    ky: {title: 'Жалпы чат', ph: 'Билдирүү', send: 'Жөнөтүү', close: 'Жабуу', login: 'Жазуу үчүн Google аркылуу кириңиз', read: 'Азырынча окуу гана мүмкүн',
      empty: 'Азырынча тынч. Биринчи болуп жазыңыз!', name: 'Чаттагы атыңыз', next: 'Улантуу', rules: 'Чаттын эрежелери', ok: 'Түшүндүм',
      list: ['Билдирүүлөрдү бардык оюнчулар көрөт.', 'Телефон, дарек жана сырсөз жазбаңыз.', 'Акаарат, сөгүнүү жана жарнама болбосун.', 'Бирөөнүн билдирүүсү жакпадыбы? Аны басып, арызданыңыз.', 'Билдирүүлөр бир суткадан кийин өчөт.'],
      report: 'Арыздануу', del: 'Өчүрүү', ban: 'Чатты бир суткага жабуу', thanks: 'Рахмат, бул билдирүү сизге көрүнбөйт', author: 'оюндун автору', off: 'Байланыш жок',
      err: {login: 'Кайра кириңиз', ban: 'Сизге чат бир суткага жабылды', text: 'Билдирүү 200 белгиге чейин', name: 'Бул ат туура келбейт, башкасын тандаңыз', link: 'Чатка шилтеме жазууга болбойт', phone: 'Телефон номерин жазбаңыз', slow: 'Бир нече секунд күтүңүз', same: 'Муну жаздыңыз эле', net: 'Жөнөтүлгөн жок. Интернетти текшериңиз'}},
    en: {title: 'Global chat', ph: 'Message', send: 'Send', close: 'Close', login: 'Sign in with Google to write', read: 'Read only for now',
      empty: 'Quiet for now. Be the first to write!', name: 'Your name in the chat', next: 'Next', rules: 'Chat rules', ok: 'Got it',
      list: ['All players see your messages.', 'Do not share your phone, address or passwords.', 'No insults, swearing or ads.', 'Bothered by a message? Tap it and report it.', 'Messages are deleted after a day.'],
      report: 'Report', del: 'Delete', ban: 'Block from chat for a day', thanks: 'Thanks, the message is hidden for you', author: 'game author', off: 'No connection',
      err: {login: 'Please sign in again', ban: 'You are blocked from the chat for a day', text: 'Up to 200 characters', name: 'This name is not allowed, choose another', link: 'Links are not allowed', phone: 'Do not share phone numbers', slow: 'Wait a few seconds', same: 'You already wrote that', net: 'Not sent. Check your internet'}}
  };
  const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };
  const host = (what, v) => { try { window.oshChatHost && window.oshChatHost(what, v === undefined ? '' : v); } catch (e) {} };
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const button = (cls, text, fn) => { const b = el('button', cls, text); b.type = 'button'; b.onclick = fn; return b; };

  let cfg = null, T = TEXT.ru, token = '', waiting = [], open = false, busy = false, sending = false, last = 0, admin = false, timer = 0, noteTimer = 0;
  let box, panel, list, foot, status, note;
  const shown = new Map(), muted = new Set(), READ = 'osh-drift-chat-read', RULES = 'osh-drift-chat-rules';

  const css = `
.oshchat{position:fixed;left:0;right:0;top:0;height:100%;z-index:7;background:#0008;display:flex;justify-content:flex-end;font:700 15px/1.35 Mont,"Segoe UI",Roboto,Arial,sans-serif;color:#fff;touch-action:manipulation}
.oshchat *{box-sizing:border-box}
.oshchat section{position:relative;width:min(480px,100%);height:100%;display:flex;flex-direction:column;background:#0a0b0d;border-left:4px solid #fcd400;box-shadow:0 0 34px #000c;animation:oshchat .18s ease-out}
@keyframes oshchat{from{transform:translateX(30px);opacity:0}}
@media(prefers-reduced-motion:reduce){.oshchat section{animation:none}}
.oshchat header{display:flex;align-items:center;gap:12px;padding:0 4px 0 16px;min-height:50px;border-bottom:1px solid #fff2}
.oshchat h2{margin:0;font-size:18px;line-height:1.2}
.oshchat header span{flex:1;font-size:13px;color:#ffb4a8}
.oshchat button{font:inherit;color:#fff;background:none;border:0;cursor:pointer;min-height:44px;padding:0 14px;border-radius:0}
.oshchat button:focus-visible,.oshchat input:focus-visible{outline:2px solid #fcd400;outline-offset:-2px}
.oshchat .x{width:48px;height:48px;padding:0;display:grid;place-items:center}
.oshchat .x svg{width:22px;height:22px;stroke:#fff;stroke-width:2.6;fill:none}
.oshchat ol{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;touch-action:pan-y;list-style:none;margin:0;padding:10px 16px;-webkit-overflow-scrolling:touch}
.oshchat li{padding:6px 0;overflow-wrap:anywhere;cursor:pointer}
.oshchat li p{margin:0;color:#f2f2f4;-webkit-user-select:text;user-select:text}
.oshchat li b{color:#fcd400}
.oshchat li.me b{color:#5fe08d}
.oshchat li small{font-size:12px;color:#a9abb3;margin-left:7px}
.oshchat li i{font-style:normal;font-size:12px;background:#fcd400;color:#111;padding:1px 7px;margin-left:7px}
.oshchat li div{display:flex;flex-wrap:wrap;gap:8px;margin-top:6px}
.oshchat li div button{border:1px solid #fff5;font-size:14px}
.oshchat .empty{margin:auto;color:#a9abb3;text-align:center;padding:24px 0;cursor:default}
.oshchat .note{position:absolute;left:12px;right:12px;bottom:66px;background:#2a2c33;border-left:4px solid #fcd400;padding:9px 12px;font-size:14px}
.oshchat .note:empty{display:none}
.oshchat form{display:flex;gap:8px;padding:9px 12px max(9px,env(safe-area-inset-bottom));border-top:1px solid #fff2}
.oshchat input{flex:1;min-width:0;height:46px;font:inherit;font-size:16px;color:#fff;background:#fff1;border:1px solid #fff4;border-radius:0;padding:0 12px;-webkit-user-select:text;user-select:text}
.oshchat input::placeholder{color:#a9abb3;opacity:1}
.oshchat .go{background:#fcd400;color:#111;min-height:46px}
.oshchat .go:disabled{opacity:.5}
.oshchat .send{width:54px;padding:0;display:grid;place-items:center}
.oshchat .send svg{width:22px;height:22px;fill:#111}
.oshchat .wide{flex:1;line-height:1.2}
.oshchat .rules{position:absolute;inset:0;background:#0a0b0d;padding:16px 20px;overflow:auto;touch-action:pan-y;display:flex;flex-direction:column}
.oshchat .rules ul{margin:10px 0 14px;padding-left:20px;font-size:15px}
.oshchat .rules li{padding:3px 0;cursor:default}
.oshchat .rules button{align-self:flex-start;min-width:150px;flex:none}
.oshchat.tight header{display:none}
.oshchat.tight form{padding:5px 8px}
.oshchat.tight ol{padding-top:4px;padding-bottom:4px}`;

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

  async function poll() {
    if (!cfg || busy || document.hidden) return;
    busy = true;
    try {
      const d = await call('get_chat', {p_after: last});
      admin = d.a;
      const low = open && list.scrollHeight - list.scrollTop - list.clientHeight < 60;
      for (const m of d.m) { last = Math.max(last, m.i); if (!muted.has(m.i)) { shown.set(m.i, m); if (open) list.append(row(m)); } }
      for (const i of d.x) forget(i);
      while (shown.size > 150) forget(shown.keys().next().value);
      if (open) { status.textContent = ''; blank(); if (low && d.m.length) bottom(); store.set(READ, last); }
      host('unread', open ? 0 : [...shown.values()].filter(m => !m.me && m.i > (+store.get(READ) || 0)).length);
    } catch (e) { if (open) status.textContent = T.off; }
    busy = false;
  }
  function loop() { clearTimeout(timer); timer = setTimeout(async () => { await poll(); loop(); }, open ? 4000 : 40000); }

  // ---------- окно
  const bottom = () => { list.scrollTop = list.scrollHeight; };
  const say = text => { note.textContent = text; clearTimeout(noteTimer); noteTimer = setTimeout(() => { note.textContent = ''; }, 4000); };
  function forget(i) { shown.delete(i); if (open) { const e = list.querySelector('[data-i="' + i + '"]'); if (e) e.remove(); } }
  function blank() { const e = list.querySelector('.empty'); if (shown.size && e) e.remove(); if (!shown.size && !e) list.append(el('li', 'empty', T.empty)); }
  function row(m) {
    const li = el('li', m.me ? 'me' : ''), p = el('p'), at = new Date(m.d * 1000);
    li.dataset.i = m.i;
    p.append(el('b', '', m.n));
    p.append(m.a ? el('i', '', T.author) : el('small', '', '#' + m.g));
    p.append(el('small', '', String(at.getHours()).padStart(2, '0') + ':' + String(at.getMinutes()).padStart(2, '0')));
    li.append(p, el('p', '', m.t));
    li.onclick = e => { if (!e.target.closest('button')) actions(li, m); };
    return li;
  }
  function actions(li, m) {
    const old = li.querySelector('div'); list.querySelectorAll('li div').forEach(e => e.remove());
    if (old || !cfg.signed) return;
    const d = el('div'), act = (name, body, text) => async () => {
      try { const r = await call(name, body); if (r.ok) { muted.add(m.i); forget(m.i); blank(); if (text) say(text); } else say(T.err[r.error] || T.err.net); } catch (e) { say(T.err.net); }
    };
    if (m.me || admin) d.append(button('', T.del, act('delete_chat', {p_id: m.i})));
    if (!m.me && admin) d.append(button('', T.ban, act('delete_chat', {p_id: m.i, p_ban: true})));
    if (!m.me && !admin) d.append(button('', T.report, act('report_chat', {p_id: m.i}, T.thanks)));
    li.append(d); d.scrollIntoView({block: 'nearest'});
  }

  function footer(askName) {
    foot.replaceChildren();
    if (!cfg.signed) { foot.append(cfg.login ? button('go wide', T.login, () => { close(); host('login'); }) : el('span', '', T.read)); return; }
    const input = el('input'); input.autocomplete = 'off'; input.enterKeyHint = askName ? 'next' : 'send'; input.maxLength = askName ? cfg.max : 200;
    input.placeholder = askName ? T.name : T.ph; input.setAttribute('aria-label', input.placeholder);
    const go = button('go' + (askName ? '' : ' send'), askName ? T.next : undefined); go.type = 'submit'; go.onclick = null;
    if (!askName) { go.setAttribute('aria-label', T.send); go.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 21 23 12 2 3v7l14 2-14 2z"/></svg>'; }
    go.onpointerdown = e => e.preventDefault();            // клавиатура телефона не прячется после отправки
    foot.append(input, go);
    foot.onsubmit = async e => {
      e.preventDefault();
      const v = input.value.replace(/\s+/g, ' ').trim(); if (!v || sending) return;
      if (askName) { if (v.length < 2) return say(T.err.name); cfg.name = v; host('name', v); footer(false); foot.querySelector('input').focus(); return; }
      sending = true; go.disabled = true;
      try {
        const r = await call('send_chat', {p_name: cfg.name, p_body: v});
        if (r.ok) { input.value = ''; note.textContent = ''; await poll(); bottom(); }
        else { say(T.err[r.error] || T.err.net); if (r.error === 'name') { footer(true); foot.querySelector('input').focus(); } }
      } catch (x) { say(T.err.net); }
      sending = false; go.disabled = false;
    };
  }

  function fit() {
    const v = window.visualViewport; if (!open || !v) return;
    const low = list.scrollHeight - list.scrollTop - list.clientHeight < 60;
    box.style.top = v.offsetTop + 'px'; box.style.height = v.height + 'px'; box.classList.toggle('tight', v.height < 240);
    if (low) bottom();
  }

  function show() {
    if (!document.getElementById('oshchat-css')) { const s = el('style', '', css); s.id = 'oshchat-css'; document.head.append(s); }
    box = el('div', 'oshchat'); panel = el('section'); list = el('ol'); foot = el('form'); status = el('span'); note = el('div', 'note');
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true'); panel.setAttribute('aria-label', T.title);
    status.setAttribute('role', 'status'); note.setAttribute('role', 'alert');
    const head = el('header'), x = button('x', undefined, close); x.setAttribute('aria-label', T.close); x.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5 5 19"/></svg>';
    head.append(el('h2', '', T.title), status, x); panel.append(head, list, note, foot); box.append(panel);
    box.onclick = e => { if (e.target === box) close(); };
    // касания и клавиши чата не должны доходить до игры
    for (const k of ['keydown', 'keyup', 'keypress', 'touchstart', 'touchmove', 'touchend', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'wheel']) box.addEventListener(k, e => { if (k === 'keydown' && e.key === 'Escape') close(); e.stopPropagation(); }, {passive: true});
    document.body.append(box); open = true;
    for (const m of shown.values()) list.append(row(m));
    footer(!cfg.name); fit(); bottom();
    if (!store.get(RULES)) {
      const r = el('div', 'rules'), ul = el('ul'); T.list.forEach(t => ul.append(el('li', '', t)));
      const ok = button('go', T.ok, () => { store.set(RULES, '1'); r.remove(); }); r.append(el('h2', '', T.rules), ul, ok); panel.append(r); ok.focus();
    }
    poll().then(() => { if (open) { blank(); bottom(); } }); loop();
  }
  function close() { if (!open) return; open = false; box.remove(); store.set(READ, last); host('unread', 0); host('closed'); const c = document.getElementById('canvas'); if (c) c.focus(); loop(); }

  if (window.visualViewport) for (const k of ['resize', 'scroll']) visualViewport.addEventListener(k, fit);

  window.OshChat = {
    // c: {url, key, lang, name, max, signed, login}
    setup(c) {
      const was = cfg; cfg = c; T = TEXT[c.lang] || TEXT.ru;
      if (!c.signed) token = '';
      if (was && was.who !== c.who) { token = ''; shown.clear(); last = 0; }     // вошёл другой игрок: свои сообщения другие
      if (!was) { poll(); loop(); }
    },
    open(c) { this.setup(c); if (!open) show(); },
    token(t) { token = t; waiting.splice(0).forEach(f => f(t)); },
    close
  };
})();
