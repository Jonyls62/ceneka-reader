'use strict';
// Prueba de integración: carga la interfaz real (public/) en jsdom y simula
// el servidor intermediario con datos inventados.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const Core = require('../public/core.js');

const PUBLIC = path.join(__dirname, '..', 'public');
const SCRIPTS = ['parser.js', 'core.js', 'colores-youtube.js', 'almacen.js', 'proveedor-ceneka.js', 'proveedor-youtube.js', 'nodos.js', 'app.js'];
const CLAVE_ESTADO = 'cenekaReader:v2:estado:perfil';
const CLAVE_CONFIG = 'cenekaReader:v1:config';
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

// Lo que devuelve /api/ceneka: donaciones con nuestros nombres de campo.
// El índice 0 es la más reciente. Un id mayor significa una donación más nueva.
const mensaje = (i, extra = {}) => ({
  id: 1_000_000 - i,
  importeNum: 100 + i,
  monto: 0.1,
  antiguedad: 'Hace ' + (i + 1) + ' minutos',
  remitente: 'Usuario ' + i,
  contenido: 'Mensaje número ' + i + (i % 5 === 0 ? ' https://example.com/' + i : ''),
  privado: false,
  ...extra,
});
const nuevo = (i, extra = {}) => mensaje(i, { id: 2_000_000 + i, ...extra });

// Servidor falso. tope: el máximo de mensajes por página que "acepta".
// alPedir(n): gancho que se ejecuta al recibir el pedido número n.
function crearServidor(mensajes, { tope = Infinity } = {}) {
  const servidor = { mensajes, pedidos: [], respuestaEspecial: null, alPedir: null };
  servidor.fetch = async (url) => {
    const u = new URL(url, 'http://localhost');
    servidor.pedidos.push({ p: Number(u.searchParams.get('p')), limit: Number(u.searchParams.get('limit')) });
    if (servidor.alPedir) servidor.alPedir(servidor.pedidos.length);
    if (servidor.respuestaEspecial) return servidor.respuestaEspecial();
    const p = Number(u.searchParams.get('p'));
    const efectivo = Math.min(Number(u.searchParams.get('limit')), tope);
    const trozo = servidor.mensajes.slice((p - 1) * efectivo, p * efectivo);
    return { ok: true, status: 200, json: async () => trozo, text: async () => JSON.stringify(trozo) };
  };
  return servidor;
}

// Por defecto la app muestra el más viejo primero; la mayoría de estos tests fueron
// escritos con el más nuevo arriba, así que lo piden salvo que indiquen otra cosa.
async function abrirApp(servidor, almacenamientoPrevio = {}, { autoMs, orden = 'nuevos' } = {}) {
  const html = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'http://localhost/', pretendToBeVisual: true });
  const w = dom.window;
  if (w.document.readyState !== 'complete') await new Promise((r) => w.addEventListener('load', r));
  for (const [k, v] of Object.entries(almacenamientoPrevio)) w.localStorage.setItem(k, v);
  w.fetch = servidor.fetch;
  w.confirm = () => true;
  if (autoMs) w.CENEKA_AUTO_MS = autoMs;
  for (const f of SCRIPTS) w.eval(fs.readFileSync(path.join(PUBLIC, f), 'utf8'));
  const selOrden = w.document.getElementById('f-orden');
  if (orden !== 'defecto' && selOrden.value !== orden) {
    selOrden.value = orden;
    selOrden.dispatchEvent(new w.Event('input', { bubbles: true }));
  }
  return { dom, w, doc: w.document };
}

async function actualizar({ w, doc }, perfil = 'https://ceneka.net/Perfil') {
  doc.getElementById('perfil').value = perfil;
  doc.getElementById('form-perfil').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  const boton = doc.getElementById('btn-actualizar');
  const limite = Date.now() + 5000;
  while (boton.disabled) {
    if (Date.now() > limite) throw new Error('La actualización no terminó');
    await esperar(5);
  }
}

const articulos = ({ doc }) => doc.querySelectorAll('#lista article');
const estadoTexto = ({ doc }) => doc.getElementById('estado').textContent;
const contadores = ({ doc }) => doc.getElementById('contadores').textContent;
const remitentes = (app) => [...articulos(app)].map((a) => a.querySelector('.remitente').textContent);
const apagarAuto = ({ w, doc }) => {
  const chk = doc.getElementById('chk-auto');
  chk.checked = false;
  chk.dispatchEvent(new w.Event('change', { bubbles: true }));
};

test('primera carga: pide páginas de 50 y muestra todo sin leer', async () => {
  const servidor = crearServidor(Array.from({ length: 30 }, (_, i) => mensaje(i)));
  const app = await abrirApp(servidor);
  try {
    await actualizar(app);
    assert.equal(articulos(app).length, 30);
    assert.match(estadoTexto(app), /Primera carga: 30 mensajes/);
    assert.equal(servidor.pedidos.length, 2); // página corta + página vacía
    assert.equal(servidor.pedidos[0].limit, 50);
    assert.equal(servidor.pedidos[1].limit, 30);
    assert.match(contadores(app), /30 mensajes · 30 sin leer/);
    assert.match(articulos(app)[0].querySelector('.importe').textContent, /^\$ 100$/);
    assert.ok(app.doc.querySelector('#lista a[href="https://example.com/5"]'), 'los enlaces son clicables');
    assert.ok(app.doc.querySelector('#lista .btn-copiar'), 'hay botón para copiar enlaces');
  } finally { app.w.close(); }
});

test('primera carga con varias páginas: baja todas, sin pedidos de verificación', async () => {
  const servidor = crearServidor(Array.from({ length: 120 }, (_, i) => mensaje(i)));
  const app = await abrirApp(servidor);
  try {
    await actualizar(app);
    assert.equal(articulos(app).length, 120);
    assert.deepEqual(servidor.pedidos.map((x) => x.p), [1, 2, 3, 4]);
    assert.match(estadoTexto(app), /4 peticiones/);
  } finally { app.w.close(); }
});

test('actualización: con mensajes nuevos baja una sola página y los agrega arriba', async () => {
  const servidor = crearServidor(Array.from({ length: 30 }, (_, i) => mensaje(i)));
  const app = await abrirApp(servidor);
  try {
    await actualizar(app);
    servidor.mensajes.unshift(nuevo(101), nuevo(100)); // el 101 es el más reciente
    servidor.pedidos.length = 0;
    await actualizar(app);
    assert.equal(servidor.pedidos.length, 1);
    assert.match(estadoTexto(app), /2 mensajes nuevos \(1 petición\)/);
    assert.equal(articulos(app).length, 32);
    assert.match(articulos(app)[0].textContent, /Mensaje número 101/);
    assert.match(articulos(app)[1].textContent, /Mensaje número 100/);
  } finally { app.w.close(); }
});

test('actualización con muchos mensajes nuevos: sigue de página hasta encontrar uno conocido', async () => {
  const servidor = crearServidor(Array.from({ length: 60 }, (_, i) => mensaje(i)));
  const app = await abrirApp(servidor);
  try {
    await actualizar(app);
    servidor.mensajes.unshift(...Array.from({ length: 55 }, (_, k) => nuevo(200 + (54 - k))));
    servidor.pedidos.length = 0;
    await actualizar(app);
    assert.match(estadoTexto(app), /55 mensajes nuevos \(2 peticiones\)/);
    assert.equal(articulos(app).length, 115);
    assert.equal(new Set(remitentes(app)).size, 115);
  } finally { app.w.close(); }
});

test('actualización sin novedades no agrega nada', async () => {
  const servidor = crearServidor(Array.from({ length: 12 }, (_, i) => mensaje(i)));
  const app = await abrirApp(servidor);
  try {
    await actualizar(app);
    await actualizar(app);
    assert.match(estadoTexto(app), /Sin mensajes nuevos/);
    assert.equal(articulos(app).length, 12);
  } finally { app.w.close(); }
});

test('una donación idéntica a la más reciente pero con otro id se agrega', async () => {
  const servidor = crearServidor(Array.from({ length: 15 }, (_, i) => mensaje(i)));
  const app = await abrirApp(servidor);
  try {
    await actualizar(app);
    servidor.mensajes.unshift({ ...servidor.mensajes[0], id: 2_000_000, antiguedad: 'Hace 1 minuto' });
    await actualizar(app);
    assert.match(estadoTexto(app), /1 mensaje nuevo/);
    assert.equal(articulos(app).length, 16);
    assert.equal(remitentes(app)[0], remitentes(app)[1]);
  } finally { app.w.close(); }
});

test('un id repetido en la respuesta se muestra una sola vez', async () => {
  const servidor = crearServidor([mensaje(0), mensaje(0), mensaje(1)]);
  const app = await abrirApp(servidor);
  try {
    await actualizar(app);
    assert.equal(articulos(app).length, 2);
  } finally { app.w.close(); }
});

test('si el servidor tiene un tope menor al pedido, no hay huecos ni repetidos', async () => {
  const servidor = crearServidor(Array.from({ length: 25 }, (_, i) => mensaje(i)), { tope: 10 });
  const app = await abrirApp(servidor);
  try {
    await actualizar(app);
    const textos = remitentes(app);
    assert.equal(textos.length, 25);
    assert.deepEqual(textos, Array.from({ length: 25 }, (_, i) => 'Usuario ' + i));
  } finally { app.w.close(); }
});

test('si entra una donación durante la descarga, no quedan repetidos y la siguiente actualización la trae', async () => {
  const servidor = crearServidor(Array.from({ length: 120 }, (_, i) => mensaje(i)));
  // Justo antes de responder la segunda página llega una donación nueva: todo se desplaza una posición.
  servidor.alPedir = (n) => { if (n === 2) servidor.mensajes.unshift(nuevo(999)); };
  const app = await abrirApp(servidor);
  try {
    await actualizar(app);
    assert.equal(articulos(app).length, 120);
    assert.equal(new Set(remitentes(app)).size, 120, 'sin repetidos');
    assert.match(estadoTexto(app), /Primera carga: 120 mensajes/, 'el contador tampoco cuenta el repetido');

    await actualizar(app);
    assert.match(estadoTexto(app), /1 mensaje nuevo/);
    assert.equal(articulos(app).length, 121);
    assert.equal(remitentes(app)[0], 'Usuario 999');
  } finally { app.w.close(); }
});

test('primera carga: ignora lo que supera las 24 horas', async () => {
  const mensajes = [
    ...Array.from({ length: 5 }, (_, i) => mensaje(i, { antiguedad: 'Hace ' + (i + 1) + ' horas' })),
    ...Array.from({ length: 5 }, (_, i) => mensaje(50 + i, { antiguedad: 'Hace ' + (i + 2) + ' días' })),
  ];
  const servidor = crearServidor(mensajes);
  const app = await abrirApp(servidor);
  try {
    await actualizar(app);
    assert.equal(articulos(app).length, 5);
    assert.match(estadoTexto(app), /Primera carga: 5 mensajes/);
  } finally { app.w.close(); }
});

test('retención: al abrir se descartan los mensajes con más de 7 días', async () => {
  const ahora = Date.now();
  const b = (id, remitente, antiguedad) => ({ id, importeNum: 1, monto: null, antiguedad, remitente, contenido: 'x', privado: false });
  let e = Core.agregarNuevos(Core.crearEstadoVacio('Perfil'), [b(1, 'Viejo1', 'Hace 8 días'), b(2, 'Viejo2', 'Hace 9 días')], ahora);
  e = Core.agregarNuevos(e, [b(3, 'Reciente', 'Hace 5 minutos')], ahora);
  const servidor = crearServidor([]);
  const app = await abrirApp(servidor, {
    [CLAVE_ESTADO]: JSON.stringify(e),
    [CLAVE_CONFIG]: JSON.stringify({ perfil: 'Perfil', clave: '', auto: true, tema: 'oscuro' }),
  });
  try {
    assert.equal(articulos(app).length, 1);
    assert.equal(JSON.parse(app.w.localStorage.getItem(CLAVE_ESTADO)).mensajes.length, 1);
    assert.equal(servidor.pedidos.length, 0);
  } finally { app.w.close(); }
});

test('marcar como leído cambia el estado, los contadores y se guarda', async () => {
  const servidor = crearServidor(Array.from({ length: 6 }, (_, i) => mensaje(i)));
  const app = await abrirApp(servidor);
  try {
    await actualizar(app);
    const primero = articulos(app)[0];
    primero.querySelector('button[data-accion="leido"]').click();
    assert.ok(primero.classList.contains('leido'));
    assert.match(contadores(app), /6 mensajes · 5 sin leer/);
    await esperar(400);
    const guardado = JSON.parse(app.w.localStorage.getItem(CLAVE_ESTADO));
    assert.equal(guardado.mensajes.filter((m) => m.leido).length, 1);
    primero.querySelector('button[data-accion="leido"]').click();
    assert.ok(primero.classList.contains('no-leido'));
    assert.match(contadores(app), /6 sin leer/);
  } finally { app.w.close(); }
});

test('los estados de lectura sobreviven a una actualización', async () => {
  const servidor = crearServidor(Array.from({ length: 6 }, (_, i) => mensaje(i)));
  const app = await abrirApp(servidor);
  try {
    await actualizar(app);
    articulos(app)[1].querySelector('button[data-accion="leido"]').click();
    servidor.mensajes.unshift(nuevo(50));
    await actualizar(app);
    assert.equal(articulos(app).length, 7);
    assert.ok(articulos(app)[2].classList.contains('leido'), 'el mensaje leído sigue leído y desplazado una posición');
    assert.match(contadores(app), /7 mensajes · 6 sin leer/);
  } finally { app.w.close(); }
});

test('búsqueda y filtros', async () => {
  const servidor = crearServidor(Array.from({ length: 12 }, (_, i) => mensaje(i)));
  const app = await abrirApp(servidor);
  try {
    await actualizar(app);
    const { doc, w } = app;
    const disparar = (id) => doc.getElementById(id).dispatchEvent(new w.Event('input', { bubbles: true }));

    doc.getElementById('buscar').value = 'usuario 7';
    disparar('buscar');
    await esperar(250);
    assert.equal(articulos(app).length, 1);

    doc.getElementById('buscar').value = 'zzz';
    disparar('buscar');
    await esperar(250);
    assert.equal(articulos(app).length, 0);

    doc.getElementById('buscar').value = '';
    disparar('buscar');
    doc.getElementById('f-enlaces').checked = true;
    disparar('f-enlaces');
    assert.equal(articulos(app).length, 3); // mensajes 0, 5 y 10 tienen enlace

    doc.getElementById('f-enlaces').checked = false;
    disparar('f-enlaces');
    assert.equal(doc.getElementById('f-minimo'), null, 'el filtro de importe mínimo ya no existe');
    articulos(app)[0].querySelector('button[data-accion="leido"]').click();
    doc.getElementById('f-estado').value = 'nuevos';
    disparar('f-estado');
    assert.equal(articulos(app).length, 11);
    doc.getElementById('f-estado').value = 'leidos';
    disparar('f-estado');
    assert.equal(articulos(app).length, 1);

    doc.getElementById('f-estado').value = 'todos';
    disparar('f-estado');
    doc.getElementById('btn-marcar-visibles').click();
    assert.match(contadores(app), /0 sin leer/);
  } finally { app.w.close(); }
});

test('recargar la página conserva mensajes y estados sin pedir nada', async () => {
  const servidor = crearServidor(Array.from({ length: 8 }, (_, i) => mensaje(i)));
  const primera = await abrirApp(servidor);
  let almacenamiento;
  try {
    await actualizar(primera);
    articulos(primera)[2].querySelector('button[data-accion="leido"]').click();
    await esperar(400);
    almacenamiento = {
      [CLAVE_ESTADO]: primera.w.localStorage.getItem(CLAVE_ESTADO),
      [CLAVE_CONFIG]: primera.w.localStorage.getItem(CLAVE_CONFIG),
    };
  } finally { primera.w.close(); }

  const servidor2 = crearServidor([]);
  const segunda = await abrirApp(servidor2, almacenamiento);
  try {
    assert.equal(articulos(segunda).length, 8);
    assert.match(contadores(segunda), /8 mensajes · 7 sin leer/);
    assert.equal(servidor2.pedidos.length, 0);
    assert.equal(segunda.doc.getElementById('perfil').value, 'Perfil');
  } finally { segunda.w.close(); }
});

test('mensajes privados: el texto no se muestra ni se guarda', async () => {
  const servidor = crearServidor([
    mensaje(0),
    mensaje(1, { privado: true, contenido: 'texto-secreto-xyz' }), // aunque el servidor lo mandara por error
  ]);
  const app = await abrirApp(servidor);
  try {
    await actualizar(app);
    assert.equal(articulos(app).length, 2);
    assert.match(articulos(app)[1].textContent, /Mensaje privado: no se muestra/);
    assert.equal(app.doc.body.textContent.includes('texto-secreto-xyz'), false);
    await esperar(50);
    assert.equal(app.w.localStorage.getItem(CLAVE_ESTADO).includes('texto-secreto-xyz'), false);
  } finally { app.w.close(); }
});

test('actualización automática: trae mensajes nuevos sola y se puede pausar', async () => {
  const servidor = crearServidor(Array.from({ length: 5 }, (_, i) => mensaje(i)));
  const app = await abrirApp(servidor, {}, { autoMs: 80 });
  try {
    await actualizar(app);
    const tras = servidor.pedidos.length;
    servidor.mensajes.unshift(nuevo(77));
    await esperar(500);
    assert.ok(servidor.pedidos.length > tras, 'hizo pedidos sin intervención');
    assert.equal(articulos(app).length, 6);
    assert.match(articulos(app)[0].textContent, /Mensaje número 77/);
    assert.match(app.doc.getElementById('ultima').textContent, /Automática: cada/);

    apagarAuto(app);
    const congelado = servidor.pedidos.length;
    await esperar(400);
    assert.equal(servidor.pedidos.length, congelado, 'ya no pide nada');
    assert.match(app.doc.getElementById('ultima').textContent, /Automática: pausada/);
    assert.equal(JSON.parse(app.w.localStorage.getItem(CLAVE_CONFIG)).auto, false);
  } finally { app.w.close(); }
});

test('la actualización automática no arranca sin una primera carga', async () => {
  const servidor = crearServidor(Array.from({ length: 5 }, (_, i) => mensaje(i)));
  const app = await abrirApp(servidor, {}, { autoMs: 50 });
  try {
    await esperar(300);
    assert.equal(servidor.pedidos.length, 0);
  } finally { app.w.close(); }
});

test('la actualización automática se pausa tras 3 errores seguidos', async () => {
  const servidor = crearServidor(Array.from({ length: 5 }, (_, i) => mensaje(i)));
  const app = await abrirApp(servidor, {}, { autoMs: 50 });
  try {
    await actualizar(app);
    servidor.respuestaEspecial = async () => { throw new TypeError('Failed to fetch'); };
    await esperar(700);
    assert.equal(app.doc.getElementById('chk-auto').checked, false);
    assert.match(estadoTexto(app), /Se pausó la actualización automática/);
    assert.equal(articulos(app).length, 5, 'los datos no se tocaron');
    const congelado = servidor.pedidos.length;
    await esperar(300);
    assert.equal(servidor.pedidos.length, congelado);
  } finally { app.w.close(); }
});

test('una clave inválida pausa la actualización automática de inmediato', async () => {
  const servidor = crearServidor(Array.from({ length: 5 }, (_, i) => mensaje(i)));
  const app = await abrirApp(servidor, {}, { autoMs: 50 });
  try {
    await actualizar(app);
    servidor.respuestaEspecial = async () => ({ ok: false, status: 401, json: async () => ({}) });
    await esperar(300);
    assert.equal(app.doc.getElementById('chk-auto').checked, false);
    assert.match(estadoTexto(app), /Clave inválida/);
  } finally { app.w.close(); }
});

test('al llegar mensajes nuevos se conserva la posición de lectura', async () => {
  const servidor = crearServidor(Array.from({ length: 30 }, (_, i) => mensaje(i)));
  const app = await abrirApp(servidor);
  try {
    await actualizar(app);
    const { w, doc } = app;
    let scroll = 500;
    const saltos = [];
    Object.defineProperty(w, 'scrollY', { get: () => scroll, configurable: true });
    w.scrollBy = (x, y) => { saltos.push(y); scroll += y; };
    // Maqueta: cada artículo mide 100 px y la barra superior ocupa 0.
    w.Element.prototype.getBoundingClientRect = function () {
      if (this.tagName === 'ARTICLE') {
        const i = [...doc.querySelectorAll('#lista article')].indexOf(this);
        return { top: i * 100 - scroll, bottom: i * 100 + 90 - scroll, height: 90 };
      }
      return { top: 0, bottom: 0, height: 0 };
    };

    servidor.mensajes.unshift(nuevo(101), nuevo(100));
    await actualizar(app);
    assert.deepEqual(saltos, [200], 'compensó los dos mensajes nuevos de arriba');

    // Al principio de la página no se mueve nada: los nuevos se ven directamente.
    scroll = 0;
    saltos.length = 0;
    servidor.mensajes.unshift(nuevo(102));
    await actualizar(app);
    assert.deepEqual(saltos, []);
    assert.equal(articulos(app).length, 33);
  } finally { app.w.close(); }
});

test('tema: se aplica, se recuerda y por defecto es oscuro', async () => {
  const servidor = crearServidor([]);
  const app = await abrirApp(servidor);
  try {
    assert.equal(app.doc.documentElement.dataset.tema, 'oscuro');
    const sel = app.doc.getElementById('tema');
    sel.value = 'claro';
    sel.dispatchEvent(new app.w.Event('change', { bubbles: true }));
    assert.equal(app.doc.documentElement.dataset.tema, 'claro');
    const cfg = app.w.localStorage.getItem(CLAVE_CONFIG);
    assert.equal(JSON.parse(cfg).tema, 'claro');

    const otra = await abrirApp(servidor, { [CLAVE_CONFIG]: cfg });
    try {
      assert.equal(otra.doc.documentElement.dataset.tema, 'claro');
      assert.equal(otra.doc.getElementById('tema').value, 'claro');
    } finally { otra.w.close(); }
  } finally { app.w.close(); }
});

test('datos guardados dañados: avisa, conserva una copia y empieza de cero', async () => {
  const servidor = crearServidor([]);
  const app = await abrirApp(servidor, {
    [CLAVE_ESTADO]: '{esto no es json',
    [CLAVE_CONFIG]: JSON.stringify({ perfil: 'Perfil', clave: '', auto: true, tema: 'oscuro' }),
  });
  try {
    assert.equal(articulos(app).length, 0);
    assert.equal(app.doc.getElementById('aviso-datos').hidden, false);
    assert.equal(app.w.localStorage.getItem(CLAVE_ESTADO + ':corrupto'), '{esto no es json');
  } finally { app.w.close(); }
});

test('errores: clave inválida, fallo de Ceneka y servidor caído no tocan los datos', async () => {
  const servidor = crearServidor(Array.from({ length: 5 }, (_, i) => mensaje(i)));
  const app = await abrirApp(servidor);
  try {
    await actualizar(app);
    assert.equal(articulos(app).length, 5);

    servidor.respuestaEspecial = async () => ({ ok: false, status: 401, json: async () => ({}) });
    await actualizar(app);
    assert.match(estadoTexto(app), /Clave inválida/);
    assert.equal(app.doc.getElementById('ajustes').open, true);

    servidor.respuestaEspecial = async () => ({
      ok: false, status: 502,
      json: async () => ({ error: 'Ceneka respondió con un error.', estadoCeneka: 403 }),
    });
    await actualizar(app);
    assert.match(estadoTexto(app), /Ceneka respondió 403/);

    servidor.respuestaEspecial = async () => { throw new TypeError('Failed to fetch'); };
    await actualizar(app);
    assert.match(estadoTexto(app), /No se pudo contactar/);

    assert.equal(articulos(app).length, 5);
    assert.match(estadoTexto(app), /No se modificó nada/);
  } finally { app.w.close(); }
});

test('si la respuesta del servidor no tiene el formato esperado, avisa', async () => {
  const servidor = crearServidor([]);
  servidor.respuestaEspecial = async () => ({ ok: true, status: 200, json: async () => ({ otra: 'estructura' }) });
  const app = await abrirApp(servidor);
  try {
    await actualizar(app);
    assert.match(estadoTexto(app), /no tiene el formato esperado/);
    assert.equal(articulos(app).length, 0);
  } finally { app.w.close(); }
});

test('si la respuesta del servidor no es JSON, avisa', async () => {
  const servidor = crearServidor([]);
  servidor.respuestaEspecial = async () => ({
    ok: true, status: 200, json: async () => { throw new SyntaxError('Unexpected token <'); },
  });
  const app = await abrirApp(servidor);
  try {
    await actualizar(app);
    assert.match(estadoTexto(app), /no es JSON válido/);
  } finally { app.w.close(); }
});

test('una URL inválida se rechaza sin hacer pedidos', async () => {
  const servidor = crearServidor([]);
  const app = await abrirApp(servidor);
  try {
    await actualizar(app, 'https://otro-sitio.com/alguien');
    assert.match(estadoTexto(app), /Ingresá la URL/);
    assert.equal(servidor.pedidos.length, 0);
  } finally { app.w.close(); }
});

test('el texto de los mensajes nunca se interpreta como HTML y conserva saltos de línea', async () => {
  const servidor = crearServidor([
    mensaje(0, { contenido: '<img src=x onerror="window.pwned=1"> hola\nsegunda línea', remitente: '<b>Intruso</b>' }),
  ]);
  const app = await abrirApp(servidor);
  try {
    await actualizar(app);
    assert.equal(app.doc.querySelectorAll('#lista img').length, 0);
    assert.equal(app.doc.querySelectorAll('#lista b').length, 0);
    assert.equal(app.w.pwned, undefined);
    assert.match(articulos(app)[0].querySelector('.texto').textContent, /<img src=x.*\nsegunda línea/);
  } finally { app.w.close(); }
});

test('exportar e importar: ida y vuelta conserva mensajes y estados de lectura', async () => {
  const servidor = crearServidor(Array.from({ length: 4 }, (_, i) => mensaje(i)));
  const app = await abrirApp(servidor);
  try {
    await actualizar(app);
    articulos(app)[0].querySelector('button[data-accion="leido"]').click();
    await esperar(400);
    const exportado = app.w.localStorage.getItem(CLAVE_ESTADO);

    const otra = await abrirApp(servidor);
    try {
      const archivo = { size: exportado.length, text: async () => exportado };
      const entrada = otra.doc.getElementById('archivo-importar');
      Object.defineProperty(entrada, 'files', { value: [archivo], configurable: true });
      entrada.dispatchEvent(new otra.w.Event('change', { bubbles: true }));
      await esperar(100);
      assert.equal(articulos(otra).length, 4);
      assert.ok(articulos(otra)[0].classList.contains('leido'));
      assert.match(estadoTexto(otra), /Datos importados: 4 mensajes/);
    } finally { otra.w.close(); }
  } finally { app.w.close(); }
});

// ---------- Mejoras v0.4.0 ----------

test('por defecto el más viejo va primero y la preferencia de orden se recuerda', async () => {
  const servidor = crearServidor(Array.from({ length: 5 }, (_, i) => mensaje(i)));
  const app = await abrirApp(servidor, {}, { orden: 'defecto' });
  try {
    await actualizar(app);
    assert.equal(app.doc.getElementById('f-orden').value, 'viejos');
    assert.deepEqual(remitentes(app), ['Usuario 4', 'Usuario 3', 'Usuario 2', 'Usuario 1', 'Usuario 0']);

    const sel = app.doc.getElementById('f-orden');
    sel.value = 'nuevos';
    sel.dispatchEvent(new app.w.Event('input', { bubbles: true }));
    assert.deepEqual(remitentes(app), ['Usuario 0', 'Usuario 1', 'Usuario 2', 'Usuario 3', 'Usuario 4']);
    assert.equal(JSON.parse(app.w.localStorage.getItem(CLAVE_CONFIG)).orden, 'nuevos');

    // Al reabrir se respeta lo elegido.
    const config = app.w.localStorage.getItem(CLAVE_CONFIG);
    const estadoGuardado = app.w.localStorage.getItem(CLAVE_ESTADO);
    const otra = await abrirApp(servidor, { [CLAVE_CONFIG]: config, [CLAVE_ESTADO]: estadoGuardado }, { orden: 'defecto' });
    try {
      assert.equal(otra.doc.getElementById('f-orden').value, 'nuevos');
      assert.equal(remitentes(otra)[0], 'Usuario 0');
    } finally { otra.w.close(); }
  } finally { app.w.close(); }
});

test('cola: con "No leídos" y más viejo primero se lee en orden de llegada', async () => {
  const servidor = crearServidor(Array.from({ length: 6 }, (_, i) => mensaje(i)));
  const app = await abrirApp(servidor, {}, { orden: 'defecto' });
  try {
    await actualizar(app);
    articulos(app)[0].querySelector('button[data-accion="leido"]').click(); // el más viejo
    const f = app.doc.getElementById('f-estado');
    f.value = 'nuevos';
    f.dispatchEvent(new app.w.Event('input', { bubbles: true }));
    assert.equal(remitentes(app)[0], 'Usuario 4', 'el próximo de la cola es el siguiente más viejo');
    assert.equal(articulos(app).length, 5);
  } finally { app.w.close(); }
});

test('más viejo primero: los mensajes nuevos se agregan al final y la lectura no se mueve', async () => {
  const servidor = crearServidor(Array.from({ length: 30 }, (_, i) => mensaje(i)));
  const app = await abrirApp(servidor, {}, { orden: 'defecto' });
  try {
    await actualizar(app);
    const { w, doc } = app;
    let scroll = 500;
    const saltos = [];
    Object.defineProperty(w, 'scrollY', { get: () => scroll, configurable: true });
    w.scrollBy = (x, y) => { saltos.push(y); scroll += y; };
    w.Element.prototype.getBoundingClientRect = function () {
      if (this.tagName === 'ARTICLE') {
        const i = [...doc.querySelectorAll('#lista article')].indexOf(this);
        return { top: i * 100 - scroll, bottom: i * 100 + 90 - scroll, height: 90 };
      }
      return { top: 0, bottom: 0, height: 0 };
    };
    const antes = remitentes(app).slice(0, 5);
    servidor.mensajes.unshift(nuevo(101), nuevo(100));
    await actualizar(app);
    assert.deepEqual(saltos, [], 'no hace falta compensar nada');
    assert.deepEqual(remitentes(app).slice(0, 5), antes, 'lo que ya estaba sigue en el mismo lugar');
    assert.match(estadoTexto(app), /2 mensajes nuevos/);
    // Al llegar al final de la lista, los nuevos están ahí.
    const f = doc.getElementById('f-estado');
    f.value = 'nuevos';
    f.dispatchEvent(new w.Event('input', { bubbles: true }));
    assert.equal(remitentes(app).at(-1), 'Usuario 101', 'el más reciente queda al final');
  } finally { app.w.close(); }
});

test('moneda: pesos (valor) o dólares (monto), se recuerda, y el color no depende de la moneda', async () => {
  const servidor = crearServidor([
    mensaje(0, { importeNum: 160.8, monto: 0.1 }),   // sin color
    mensaje(1, { importeNum: 8040, monto: 5 }),      // nivel 2
    mensaje(2, { importeNum: 80400, monto: 50 }),    // nivel 5
    mensaje(3, { importeNum: 3000, monto: null }),   // sin monto: sin color
  ]);
  const app = await abrirApp(servidor);
  try {
    await actualizar(app);
    const importes = () => [...articulos(app)].map((a) => a.querySelector('.importe').textContent);
    const niveles = () => [...articulos(app)].map((a) => a.dataset.nivel || '');
    assert.deepEqual(importes(), ['$ 161', '$ 8.040', '$ 80.400', '$ 3.000']);
    assert.deepEqual(niveles(), ['', '2', '5', '']);

    const sel = app.doc.getElementById('f-moneda');
    sel.value = 'usd';
    sel.dispatchEvent(new app.w.Event('input', { bubbles: true }));
    assert.deepEqual(importes(), ['US$ 0,10', 'US$ 5,00', 'US$ 50,00', 'US$ —']);
    assert.deepEqual(niveles(), ['', '2', '5', ''], 'los mismos colores en las dos monedas');
    assert.equal(JSON.parse(app.w.localStorage.getItem(CLAVE_CONFIG)).moneda, 'usd');
  } finally { app.w.close(); }
});

test('moneda guardada se aplica al reabrir', async () => {
  const servidor = crearServidor([mensaje(0, { importeNum: 160.8, monto: 0.1 })]);
  const app = await abrirApp(servidor);
  try {
    await actualizar(app);
    const sel = app.doc.getElementById('f-moneda');
    sel.value = 'usd';
    sel.dispatchEvent(new app.w.Event('input', { bubbles: true }));
    await esperar(400);
    const otra = await abrirApp(servidor, {
      [CLAVE_CONFIG]: app.w.localStorage.getItem(CLAVE_CONFIG),
      [CLAVE_ESTADO]: app.w.localStorage.getItem(CLAVE_ESTADO),
    });
    try {
      assert.equal(otra.doc.getElementById('f-moneda').value, 'usd');
      assert.equal(otra.doc.querySelector('.importe').textContent, 'US$ 0,10');
    } finally { otra.w.close(); }
  } finally { app.w.close(); }
});

test('botón flotante: solo aparece cuando el de arriba sale de pantalla, actualiza y muestra los sin leer', async () => {
  const servidor = crearServidor(Array.from({ length: 4 }, (_, i) => mensaje(i)));
  const app = await abrirApp(servidor);
  try {
    const { w, doc } = app;
    const flotante = doc.getElementById('btn-flotante');
    assert.equal(flotante.hidden, true, 'al abrir no se ve');

    await actualizar(app);
    let arriba = 40; // posición inferior del botón de actualizar de arriba
    const original = w.Element.prototype.getBoundingClientRect;
    w.Element.prototype.getBoundingClientRect = function () {
      if (this.id === 'btn-actualizar') return { top: arriba - 30, bottom: arriba, height: 30 };
      return original.call(this);
    };
    const hayScroll = async () => { w.dispatchEvent(new w.Event('scroll')); await esperar(60); };

    await hayScroll();
    assert.equal(flotante.hidden, true, 'con el botón de arriba a la vista sigue oculto');

    arriba = -10; // la barra salió de pantalla
    await hayScroll();
    assert.equal(flotante.hidden, false);
    assert.match(flotante.textContent, /4 sin leer/);

    const antes = servidor.pedidos.length;
    servidor.mensajes.unshift(nuevo(9));
    flotante.click();
    const limite = Date.now() + 3000;
    while (doc.getElementById('btn-actualizar').disabled || servidor.pedidos.length === antes) {
      if (Date.now() > limite) throw new Error('no actualizó');
      await esperar(5);
    }
    await esperar(20);
    assert.equal(articulos(app).length, 5);
    assert.match(flotante.textContent, /5 sin leer/);

    arriba = 20; // vuelve a verse el de arriba
    await hayScroll();
    assert.equal(flotante.hidden, true);
  } finally { app.w.close(); }
});

test('la barra de herramientas ya no queda pegada arriba', () => {
  const css = fs.readFileSync(path.join(PUBLIC, 'style.css'), 'utf8');
  assert.equal(/position:\s*sticky/.test(css), false);
});

test('primera carga: si hay más de 10 páginas dentro de las 24 h, trae 500 y avisa que pueden faltar los más antiguos', async () => {
  const servidor = crearServidor(Array.from({ length: 700 }, (_, i) => mensaje(i, { antiguedad: 'Hace 2 horas' })));
  const app = await abrirApp(servidor);
  try {
    await actualizar(app);
    assert.equal(servidor.pedidos.length, 10);
    assert.match(contadores(app), /500 mensajes/);
    assert.match(estadoTexto(app), /Se alcanzó el tope de 10 páginas \(500 mensajes\)/);
  } finally { app.w.close(); }
});

test('primera carga: 120 mensajes de hoy se traen completos y sin aviso de tope', async () => {
  const servidor = crearServidor(Array.from({ length: 120 }, (_, i) => mensaje(i, { antiguedad: 'Hace 2 horas' })));
  const app = await abrirApp(servidor);
  try {
    await actualizar(app);
    assert.match(contadores(app), /120 mensajes/);
    assert.doesNotMatch(estadoTexto(app), /tope/);
  } finally { app.w.close(); }
});
