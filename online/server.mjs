// Сервер онлайн-режима Osh Drift. Node 18+, нужен только пакет ws. Ставится скриптом install.sh.
// Открытые серверы «Ош 1…8» и свои комнаты по коду, до 50 человек в каждой. Ничего не пишет на диск: ни имён, ни сообщений, ни адресов.
import http from 'node:http';
import {watchFile} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {WebSocketServer} from 'ws';

const E = process.env, PORT = +E.PORT || 8787;
const ORIGINS = (E.ORIGINS || 'https://oshdrift.com.kg,https://www.oshdrift.com.kg').split(',');
const SUPA_URL = E.SUPA_URL || 'https://qhupzfeaqykkrtfymxqj.supabase.co', SUPA_KEY = E.SUPA_KEY || 'sb_publishable_x5c4jYgrVuYkznPbvlxRCg_bZcRBgAI';
const OPEN = +E.OPEN || 8, SEATS = +E.SEATS || 50, PRIVATE = +E.PRIVATE || 80, TOTAL = +E.TOTAL || 600, PER_IP = +E.PER_IP || 250;
// Границы карты Оша с запасом: место за ними не принимаем (location.json → bounds)
const MAP = [-3116, -1508, 2036, 1900];
const STATE = 19, TICK = 50, IDLE = 25000, NEAR = 380, FAR_EVERY = 2500, AWAY = 5 * 60000, SILENCE = 10 * 60000, VOTES = 4;
// ГАИ: игроки-инспекторы ловят гонщиков за скорость и дрифт. Скорости в м/с, расстояния в метрах, время в мс
const SPEED = 90, LIMIT = (SPEED + 4) / 3.6, RADAR = 80, RADAR_TIME = 1300, SEEN = 200, HIDE = 12000, HOLD = 14, HOLD_TIME = 4000, REST = 20000, LEAP = 6000, DRIFT_FINE = 400, BONUS = 300, SAME = 180000, STEP_MS = 200;
// Предел заработка за час: у игрока и у всех игроков с одного адреса (у мобильного оператора адрес общий, поэтому он больше)
const HOUR = 3600000, EARN = 9000, EARN_IP = 60000, AFK_WAY = 150;
// Голос: пакеты по 60 мс только пересылаем, нигде не храним. На открытом сервере слышно рядом, в своей комнате везде
const VOICE_SIZE = 365, VOICE_FAR = 70, VOICE_MANY = 4, VOICE_RATE = 24;

// ---------- имя: те же правила, что в чате (chat.sql)
const LATIN = {'ё': 'е', a: 'а', e: 'е', o: 'о', p: 'р', c: 'с', x: 'х', y: 'у', k: 'к', m: 'м', t: 'т', b: 'в', h: 'н', 0: 'о', 3: 'з', '@': 'а'};
const BAD = [/^(на|по|о|ни|до|за|вы|от|при|а|не)?ху[йеяию]/, /^(за|вы|у|на|по|от|до|под|раз|съ|въ|об|долбо|разъ|при|недо)?еб(а[лнтш]|ан|и|л[аиоя]|н[уиоя]|у[тчщ]|ыв|е[тнм]|ок|о[пш])/, /пизд/, /^бля([дт]|$|ха)/,
  /^мудак|^мудил|^мудо/, /^пид[оа]р|^педик/, /^сук[аиуо]?$|^сучк|^сучар/, /^г[ао]ндон|^шлюх|^проститут|^залуп|^дроч|^шалав|^чмо$|^ублюд|^мраз/,
  /^с[иы]кт|^с[иы]г[еи]й|^с[иы]г[еи]м|^с[иы]гип|^с[иы]кей|^кота[кг]|^котог|^котунд?у?$|^көт([үо]|$)/, /^жалап|^жалеп|^энеңди|^эненди|^амыңды|^амынды|^аминди|^джалап|д[оа]лба?[йо]*[её]б/];
const BAD_LATIN = /(fuck|bitch|nigg|pussy)|^(shit|cunt|dick|suka|blya|blyat|siktir|sikt)/;
const OWNER = /(isakov ?games|исаков ?геймс|admin|админ|moder|модер|support|поддержк|osh ?drift|ош ?дрифт)/;
function cleanName(v) {
  let s = String(v || '').replace(/[\p{C}\p{Z}\s]+/gu, ' ').trim();
  s = [...s].slice(0, 12).join('');
  if (s.length < 2 || OWNER.test(s.toLowerCase()) || /\.(com|ru|kg|kz|net|org|me|gg|io)\b|https?:|t\.me|(\d[ ()+.\-]*){9,}/i.test(s)) return '';
  return mask(s);
}
function mask(s) {
  return s.split(' ').map(w => {
    const low = w.toLowerCase(), n = [...low].map(c => LATIN[c] || c).join('').replace(/[^\p{L}\p{N}]/gu, '');
    return BAD.some(r => r.test(n)) || BAD_LATIN.test(low) ? [...w][0] + '***' : w;
  }).join(' ');
}
// ---------- сообщение в чат комнаты: те же правила, что в общем чате
function cleanText(v) {
  const s = String(v || '').replace(/[\p{Cc}\p{Cf}\p{Z}\s]+/gu, ' ').trim();
  if (!s || [...s].length > 90) return {error: 'text'};
  if (/(https?:|www\.|t\.me|wa\.me|[\p{L}\p{N}]\.(com|ru|kg|kz|net|org|me|gg|io|link|site|xyz)(?![\p{L}\p{N}]))/iu.test(s) || /@[\p{L}\p{N}_]{4,}/u.test(s)) return {error: 'link'};
  if (/(\d[ ()+.\-]*){9,}/.test(s)) return {error: 'phone'};
  return {text: mask(s)};
}
const COPS = +E.COPS || 5;      // мест в ГАИ на открытом сервере
const copsMax = (r, n) => r.open ? COPS : Math.min(COPS, Math.max(1, Math.floor(n / 2)));
const copPlace = r => [...r.list.values()].filter(q => q.cop).length < copsMax(r, r.list.size + 1);
const num = (v, max) => { v = Math.trunc(Number(v)); return v >= 0 && v <= max ? v : 0; };

// Грязь и вмятины: [грязь, перед, зад, левый борт, правый борт] в процентах. Те же мойки и мастерские, что в игре (services.json)
const PLACES = {wash: [[272.7, -12.6, 6.0], [-1180.0, -166.0, 6.5], [-526.0, 283.0, 6.5], [985.0, 62.0, 6.5]], fix: [[322.5, -12.0, 6.0], [214.0, -12.0, 6.0], [-1055.0, -24.0, 6.5], [-484.0, -487.0, 6.5], [-868.0, 556.0, 6.5]]};
const wearOf = s => Array.isArray(s) && s.length === 5 ? s.map(v => num(v, 100)) : [0, 0, 0, 0, 0];
const near = (p, kind) => PLACES[kind].some(([x, y, r]) => Math.hypot(p.px - x, p.py - y) < r + 8);
const rooms = new Map(), all = new Set(), kicked = new Map();
const makeRoom = (code, open) => { const r = {code, open, list: new Map(), hot: false}; rooms.set(code, r); return r; };
for (let i = 1; i <= OPEN; i++) makeRoom('s' + i, true);

const text = (p, m) => { try { p.ws.send(JSON.stringify(m)); } catch (e) {} };
const tell = (room, m, skip) => { const s = JSON.stringify(m); for (const q of room.list.values()) if (q !== skip) try { q.ws.send(s); } catch (e) {} };
const refuse = (ws, why) => { try { ws.send(JSON.stringify({t: 'no', why})); ws.close(4000, why); } catch (e) {} };

// Кому что уже отправлено: [место, время по часам отправителя, наименьшая задержка]. Тот же счёт, что в игре (online.gd → _state)
function frame(p, list) {
  const now = Date.now(), out = [];
  for (const q of list) {
    const had = p.sent.get(q.id), st = q.state;
    if (!had) { p.sent.set(q.id, {st, at: now, lag: 0}); out.push([q.id, st]); continue; }
    const step = (st.readUInt16LE(17) - had.st.readUInt16LE(17)) & 0xffff;
    if (step <= 32768) {
      if (!p.smooth) { const f = freeze(had.st, now - had.at - had.lag); if (f) { out.push([q.id, f]); had.lag = Math.min(had.lag + 4, now - had.at); } }
      had.at += step; had.lag = Math.min(had.lag + 4, now - had.at); had.st = st;
    }
    out.push([q.id, st]);
  }
  const b = Buffer.allocUnsafe(2 + out.length * (STATE + 1)); b[0] = 2; b[1] = out.length;
  out.forEach(([id, st], i) => { b[2 + i * (STATE + 1)] = id; st.copy(b, 3 + i * (STATE + 1)); });
  return b;
}
// В игре 0.3.0 чужая машина при каждом новом месте отскакивала назад. Перед новым местом шлём «стоит там, где её сейчас видно», тогда отскока нет.
// Новым версиям (поле z в «hi») это не нужно
function freeze(st, ms) {
  const vx = st.readInt16LE(11) / 100, vy = st.readInt16LE(13) / 100; if (Math.hypot(vx, vy) < 0.3) return null;
  const t = Math.max(0, Math.min(1.4, ms / 1000)), yaw = st.readInt8(15) / 40, u = Math.min(t, 0.7), a = yaw * u;
  let x = st.readFloatLE(1), y = st.readFloatLE(5);
  if (Math.abs(a) < 0.002) { x += vx * t; y += vy * t; } else {
    const s = Math.sin(a), c = Math.cos(a), k = t - u;
    x += (vx * s - vy * (1 - c)) / yaw + (vx * c - vy * s) * k; y += (vy * s + vx * (1 - c)) / yaw + (vx * s + vy * c) * k;
  }
  let h = st.readInt16LE(9) / 32767 * Math.PI + a; h = Math.atan2(Math.sin(h), Math.cos(h));
  const b = Buffer.from(st); b.writeFloatLE(x, 1); b.writeFloatLE(y, 5); b.writeInt16LE(Math.round(h / Math.PI * 32767), 9); b.writeInt16LE(0, 11); b.writeInt16LE(0, 13);
  return b;
}

function leave(p) {
  if (!p.room) return;
  const r = p.room; p.room = null; r.list.delete(p.id); p.sent.clear(); p.sentTo.clear();
  for (const q of r.list.values()) { q.sentTo.delete(p.id); q.sent.delete(p.id); q.mutedBy.delete(p.id); q.deaf.delete(p.id); q.ears.delete(p.id); }
  if (r.list.size) tell(r, {t: '-', id: p.id}); else if (!r.open) rooms.delete(r.code);
}

// Место на полном сервере: освобождает тот, кто дольше всех стоит, но не меньше пяти минут
function makePlace(r) {
  if (r.list.size < SEATS) return true;
  const now = Date.now(); let old = null;
  for (const q of r.list.values()) if (now - q.moved > AWAY && (!old || q.moved < old.moved)) old = q;
  if (!old) return false;
  leave(old); refuse(old.ws, 'away'); return true;
}

function hello(p, m) {
  if (p.room) return;
  if (m.v !== 2) return refuse(p.ws, 'old');
  const until = kicked.get(p.ip + '|' + cleanName(m.n)); if (until > Date.now()) return refuse(p.ws, 'kick');
  if ([...all].filter(q => q.room).length >= TOTAL) return refuse(p.ws, 'full');
  let r = null; const code = String(m.room || '');
  if (/^(\d{4}|s\d+)$/.test(code)) {
    r = rooms.get(code);
    if (!r && m.back && /^\d{4}$/.test(code) && rooms.size < OPEN + PRIVATE) r = makeRoom(code, false);
    if (!r) return refuse(p.ws, 'room');
    if (!makePlace(r)) return refuse(p.ws, 'packed');
  } else if (m.make) {
    if (rooms.size >= OPEN + PRIVATE) return refuse(p.ws, 'full');
    let c; do c = String(1000 + Math.floor(Math.random() * 9000)); while (rooms.has(c));
    r = makeRoom(c, false);
  } else {
    // Быстрая игра: туда, где людей больше, но ещё просторно
    const open = [...rooms.values()].filter(q => q.open && q.list.size < SEATS);
    if (m.k) { const free = open.filter(copPlace); if (free.length) open.splice(0, open.length, ...free); }
    r = open.filter(q => q.list.size < SEATS * 0.9).sort((a, b) => b.list.size - a.list.size)[0] || open.sort((a, b) => a.list.size - b.list.size)[0];
    if (!r) r = [...rooms.values()].filter(q => q.open).find(makePlace);
    if (!r) return refuse(p.ws, 'full');
  }
  p.smooth = m.z === 1;
  const cop = !!m.k && (!!m.back || copPlace(r));
  let id = 1; while (r.list.has(id)) id++;
  Object.assign(p, {id, room: r, moved: Date.now(), cop, want: null, radar: 0, hold: 0, rest: 0, leap: 0, card: {id, k: cop ? 1 : 0, n: cleanName(m.n), c: num(m.c, 99), p: num(m.p, 99), f: num(m.f, 9), r: num(m.r, 99), g: String(m.g || '').replace(/\D/g, '').slice(0, 2), b: String(m.b || '').replace(/[^0-9A-Z]/g, '').slice(0, 6), ...(/^[0-9a-f]{11}\d\d$/.test(m.u) ? {u: m.u} : {}), ...(num(m.h, 99) > 0 ? {h: num(m.h, 99)} : {}), ...(num(m.fr, 50) > 0 ? {fr: num(m.fr, 50)} : {}), ...(!cop && num(m.st, 30) > 0 ? {st: num(m.st, 30)} : {}), s: cop ? [0, 0, 0, 0, 0] : wearOf(m.s)}});
  const who = [...r.list.values()]; r.list.set(id, p);
  text(p, {t: 'in', id, k: cop ? 1 : 0, room: r.code, open: r.open, max: SEATS, who: who.map(q => q.want ? {...q.card, w: [q.want.why, q.want.v, q.want.sum]} : q.card)});
  const now = who.filter(q => q.state); if (now.length) { p.ws.send(frame(p, now)); for (const q of now) p.sentTo.set(q.id, Date.now()); }
  tell(r, {t: '+', ...p.card}, p);
}

// Писать могут вошедшие через Google. Пропуск проверяет Supabase (функция room_chat_pass), там же видно, не закрыт ли чат и кто автор игры
async function auth(p, token) {
  let why = 'login', j = {};
  try {
    const r = await fetch(SUPA_URL + '/rest/v1/rpc/room_chat_pass', {method: 'POST', headers: {apikey: SUPA_KEY, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'}, body: '{}', signal: AbortSignal.timeout(8000)});
    j = r.ok ? await r.json() : {}; if (j.ok) why = ''; else if (j.error) why = j.error;
  } catch (e) { why = 'net'; }
  p.talk = !why; p.why = why; p.boss = !why && !!j.admin;
  if (why && why !== 'ban') p.pass = null;
  if (p.boss) text(p, {t: 'boss'});
}

async function say(p, x) {
  if (p.pass) await p.pass;
  if (!p.room) return;
  const no = why => text(p, {t: 'err', why}), now = Date.now();
  if (!p.talk) return no(p.why || 'login');
  if (p.silent > now) return no('quiet');
  p.said = p.said.filter(q => now - q.at < 30000);
  if (!p.boss && (p.said.length >= 8 || p.said.some(q => now - q.at < 1500))) return no('slow');
  const c = cleanText(x); if (c.error) return no(c.error);
  if (p.said.some(q => q.x === c.text)) return no('same');
  p.said.push({at: now, x: c.text});
  tell(p.room, {t: 'say', id: p.id, x: c.text, ...(p.boss && {a: 1})});
}

// Говорить, как и писать, могут вошедшие через Google, кому не закрыли чат
async function mic(p, on) {
  if (!on) { p.mic = false; return; }
  if (p.pass) await p.pass;
  if (!p.room) return;
  if (!p.talk) return text(p, {t: 'err', why: p.why || 'login', mic: 1});
  if (p.silent > Date.now()) return text(p, {t: 'err', why: 'quiet', mic: 1});
  p.mic = true; text(p, {t: 'mic'});
}

function voice(p, m) {
  const now = Date.now();
  if (now - p.v0 > 1000) { p.v0 = now; p.vn = 0; }
  if (++p.vn > VOICE_RATE) { if (p.vn > 120) p.ws.close(4002, 'fast'); return; }
  if (!p.room || !p.mic || m.length !== VOICE_SIZE) return;
  if (p.silent > now) { p.mic = false; return text(p, {t: 'err', why: 'quiet', mic: 1}); }
  p.moved = now;                                  // кто разговаривает, тот не отошёл
  const out = Buffer.allocUnsafe(VOICE_SIZE + 1); out[0] = 3; out[1] = p.id; m.copy(out, 2, 1);
  for (const q of p.room.list.values()) {
    if (q === p || !q.hear || q.deaf.has(p.id) || q.ws.bufferedAmount > 24576) continue;
    if (p.room.open && (!q.state || !p.state || Math.hypot(q.px - p.px, q.py - p.py) > VOICE_FAR)) continue;
    // Одновременно слышно не больше четырёх: иначе каша и лишний трафик
    for (const [id, t] of q.ears) if (now - t > 500) q.ears.delete(id);
    if (!q.ears.has(p.id) && q.ears.size >= VOICE_MANY) continue;
    q.ears.set(p.id, now); try { q.ws.send(out); } catch (e) {}
  }
}

// Износ видят все в комнате. Стать чище можно только на мойке, целее только в мастерской
function wear(p, s) {
  const now = Date.now(); if (now - p.wore < 2000 || p.cop || !p.state) return;
  p.wore = now;
  const was = p.card.s, to = wearOf(s), wash = near(p, 'wash'), fix = near(p, 'fix');
  const out = to.map((v, i) => v >= was[i] || (i ? fix : wash) ? v : was[i]);
  if (out.every((v, i) => v === was[i])) return;
  p.card.s = out; tell(p.room, {t: 'wear', id: p.id, s: out}, p);
}

function word(p, j) {
  if (j.t === 'hi') return hello(p, j);
  if (!p.room) return;
  if (j.t === 'auth' && !p.pass) p.pass = auth(p, String(j.k || ''));
  if (j.t === 'say') say(p, j.x);
  if (j.t === 'mic') mic(p, !!j.on);
  if (j.t === 'hear') p.hear = !!j.on;
  if (j.t === 'wear') wear(p, j.s);
  const q = p.room.list.get(num(j.id, 255)); if (!q || q === p) return;
  if (j.t === 'mute') { if (j.on) p.deaf.add(q.id); else p.deaf.delete(q.id); }
  // Четверо вошедших скрыли игрока: он десять минут молчит для всех
  if (j.t === 'mute' && p.talk && !q.boss) { if (j.on) q.mutedBy.add(p.id); else q.mutedBy.delete(p.id); if (q.mutedBy.size >= VOTES) { q.silent = Date.now() + SILENCE; q.mutedBy.clear(); } }
  if (j.t === 'kick' && p.boss && !q.boss) { kicked.set(q.ip + '|' + q.card.n, Date.now() + 3600000); leave(q); refuse(q.ws, 'kick'); }
}

function state(p, m) {
  const now = Date.now();
  if (now - p.t0 > 1000) { p.t0 = now; p.n = 0; }
  if (++p.n > 14) { if (p.n > 60) p.ws.close(4002, 'fast'); return; }
  if (!p.room || m.length !== STATE + 1 || m[0] !== 1) return;
  const x = m.readFloatLE(2), y = m.readFloatLE(6); if (!(x > MAP[0] && y > MAP[1] && x < MAP[2] && y < MAP[3])) return;      // и «не число» сюда же
  if (!p.state || Math.hypot(x - p.x, y - p.y) > 3) { p.moved = now; p.x = x; p.y = y; }
  if (p.state && Math.hypot(x - p.px, y - p.py) > 90 + (now - p.stamp) / 1000 * 90) p.leap = now;      // «К нему»: сразу после прыжка не ловим
  if (p.want && p.state) p.way += Math.min(30, Math.hypot(x - p.px, y - p.py));
  p.state = Buffer.from(m.subarray(1)); p.px = x; p.py = y; p.stamp = now; p.fresh = true; p.room.hot = true;
}

// Десять раз в секунду: каждому свежие машины рядом с ним, а дальние реже, только для карты и списка
function tick() {
  const now = Date.now();
  for (const r of rooms.values()) {
    if (!r.hot) continue; r.hot = false;
    const list = [...r.list.values()].filter(q => q.state); let later = false;
    for (const p of r.list.values()) {
      if (p.ws.bufferedAmount > 65536) continue;       // у телефона плохая связь: не копим старое
      const out = [];
      for (const q of list) {
        if (q === p) continue;
        const was = p.sentTo.get(q.id) || 0; if (was >= q.stamp) continue;
        if (p.state && Math.hypot(q.px - p.px, q.py - p.py) > NEAR && now - was < FAR_EVERY) { later = true; continue; }
        out.push(q); p.sentTo.set(q.id, now);
      }
      if (out.length) try { p.ws.send(frame(p, out)); } catch (e) {}
    }
    if (later) r.hot = true;
  }
}

// Где машина сейчас: последнее присланное место плюс скорость
function look(p, now) {
  const b = p.state, vx = b.readInt16LE(11) / 100, vy = b.readInt16LE(13) / 100, t = Math.min(1.2, (now - p.stamp) / 1000), v = Math.hypot(vx, vy);
  const h = b.readInt16LE(9) / 32767 * Math.PI, along = vx * Math.cos(h) + vy * Math.sin(h), side = Math.abs(-vx * Math.sin(h) + vy * Math.cos(h));
  return {p, x: p.px + vx * t, y: p.py + vy * t, v, low: b[0] & 4, drift: v > 7 && along > 0 && side / v > 0.35};
}
const fine = v => { const over = v * 3.6 - SPEED; return over <= 20 ? 300 : over <= 40 ? 500 : 1000; };

// Радар, погоня и штрафы. Нарушил рядом с ГАИ: в розыске. Инспектор продержался рядом четыре секунды: штраф. Двенадцать секунд никого из ГАИ поблизости: ушёл
function police() {
  const now = Date.now();
  for (const r of rooms.values()) {
    const all = [...r.list.values()].filter(q => q.state), cops = all.filter(q => q.cop).map(q => look(q, now));
    for (const p of all) {
      if (p.cop || (!cops.length && !p.want)) continue;
      const me = look(p, now); let best = null, d = 1e9;
      for (const c of cops) { const q = c.low !== me.low ? 1e9 : Math.hypot(c.x - me.x, c.y - me.y); if (q < d) { d = q; best = c.p; } }
      const calm = best && now - best.leap > LEAP, bad = me.v > LIMIT ? 'speed' : me.drift ? 'drift' : '';
      if (d < RADAR && calm && bad && now > p.rest) {
        p.radar += STEP_MS;
        const sum = bad === 'speed' ? fine(me.v) : DRIFT_FINE, kmh = Math.round(me.v * 3.6);
        if (!p.want && p.radar >= RADAR_TIME) { p.want = {why: bad, v: kmh, sum, seen: now}; p.hold = 0; tell(r, {t: 'want', id: p.id, by: best.id, w: [bad, kmh, sum]}); }
        else if (p.want && sum > p.want.sum) { Object.assign(p.want, {why: bad, v: kmh, sum}); tell(r, {t: 'want', id: p.id, by: best.id, w: [bad, kmh, sum]}); }
      } else p.radar = Math.max(0, p.radar - STEP_MS);
      if (!p.want) continue;
      if (d < SEEN) p.want.seen = now;
      const was = p.hold;
      p.hold = d < HOLD && calm ? Math.min(1, p.hold + STEP_MS / HOLD_TIME * (me.v < 3 ? 2 : 1)) : Math.max(0, p.hold - STEP_MS / 6000);
      if (d < HOLD && best) p.holder = best.id;
      if (p.hold >= 1 && r.list.has(p.holder)) {
        const c = r.list.get(p.holder), key = p.ip + p.card.n, again = now - (c.paid.get(key) || 0) < SAME;      // одного и того же по кругу: четверть
        c.paid.set(key, now); if (c.paid.size > 60) c.paid.delete(c.paid.keys().next().value);
        tell(r, {t: 'free', id: p.id, why: 'fine', by: c.id, sum: p.want.sum, pay: pay(c, again ? p.want.sum >> 2 : p.want.sum, now)}); calmDown(p, now);
      } else if (now - p.want.seen > HIDE) {
        // Уйти можно, только если правда ехал: стоянка у выхода не считается
        const again = now - p.bonus < SAME || p.way < AFK_WAY; p.bonus = now;
        tell(r, {t: 'free', id: p.id, why: 'gone', pay: again ? 0 : pay(p, BONUS, now)}); calmDown(p, now);
      } else if (p.hold !== was) { const m = {t: 'bar', id: p.id, q: +p.hold.toFixed(2)}; text(p, m); const c = r.list.get(p.holder); if (c) text(c, m); }
    }
  }
}
// Награду считает только сервер. Больше предела за час не платим, переход на другой сервер и новый вход счёт не обнуляют
const purse = new Map();
function pay(p, sum, now) {
  const mine = purse.get(p.ip + '|' + (p.card.n || p.id)) || {t: now, s: 0}, home = purse.get(p.ip) || {t: now, s: 0};
  for (const q of [mine, home]) if (now - q.t > HOUR) { q.t = now; q.s = 0; }
  const out = Math.max(0, Math.min(sum, EARN - mine.s, EARN_IP - home.s)); mine.s += out; home.s += out;
  purse.set(p.ip + '|' + (p.card.n || p.id), mine); purse.set(p.ip, home); return out;
}
function calmDown(p, now) { p.want = null; p.way = 0; p.radar = 0; p.hold = 0; p.rest = now + REST; }

function sweep() {
  const now = Date.now();
  for (const p of all) if (now - p.at > (p.room ? IDLE : 10000)) { leave(p); p.ws.terminate(); }
  for (const [ip, t] of kicked) if (t < now) kicked.delete(ip);
  for (const [k, q] of purse) if (now - q.t > HOUR) purse.delete(k);
}

const server = http.createServer((q, r) => {
  const o = q.headers.origin; if (ORIGINS.includes(o)) r.setHeader('Access-Control-Allow-Origin', o);
  r.setHeader('Vary', 'Origin'); r.setHeader('Cache-Control', 'no-store'); r.setHeader('Content-Type', 'application/json');
  if (q.url === '/servers') return r.end(JSON.stringify({max: SEATS, list: [...rooms.values()].filter(x => x.open).map(x => ({id: x.code, p: x.list.size, c: [...x.list.values()].filter(q => q.cop).length, cm: COPS}))}));
  if (q.url === '/health') return r.end(JSON.stringify({ok: true, players: [...all].filter(p => p.room).length, rooms: rooms.size, up: Math.round(process.uptime()), mb: Math.round(process.memoryUsage().rss / 1048576), load: +load.toFixed(3)}));
  r.statusCode = 404; r.end('{}');
});
const wss = new WebSocketServer({noServer: true, maxPayload: 4096, perMessageDeflate: false});
server.on('upgrade', (q, sock, head) => {
  sock.on('error', () => {});
  const ip = String(q.headers['x-forwarded-for'] || '').split(',').pop().trim() || q.socket.remoteAddress || '';
  let same = 0; for (const p of all) if (p.ip === ip) same++;
  if (q.url !== '/ws' || !ORIGINS.includes(q.headers.origin) || same >= PER_IP) { sock.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return; }
  wss.handleUpgrade(q, sock, head, ws => {
    const p = {ws, ip, id: 0, room: null, card: null, state: null, x: 0, y: 0, px: 0, py: 0, stamp: 0, at: Date.now(), moved: 0, t0: 0, n: 0, said: [], talk: false, boss: false, pass: null, silent: 0, cop: false, want: null, radar: 0, hold: 0, holder: 0, wore: 0, rest: 0, leap: 0, bonus: 0, way: 0, paid: new Map(), mic: false, hear: true, v0: 0, vn: 0, deaf: new Set(), ears: new Map(), mutedBy: new Set(), sentTo: new Map(), sent: new Map(), smooth: false};
    all.add(p);
    ws.on('message', (m, bin) => {
      p.at = Date.now();
      if (bin) return m[0] === 3 ? voice(p, m) : state(p, m);
      if (++p.n > 60) return ws.close(4002, 'fast');
      let j; try { j = JSON.parse(m); } catch (e) { return; }
      if (j && typeof j === 'object') word(p, j);
    });
    ws.on('close', () => { all.delete(p); leave(p); });
    ws.on('error', () => {});
  });
});

let load = 0, cpu = process.cpuUsage();
setInterval(tick, TICK); setInterval(police, STEP_MS); setInterval(sweep, 5000);
setInterval(() => { const c = process.cpuUsage(cpu); cpu = process.cpuUsage(); load = (c.user + c.system) / 10e6; }, 10000);
// Пришло обновление файла: закрыться, служба запустит новую версию, игроки подключатся сами
if (E.WATCH) watchFile(fileURLToPath(import.meta.url), {interval: 5000}, () => { for (const p of all) p.ws.close(1012, 'update'); setTimeout(() => process.exit(0), 500); });
process.on('uncaughtException', e => console.error(e)); process.on('unhandledRejection', e => console.error(e));
server.listen(PORT, E.HOST || '127.0.0.1', () => console.log('Osh Drift online', PORT));
