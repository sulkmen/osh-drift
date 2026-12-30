/* Голос в онлайне Osh Drift, браузерная часть: микрофон, сжатие и воспроизведение.
   Пакет: 60 мс, 12 кГц, IMA ADPCM: предсказатель i16, индекс u8, 360 байт. Такой же разбирает scripts/voice.gd на Android.
   Звук никуда не пишется: из микрофона сразу в игру, из игры сразу в динамик. */
(() => {
  'use strict';
  if (window.OshVoice) return;
  const RATE = 12000, N = 720;
  const STEP = [7,8,9,10,11,12,13,14,16,17,19,21,23,25,28,31,34,37,41,45,50,55,60,66,73,80,88,97,107,118,130,143,157,173,190,209,230,253,279,307,337,371,408,449,494,544,598,658,724,796,876,963,1060,1166,1282,1411,1552,1707,1878,2066,2272,2499,2749,3024,3327,3660,4026,4428,4871,5358,5894,6484,7132,7845,8630,9493,10442,11487,12635,13899,15289,16818,18500,20350,22385,24623,27086,29794,32767];
  const NEXT = [-1, -1, -1, -1, 2, 4, 6, 8];
  const next = (s, c) => {
    const st = STEP[s.i]; let d = st >> 3;
    if (c & 4) d += st; if (c & 2) d += st >> 1; if (c & 1) d += st >> 2;
    s.p = Math.max(-32768, Math.min(32767, c & 8 ? s.p - d : s.p + d)); s.i = Math.max(0, Math.min(88, s.i + NEXT[c & 7]));
  };
  function encode(s, pcm) {
    const b = new Uint8Array(3 + N / 2); b[0] = s.p & 255; b[1] = (s.p >> 8) & 255; b[2] = s.i;
    for (let k = 0; k < N; k++) {
      let d = pcm[k] - s.p, c = 0, st = STEP[s.i]; if (d < 0) { c = 8; d = -d; }
      if (d >= st) { c |= 4; d -= st; } if (d >= st >> 1) { c |= 2; d -= st >> 1; } if (d >= st >> 2) c |= 1;
      next(s, c); b[3 + (k >> 1)] |= k & 1 ? c << 4 : c;
    }
    return b;
  }
  function decode(b) {
    const s = {p: (b[0] | b[1] << 8) << 16 >> 16, i: Math.min(88, b[2])}, out = new Float32Array(N);
    for (let k = 0; k < N; k++) { next(s, k & 1 ? b[3 + (k >> 1)] >> 4 : b[3 + (k >> 1)] & 15); out[k] = s.p / 32768; }
    return out;
  }
  const to64 = b => { let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s); };
  const from64 = t => { const s = atob(t), b = new Uint8Array(s.length); for (let k = 0; k < s.length; k++) b[k] = s.charCodeAt(k); return b; };

  let ctx = null, stream = null, node = null, src = null, cb = null, run = 0;
  const audio = () => {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
    return ctx;
  };
  // Айфон разрешает звук только из касания
  for (const e of ['touchend', 'pointerup', 'keydown']) addEventListener(e, () => { if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {}); }, {capture: true, passive: true});

  // ---------- микрофон: ровно N отсчётов 12 кГц, тишину не шлём
  const st = {p: 0, i: 0}; let acc = [], pos = 0, sum = 0, cnt = 0, floor = 0.004, hang = 0, prev = null;
  function chunk(f, rate) {
    const step = rate / RATE;
    for (let k = 0; k < f.length; k++) {
      sum += f[k]; cnt++; pos++;
      if (pos >= step) { pos -= step; acc.push(sum / cnt); sum = 0; cnt = 0; if (acc.length === N) { packet(acc); acc = []; } }
    }
  }
  function packet(a) {
    let e = 0; for (const x of a) e += x * x; e = Math.sqrt(e / N);
    const loud = e > Math.max(0.008, floor * 2.6);
    floor = loud ? Math.min(0.03, floor * 1.004) : floor * 0.9 + e * 0.1;
    if (loud) hang = 7; else if (hang > 0) hang--;
    const send = x => cb && cb(to64(encode(st, x.map(v => Math.max(-32768, Math.min(32767, v * 32767 | 0))))));
    if (hang > 0) { if (prev) { send(prev); prev = null; } send(a); } else prev = a;      // прошлый кусок: чтобы не съесть начало слова
  }
  const WORK = 'registerProcessor("osh-mic",class extends AudioWorkletProcessor{process(i){const c=i[0][0];if(c)this.port.postMessage(c.slice(0));return true}})';

  async function start(done) {
    const my = ++run, say = why => { if (my === run) done(why); };
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return say('none');
    let s;
    try { s = await navigator.mediaDevices.getUserMedia({audio: {echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1}}); }
    catch (e) { return say(e.name === 'NotFoundError' || e.name === 'OverconstrainedError' ? 'none' : 'denied'); }
    if (my !== run) { s.getTracks().forEach(t => t.stop()); return; }
    const c = audio(); stream = s; src = c.createMediaStreamSource(s); acc = []; prev = null; hang = 0; pos = sum = cnt = 0;
    s.getAudioTracks()[0].onended = () => { if (my === run) { stop(); done('ended'); } };
    try {
      const u = URL.createObjectURL(new Blob([WORK], {type: 'text/javascript'})); await c.audioWorklet.addModule(u); URL.revokeObjectURL(u);
      if (my !== run) return;
      node = new AudioWorkletNode(c, 'osh-mic', {numberOfInputs: 1, numberOfOutputs: 0}); node.port.onmessage = e => chunk(e.data, c.sampleRate); src.connect(node);
    } catch (e) {
      if (my !== run) return;
      node = c.createScriptProcessor(2048, 1, 1); node.onaudioprocess = q => chunk(q.inputBuffer.getChannelData(0), c.sampleRate); src.connect(node); node.connect(c.destination);
    }
    say('ok');
  }
  function stop() {
    run++;
    if (src) try { src.disconnect(); } catch (e) {} if (node) try { node.disconnect(); if (node.port) node.port.onmessage = null; } catch (e) {}
    if (stream) stream.getTracks().forEach(t => t.stop());
    stream = src = node = null; acc = []; prev = null;
  }

  // ---------- голоса других: небольшой запас, чтобы не рвалось
  const who = new Map();
  function play(id, b64, vol) {
    const c = audio(); let w = who.get(id);
    if (!w) { w = {g: c.createGain(), t: 0, last: 0}; w.g.connect(c.destination); who.set(id, w); }
    w.g.gain.setTargetAtTime(vol, c.currentTime, 0.05);
    const x = decode(from64(b64)), k = 4, b = c.createBuffer(1, N * k, RATE * k), d = b.getChannelData(0);
    for (let n = 0; n < N; n++) { const a = n ? x[n - 1] : w.last, z = x[n]; for (let q = 0; q < k; q++) d[n * k + q] = a + (z - a) * (q + 1) / k; }
    w.last = x[N - 1];
    if (w.t < c.currentTime + 0.01) { w.t = c.currentTime + 0.12; for (let q = 0; q < 200; q++) d[q] *= q / 200; }
    if (w.t > c.currentTime + 0.6) return;                 // накопилось после подвисания: лишнее пропускаем
    const n = c.createBufferSource(); n.buffer = b; n.connect(w.g); n.start(w.t); w.t += N / RATE;
  }
  function hush(id) { if (id === undefined) { for (const w of who.values()) w.g.disconnect(); who.clear(); } else if (who.has(id)) { who.get(id).g.disconnect(); who.delete(id); } }

  window.OshVoice = {start: (f, done) => { cb = f; start(done); }, stop, play, hush, unlock: audio, codec: {encode, decode, N}};
  addEventListener('pagehide', stop);
})();
