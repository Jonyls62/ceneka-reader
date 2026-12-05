'use strict';
// Integración de la pantalla con YouTube: carga la interfaz real (public/) en jsdom y simula
// el intermediario (/api/ceneka y /api/youtube) con datos inventados.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const PUBLIC = path.join(__dirname, '..', 'public');
const SCRIPTS = ['parser.js', 'core.js', 'colores-youtube.js', 'almacen.js', 'proveedor-ceneka.js', 'proveedor-youtube.js', 'nodos.js', 'app.js'];
const CLAVE_YT = 'cenekaReader:v1:youtube';
const CLAVE_CONFIG = 'cenekaReader:v1:config';
const V1 = 'dQw4w9WgXcQ';
const V2 = 'abcdefghijk';
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

const cenekaMsg = (i) => ({
  id: 1_000_000 - i, importeNum: 100 + i, monto: 0.1, antiguedad: 'Hace ' + (i + 1) + ' minutos',
  remitente: 'Ceneka ' + i, contenido: 'Mensaje ceneka ' + i, privado: false,
});
const pago = (n, extra = {}) => ({
  id: 'yt' + n, tipo: 'superchat', ts: Date.now() - 60_000 + n * 1000, autor: 'Chat ' + n, autorId: 'UC' + n,
  texto: 'Hola ' + n, importeTexto: 'US$' + (n + 1) + '.00', moneda: 'USD', importeMicros: (n + 1) * 1e6,
  tier: 3, colores: null, detalle: '', ...extra,
});

// Intermediario falso. yt.respuestas: cola de funciones/objetos; yt.pedidos: URLs recibidas.
function crearRed({ ceneka = [] } = {}) {
  const red = { ceneka, pedidosCeneka: [], pedidosYT: [], colaYT: [], defectoYT: null };
  red.fetch = async (url) => {
    const u = new URL(url, 'http://localhost');
    if (u.pathname === '/api/youtube') {
      red.pedidosYT.push({ v: u.searchParams.get('v'), c: u.searchParams.get('c') });
      if (red.demoraYT) await esperar(red.demoraYT);
      const r = red.colaYT.length ? red.colaYT.shift() : red.defectoYT;
      if (!r) throw new Error('sin respuesta preparada');
      if (r.error) return { ok: false, status: r.http || 502, json: async () => ({ error: r.error, codigo: r.codigo || 'otro' }) };
      const cuerpo = {
        pagos: r.pagos || [], mensajes: 0, cursor: r.cursor === undefined ? 'cur' + red.pedidosYT.length : r.cursor,
        metodo: r.metodo || 'api', esperaMs: r.esperaMs || 0, fin: !!r.fin, aviso: r.aviso || null,
      };
      return { ok: true, status: 200, json: async () => cuerpo };
    }
    red.pedidosCeneka.push(url);
    const p = Number(u.searchParams.get('p'));
    const limit = Number(u.searchParams.get('limit'));
    const trozo = red.ceneka.slice((p - 1) * limit, p * limit);
    return { ok: true, status: 200, json: async () => trozo, text: async () => JSON.stringify(trozo) };
  };
  return red;
}

async function abrirApp(red, previo = {}, { esperaYT } = {}) {
  const html = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'http://localhost/', pretendToBeVisual: true });
  const w = dom.window;
  if (w.document.readyState !== 'complete') await new Promise((r) => w.addEventListener('load', r));
  for (const [k, v] of Object.entries(previo)) w.localStorage.setItem(k, v);
  w.fetch = red.fetch;
  w.confirm = () => true;
  if (esperaYT) w.CENEKA_YT_ESPERA_MS = esperaYT;
  for (const f of SCRIPTS) w.eval(fs.readFileSync(path.join(PUBLIC, f), 'utf8'));
  return { w, doc: w.document };
}

async function enviar({ w, doc }, { perfil = '', video = '' } = {}) {
  doc.getElementById('perfil').value = perfil;
  doc.getElementById('video').value = video;
  doc.getElementById('form-perfil').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  await esperarInactivo({ doc });
}
async function esperarInactivo({ doc }) {
  const boton = doc.getElementById('btn-actualizar');
  const limite = Date.now() + 5000;
  await esperar(5);
  while (boton.disabled) {
    if (Date.now() > limite) throw new Error('La actualización no terminó');
    await esperar(5);
  }
}
const tarjetas = ({ doc }) => [...doc.querySelectorAll('#lista article')];
const nombres = (app) => tarjetas(app).map((a) => a.querySelector('.remitente').textContent);
const textoYT = ({ doc }) => doc.getElementById('estado-yt').textContent;
const textoCeneka = ({ doc }) => doc.getElementById('estado').textContent;
const guardadoYT = ({ w }) => JSON.parse(w.localStorage.getItem(CLAVE_YT));
const cambiarSelect = ({ w, doc }, id, valor) => {
  const el = doc.getElementById(id);
  el.value = valor;
  el.dispatchEvent(new w.Event('input', { bubbles: true }));
  el.dispatchEvent(new w.Event('change', { bubbles: true }));
};

test('solo YouTube: acepta el link entero, no pide nada a Ceneka y dibuja los pagos con su importe', async () => {
  const red = crearRed();
  red.colaYT.push({ pagos: [pago(1), pago(2, { tipo: 'membresia', importeTexto: '', detalle: 'Nueva membresía' })] });
  const app = await abrirApp(red);
  try {
    await enviar(app, { video: 'https://www.youtube.com/watch?v=' + V1 });
    assert.equal(red.pedidosCeneka.length, 0);
    assert.deepEqual(red.pedidosYT, [{ v: V1, c: null }]);
    assert.equal(tarjetas(app).length, 2);
    assert.match(textoYT(app), /YouTube: 2 pagos \(API oficial\)/);
    assert.match(tarjetas(app)[0].textContent, /US\$2\.00|Nueva membresía/);
    assert.equal(tarjetas(app)[0].querySelector('.origen').textContent.startsWith('YouTube'), true);
    assert.match(app.doc.getElementById('contadores').textContent, /2 mensajes · 2 sin leer/);
    assert.equal(guardadoYT(app).video, V1);
  } finally { app.w.close(); }
});

test('solo el id de 11 caracteres también sirve, y la segunda lectura sigue con el cursor', async () => {
  const red = crearRed();
  red.colaYT.push({ pagos: [pago(1)], cursor: 'primero' }, { pagos: [pago(2)], cursor: 'segundo' });
  const app = await abrirApp(red);
  try {
    await enviar(app, { video: V1 });
    await enviar(app, { video: V1 });
    assert.equal(red.pedidosYT[1].c, 'primero');
    assert.equal(tarjetas(app).length, 2);
    assert.match(textoYT(app), /1 pago nuevo/);
    assert.equal(guardadoYT(app).cursor, 'segundo');
  } finally { app.w.close(); }
});

test('un link de YouTube inválido se rechaza sin hacer pedidos', async () => {
  const red = crearRed();
  const app = await abrirApp(red);
  try {
    await enviar(app, { video: 'https://evil.com/watch?v=' + V1 });
    assert.equal(red.pedidosYT.length + red.pedidosCeneka.length, 0);
    assert.match(textoCeneka(app), /directo de YouTube no es válido/);
  } finally { app.w.close(); }
});

test('sin perfil ni video: pide cualquiera de los dos', async () => {
  const red = crearRed();
  const app = await abrirApp(red);
  try {
    await enviar(app, {});
    assert.match(textoCeneka(app), /Ingresá la URL.*YouTube/);
    assert.equal(red.pedidosYT.length + red.pedidosCeneka.length, 0);
  } finally { app.w.close(); }
});

test('las dos fuentes: una lista mezclada con etiquetas y filtro por fuente', async () => {
  const red = crearRed({ ceneka: [cenekaMsg(0), cenekaMsg(1)] });
  red.colaYT.push({ pagos: [pago(1), pago(2)] });
  const app = await abrirApp(red);
  try {
    await enviar(app, { perfil: 'https://ceneka.net/Perfil', video: V1 });
    assert.equal(tarjetas(app).length, 4);
    assert.ok(app.doc.querySelector('#lista .msg:not([data-origen="youtube"]) .origen'), 'las de Ceneka también llevan etiqueta');
    cambiarSelect(app, 'f-origen', 'youtube');
    assert.equal(tarjetas(app).length, 2);
    assert.ok(tarjetas(app).every((a) => a.dataset.origen === 'youtube'));
    cambiarSelect(app, 'f-origen', 'ceneka');
    assert.deepEqual(nombres(app).sort(), ['Ceneka 0', 'Ceneka 1']);
    assert.equal(JSON.parse(app.w.localStorage.getItem(CLAVE_CONFIG)).origen, 'ceneka');
  } finally { app.w.close(); }
});

test('si una fuente falla, la otra se muestra igual', async () => {
  const red = crearRed({ ceneka: [cenekaMsg(0)] });
  red.colaYT.push({ error: 'No hay chat.', codigo: 'sin_chat', http: 404 });
  const app = await abrirApp(red);
  try {
    await enviar(app, { perfil: 'https://ceneka.net/Perfil', video: V1 });
    assert.equal(tarjetas(app).length, 1);
    assert.match(textoYT(app), /No hay chat/);
    assert.equal(app.doc.getElementById('estado-yt').className, 'error');
    assert.match(textoCeneka(app), /Primera carga/);
  } finally { app.w.close(); }
});

test('cambiar de directo: sin "mantener" borra los pagos anteriores; con "mantener" los conserva', async () => {
  for (const conservar of [false, true]) {
    const red = crearRed();
    red.colaYT.push({ pagos: [pago(1)] }, { pagos: [pago(5)] });
    const app = await abrirApp(red);
    try {
      app.doc.getElementById('chk-conservar').checked = conservar;
      await enviar(app, { video: V1 });
      await enviar(app, { video: V2 });
      assert.deepEqual(red.pedidosYT.map((x) => x.v), [V1, V2]);
      assert.equal(red.pedidosYT[1].c, null, 'el cursor del directo anterior no se reutiliza');
      assert.equal(tarjetas(app).length, conservar ? 2 : 1, 'conservar=' + conservar);
      assert.equal(guardadoYT(app).video, V2);
    } finally { app.w.close(); }
  }
});

test('el directo terminó: se avisa y no se programan más lecturas', async () => {
  const red = crearRed();
  red.colaYT.push({ pagos: [pago(1)], fin: true, cursor: null });
  const app = await abrirApp(red, {}, { esperaYT: 20 });
  try {
    await enviar(app, { video: V1 });
    assert.match(textoYT(app), /El directo terminó/);
    await esperar(150);
    assert.equal(red.pedidosYT.length, 1);
    assert.match(app.doc.getElementById('ultima-yt').textContent, /el directo terminó/);
  } finally { app.w.close(); }
});

test('actualización automática de YouTube: repite lecturas, y se detiene al apagar la casilla', async () => {
  const red = crearRed();
  red.defectoYT = { pagos: [] };
  red.colaYT.push({ pagos: [pago(1)] });
  const app = await abrirApp(red, {}, { esperaYT: 30 });
  try {
    await enviar(app, { video: V1 });
    await esperar(250);
    assert.ok(red.pedidosYT.length >= 3, 'lecturas: ' + red.pedidosYT.length);
    assert.equal(red.pedidosYT[1].c, 'cur1', 'las automáticas siguen con el cursor');
    const chk = app.doc.getElementById('chk-auto');
    chk.checked = false;
    chk.dispatchEvent(new app.w.Event('change', { bubbles: true }));
    await esperar(60);
    const n = red.pedidosYT.length;
    await esperar(200);
    assert.equal(red.pedidosYT.length, n);
  } finally { app.w.close(); }
});

test('un error que no se arregla (directo inexistente) pausa la automática de YouTube', async () => {
  const red = crearRed();
  red.defectoYT = { error: 'Ese video no tiene chat.', codigo: 'sin_chat', http: 404 };
  const app = await abrirApp(red, {}, { esperaYT: 20 });
  try {
    await enviar(app, { video: V1 });
    await esperar(150);
    assert.equal(red.pedidosYT.length, 1);
    assert.match(textoYT(app), /Se pausó la actualización automática de YouTube/);
  } finally { app.w.close(); }
});

test('un error pasajero no borra nada y deja reintentar', async () => {
  const red = crearRed();
  red.colaYT.push({ pagos: [pago(1)] }, { error: 'YouTube no responde.', codigo: 'servidor', http: 502 }, { pagos: [pago(2)] });
  const app = await abrirApp(red);
  try {
    await enviar(app, { video: V1 });
    await enviar(app, { video: V1 });
    assert.equal(tarjetas(app).length, 1);
    assert.match(textoYT(app), /No se modificó nada/);
    assert.doesNotMatch(textoYT(app), /pausó/);
    await enviar(app, { video: V1 });
    assert.equal(tarjetas(app).length, 2);
  } finally { app.w.close(); }
});

test('avisos: respaldo InnerTube y lectura de recuperación se muestran', async () => {
  const red = crearRed();
  red.colaYT.push({ pagos: [pago(1)], metodo: 'innertube', aviso: { codigo: 'clave', mensaje: 'La clave no sirve; se usa el método alternativo.' } });
  const app = await abrirApp(red);
  try {
    await enviar(app, { video: V1 });
    assert.equal(app.doc.getElementById('aviso-yt').hidden, false);
    assert.match(app.doc.getElementById('aviso-yt').textContent, /método alternativo/);
    assert.match(textoYT(app), /InnerTube/);
  } finally { app.w.close(); }

  const red2 = crearRed();
  red2.colaYT.push({ pagos: [pago(1)] });
  const hace10min = Date.now() - 10 * 60_000;
  const previo = {
    [CLAVE_YT]: JSON.stringify({ version: 1, video: V1, cursor: 'viejo', ultimaLectura: hace10min, ultimaActualizacion: hace10min, mensajes: [] }),
  };
  const app2 = await abrirApp(red2, previo, {});
  try {
    red2.colaYT.push({ pagos: [pago(2)] });
    await enviar(app2, { video: V1 });
    assert.equal(red2.pedidosYT.length, 2, 'tras un hueco largo se hacen dos lecturas');
    assert.match(textoYT(app2), /Pasó mucho tiempo/);
  } finally { app2.w.close(); }
});

test('persistencia: al recargar vuelven el video, los pagos, el cursor y el estado de lectura', async () => {
  const red = crearRed();
  red.colaYT.push({ pagos: [pago(1), pago(2)], cursor: 'guardado' });
  const app = await abrirApp(red);
  let previo;
  try {
    await enviar(app, { video: V1 });
    tarjetas(app)[0].querySelector('.btn-leido').click();
    assert.match(app.doc.getElementById('contadores').textContent, /1 sin leer/);
    app.w.dispatchEvent(new app.w.Event('pagehide'));
    previo = { [CLAVE_YT]: app.w.localStorage.getItem(CLAVE_YT), [CLAVE_CONFIG]: app.w.localStorage.getItem(CLAVE_CONFIG) };
  } finally { app.w.close(); }

  const red2 = crearRed();
  const app2 = await abrirApp(red2, previo);
  try {
    assert.equal(app2.doc.getElementById('video').value, V1);
    assert.equal(tarjetas(app2).length, 2);
    assert.match(app2.doc.getElementById('contadores').textContent, /1 sin leer/);
    assert.equal(red2.pedidosYT.length, 0, 'no pide nada hasta que se lo pidan');
    red2.colaYT.push({ pagos: [] });
    await enviar(app2, { video: V1 });
    assert.equal(red2.pedidosYT[0].c, 'guardado');
  } finally { app2.w.close(); }
});

test('los pagos de YouTube con más de 2 días se descartan al abrir', async () => {
  const viejo = { ...pago(1), id: 'yt:viejo', ytId: 'viejo' };
  const red = crearRed();
  const app0 = await abrirApp(red);
  const C = app0.w.CenekaCore;
  let estado = C.crearEstadoYouTube();
  estado = C.cambiarVideo(estado, V1, false);
  const ahora = Date.now();
  estado = C.agregarNuevosYouTube(estado, [{ ...viejo, ts: ahora - 3 * 86400_000 }, { ...pago(2), id: 'yt-nuevo' }], ahora);
  app0.w.close();
  assert.equal(estado.mensajes.length, 2);
  const app = await abrirApp(red, { [CLAVE_YT]: JSON.stringify(estado) });
  try {
    assert.equal(tarjetas(app).length, 1);
  } finally { app.w.close(); }
});

test('borrar datos de YouTube: vacía la lista y el almacenamiento, y deja intacto Ceneka', async () => {
  const red = crearRed({ ceneka: [cenekaMsg(0)] });
  red.colaYT.push({ pagos: [pago(1)] });
  const app = await abrirApp(red);
  try {
    await enviar(app, { perfil: 'https://ceneka.net/Perfil', video: V1 });
    assert.equal(tarjetas(app).length, 2);
    app.doc.getElementById('btn-borrar-yt').click();
    assert.equal(tarjetas(app).length, 1);
    assert.equal(app.w.localStorage.getItem(CLAVE_YT), null);
    assert.equal(app.doc.getElementById('video').value, '');
    assert.deepEqual(nombres(app), ['Ceneka 0']);
  } finally { app.w.close(); }
});

test('los datos de YouTube dañados se avisan y no rompen la pantalla', async () => {
  const red = crearRed();
  const app = await abrirApp(red, { [CLAVE_YT]: '{no es json' });
  try {
    assert.equal(app.doc.getElementById('aviso-datos').hidden, false);
    assert.equal(tarjetas(app).length, 0);
  } finally { app.w.close(); }
});

test('un error fatal después de una lectura buena pausa la automática de YouTube', async () => {
  const red = crearRed();
  red.colaYT.push({ pagos: [pago(1)] });
  red.defectoYT = { error: 'Ese video no tiene chat.', codigo: 'sin_chat', http: 404 };
  const app = await abrirApp(red, {}, { esperaYT: 25 });
  try {
    await enviar(app, { video: V1 });
    await esperar(250);
    assert.equal(red.pedidosYT.length, 2, 'se intentó una vez más y se pausó');
    assert.match(textoYT(app), /Se pausó la actualización automática de YouTube/);
    assert.match(app.doc.getElementById('ultima-yt').textContent, /pausada/);
  } finally { app.w.close(); }
});

test('tras terminar un directo, pedir otro reanuda las lecturas automáticas', async () => {
  const red = crearRed();
  red.colaYT.push({ pagos: [pago(1)], fin: true, cursor: null });
  red.defectoYT = { pagos: [] };
  const app = await abrirApp(red, {}, { esperaYT: 25 });
  try {
    await enviar(app, { video: V1 });
    await esperar(100);
    assert.equal(red.pedidosYT.length, 1);
    await enviar(app, { video: V2 });
    await esperar(200);
    assert.ok(red.pedidosYT.filter((x) => x.v === V2).length >= 2, 'sigue leyendo el directo nuevo');
  } finally { app.w.close(); }
});

test('si se apagó la automática, volver a encenderla retoma las lecturas de YouTube', async () => {
  const red = crearRed();
  red.defectoYT = { pagos: [] };
  const app = await abrirApp(red, {}, { esperaYT: 25 });
  try {
    const chk = app.doc.getElementById('chk-auto');
    chk.checked = false;
    await enviar(app, { video: V1 });
    await esperar(150);
    assert.equal(red.pedidosYT.length, 1);
    chk.checked = true;
    chk.dispatchEvent(new app.w.Event('change', { bubbles: true }));
    await esperar(200);
    assert.ok(red.pedidosYT.length >= 3);
  } finally { app.w.close(); }
});

test('una lectura que repite pagos ya guardados no los duplica', async () => {
  const red = crearRed();
  red.colaYT.push({ pagos: [pago(1), pago(2)] }, { pagos: [pago(2), pago(3)] });
  const app = await abrirApp(red);
  try {
    await enviar(app, { video: V1 });
    await enviar(app, { video: V1 });
    assert.equal(tarjetas(app).length, 3);
    assert.match(textoYT(app), /1 pago nuevo/);
  } finally { app.w.close(); }
});

test('si se cambia de directo con una lectura en curso, esa lectura se descarta y se lee el nuevo', async () => {
  const red = crearRed();
  red.demoraYT = 60;
  red.colaYT.push({ pagos: [pago(1)] }, { pagos: [pago(7)] });
  const app = await abrirApp(red);
  try {
    app.doc.getElementById('video').value = V1;
    app.doc.getElementById('form-perfil').dispatchEvent(new app.w.Event('submit', { bubbles: true, cancelable: true }));
    await esperar(10);
    app.doc.getElementById('video').value = V2;
    app.doc.getElementById('form-perfil').dispatchEvent(new app.w.Event('submit', { bubbles: true, cancelable: true }));
    await esperar(400);
    assert.deepEqual(red.pedidosYT.map((x) => x.v), [V1, V2]);
    assert.deepEqual(nombres(app), ['Chat 7'], 'solo el pago del directo nuevo');
    assert.equal(guardadoYT(app).video, V2);
  } finally { app.w.close(); }
});
