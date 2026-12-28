// Готовые шейдеры. Движок собирает каждый шейдер сам и ждёт его, на Windows это 0,3 с × 100 — игра
// замирала бы на полминуты. Страница собирает те же шейдеры заранее, по нескольку сразу и в фоне,
// и отдаёт движку готовыми. Список — shaders.json, его пишет
// pack_shaders.js. Чего в списке нет, движок соберёт сам.
'use strict';
const SHADERS = (() => {
 let gl = null, data = null, ext = null, need = [], run = 0;
 const jobs = [], ready = new Map(), known = new Set(), groups = {};
 const cores = navigator.hardwareConcurrency || 4, MANY = Math.max(2, Math.min(10, cores - 1));
 const asked = [];                    // просили раньше, чем пришёл список
 const text = a => a.map(i => data.lines[i]).join('\n');
 function build(i) {
  const [v, f, tf] = data.programs[i], r = gl.raw, p = r.createProgram.call(gl), j = { i, p, done: false, used: false }, sv = text(v), sf = text(f);
  for (const [t, s] of [[gl.VERTEX_SHADER, sv], [gl.FRAGMENT_SHADER, sf]]) { const h = gl.createShader(t); r.shaderSource.call(gl, h, s); r.compileShader.call(gl, h); r.attachShader.call(gl, p, h); r.deleteShader.call(gl, h); known.add(s); }
  if (tf) r.transformFeedbackVaryings.call(gl, p, tf[0], tf[1]);
  r.linkProgram.call(gl, p); jobs.push(j); run++;
  const k = sv + '\0' + sf; if (ready.has(k)) ready.get(k).push(j); else ready.set(k, [j]);
 }
 function tick() {
  for (const j of jobs) { if (!j.done && (j.used || gl.raw.getProgramParameter.call(gl, j.p, 0x91B1))) { j.done = true; run--; } }
  if (!document.hidden || run === 0) while (!held && run < MANY && need.length) build(need.shift());
  if (need.length && !held || run) setTimeout(tick, 12); else ticking = false;
 }
 let ticking = false, held = false;
 function go() { if (!ticking && gl && data && ext) { ticking = true; tick(); } }
 // движок работает со своими программами, настоящие вызовы идут в готовые
 function hook(c) {
  gl = c; ext = c.getExtension('KHR_parallel_shader_compile'); const r = c.raw = {}, q = p => p && p.ready || p;
  for (const k of ['createProgram', 'shaderSource', 'compileShader', 'attachShader', 'detachShader', 'deleteShader', 'linkProgram', 'transformFeedbackVaryings', 'getProgramParameter', 'getShaderParameter', 'getShaderInfoLog', 'deleteProgram']) r[k] = c[k];
  if (!ext) return;
  c.shaderSource = (s, t) => { s.text = t; if (!known.has(t)) { s.real = true; r.shaderSource.call(c, s, t); } };
  c.compileShader = s => { if (s.real) r.compileShader.call(c, s); };
  c.getShaderParameter = (s, n) => s.real || n !== c.COMPILE_STATUS ? r.getShaderParameter.call(c, s, n) : true;
  c.getShaderInfoLog = s => s.real ? r.getShaderInfoLog.call(c, s) : '';
  c.attachShader = (p, s) => { (p.sh = p.sh || []).push(s); r.attachShader.call(c, p, s); };
  c.transformFeedbackVaryings = (p, v, m) => { p.tf = [v, m]; r.transformFeedbackVaryings.call(c, p, v, m); };
  c.linkProgram = p => {
   let [a, b] = p.sh || []; if (a && r.getShaderParameter.call(c, a, c.SHADER_TYPE) !== c.VERTEX_SHADER) [a, b] = [b, a];
   const key = a && b ? a.text + '\0' + b.text : '', have = (ready.get(key) || []).shift();
   if (window.SHADER_LOG && key) window.SHADER_LOG(a.text, b.text, p.tf || null, !!have);
   if (have) { p.ready = have.p; p.job = have; have.used = true; return; }
   for (const s of p.sh || []) if (!s.real) { s.real = true; r.shaderSource.call(c, s, s.text); r.compileShader.call(c, s); }
   r.linkProgram.call(c, p);
  };
  c.deleteProgram = p => { if (p && p.ready) { r.deleteProgram.call(c, p.ready); p.ready = null; p.job.gone = true; } r.deleteProgram.call(c, p); };
  for (const k of ['useProgram', 'getProgramParameter', 'getProgramInfoLog', 'getUniformLocation', 'getUniformBlockIndex', 'uniformBlockBinding', 'getActiveUniform', 'getActiveUniforms', 'getActiveUniformBlockParameter', 'getActiveUniformBlockName', 'getActiveAttrib', 'getAttribLocation', 'getFragDataLocation', 'getUniform', 'getUniformIndices', 'getTransformFeedbackVarying', 'validateProgram']) {
   const f = c[k]; if (f) c[k] = (p, ...a) => f.call(c, q(p), ...a);
  }
  c.useProgram = (f => p => f.call(c, p && p.ready || p))(WebGL2RenderingContext.prototype.useProgram);
 }
 return {
  // контекст создаётся до движка с его же настройками: getContext потом вернёт этот же
  start(canvas, list) {
   try { const c = canvas.getContext('webgl2', { alpha: false, depth: true, stencil: false, antialias: false, premultipliedAlpha: true, preserveDrawingBuffer: true, powerPreference: 'default', failIfMajorPerformanceCaveat: false }); if (c) hook(c); } catch (e) { console.warn(String(e)); }
   list.then(d => { data = d; this.warm('menu', true); for (const k of asked.splice(0)) this.warm(k); }).catch(e => { data = { groups: {} }; console.warn('shaders', String(e)); });
  },
  // во время поездки фоновая сборка стоит, чтобы не отнимать кадры; любой новый запрос её продолжает
  pause() { held = true; },
  warm(k, first) {
   held = false;
   if (!data) { asked.push(k); return; } if (!ext) return;
   const all = data.groups[k] || [], rest = need.slice(), l = [];
   if (groups[k]) { if (!first) return go(); for (const i of all) { const n = rest.indexOf(i); if (n >= 0) { rest.splice(n, 1); l.push(i); } } need = l.concat(rest); return go(); }
   // гараж собирает свои копии, а поездке в другую погоду годится всё, что уже есть
   groups[k] = all; const own = /garage/.test(k), spare = own ? [] : jobs.filter(j => !j.gone).map(j => j.i); if (own) rest.length = 0;
   for (const i of all) { let n = spare.indexOf(i); if (n >= 0) { spare.splice(n, 1); continue; } n = rest.indexOf(i); if (n >= 0) { if (first) { rest.splice(n, 1); l.push(i); } continue; } l.push(i); }
   need = first ? l.concat(own ? need : rest) : need.concat(l); go();
  },
  share(k) {      // какая часть набора готова
   if (!ext) return 1; if (!data) return 0; const l = data.groups[k]; if (!l || !l.length || !groups[k]) return 1;
   const wait = new Set(need); for (const j of jobs) if (!j.done) wait.add(j.i);
   return l.filter(i => !wait.has(i)).length / l.length;
  },
 };
})();
