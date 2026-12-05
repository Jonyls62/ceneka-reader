'use strict';
// Tarjetas de la lista: Ceneka y YouTube. Se cargan los scripts reales de public/ en jsdom.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const PUBLIC = path.join(__dirname, '..', 'public');
function cargar(scripts = ['parser.js', 'core.js', 'colores-youtube.js', 'nodos.js']) {
  const dom = new JSDOM('<!doctype html><body></body>', { runScripts: 'outside-only' });
  for (const s of scripts) dom.window.eval(fs.readFileSync(path.join(PUBLIC, s), 'utf8'));
  return dom.window;
}
const AHORA = Date.now();
const pago = (id, extra = {}) => ({
  id, tipo: 'superchat', ts: AHORA - 60_000, autor: 'Ana', autorId: 'UC1', texto: 'hola <b>no es html</b>', importeTexto: 'MX$4,999.00',
  moneda: 'MXN', importeMicros: 1, tier: 4, colores: null, detalle: '', fuente: 'api', ...extra,
});
const ceneka = (extra = {}) => ({
  id: 9, importe: '$ 100', importeNum: 100, monto: 12, remitente: 'Cen', contenido: 'hola', antiguedad: 'Hace 1 minuto',
  aproxMs: AHORA - 60_000, vistoMs: AHORA, leido: false, privado: false, ...extra,
});
const nodoYT = (w, p, ...resto) => w.CenekaNodos.crearNodo(w.CenekaCore.crearMensajeYouTube(p, AHORA), 'ars', ...resto);

test('tarjeta de Super Chat: etiqueta, importe tal cual, autor y texto seguro', () => {
  const w = cargar();
  const n = nodoYT(w, pago('a'));
  assert.equal(n.dataset.origen, 'youtube');
  assert.equal(n.dataset.id, 'yt:a');
  assert.equal(n.dataset.tipo, 'superchat');
  assert.equal(n.querySelector('.origen').textContent, 'YouTube · Super Chat');
  assert.equal(n.querySelector('.importe').textContent, 'MX$4,999.00');
  assert.equal(n.querySelector('.remitente').textContent, 'Ana');
  assert.equal(n.querySelector('.texto').textContent, 'hola <b>no es html</b>');
  assert.equal(n.querySelector('.texto b'), null, 'el texto nunca se inserta como HTML');
  assert.equal(n.querySelector('time').dataset.ms, String(AHORA - 60_000));
  assert.ok(!/Aproximado/.test(n.querySelector('time').title), 'la hora de YouTube es exacta');
  assert.equal(n.querySelector('.btn-leido').dataset.accion, 'leido');
});

test('el importe de YouTube no cambia con el selector de moneda', () => {
  const w = cargar();
  const m = w.CenekaCore.crearMensajeYouTube(pago('a'), AHORA);
  assert.equal(w.CenekaNodos.crearNodo(m, 'usd').querySelector('.importe').textContent, 'MX$4,999.00');
  assert.equal(w.CenekaNodos.crearNodo(m, 'ars').querySelector('.importe').textContent, 'MX$4,999.00');
});

test('los colores salen de la tabla por nivel, y los reales del pago mandan', () => {
  const w = cargar();
  const porNivel = nodoYT(w, pago('a', { tier: 4 }));
  assert.equal(porNivel.style.getPropertyValue('--yt-cuerpo'), '#ffca28');
  assert.equal(porNivel.style.getPropertyValue('--yt-cuerpo-fg'), '#000000');
  assert.equal(porNivel.dataset.provisional, undefined, 'el nivel 4 está confirmado');
  const reales = { cabecera: '#111111', textoCabecera: '#eeeeee', cuerpo: '#222222', textoCuerpo: '#dddddd' };
  const real = nodoYT(w, pago('b', { tier: 4, colores: reales }));
  assert.equal(real.style.getPropertyValue('--yt-cuerpo'), '#222222');
  assert.equal(real.style.getPropertyValue('--yt-cuerpo-fg'), '#dddddd');
  assert.equal(nodoYT(w, pago('c', { tier: 1 })).dataset.provisional, '1', 'nivel sin confirmar');
});

test('un color malicioso en el pago no llega al estilo', () => {
  const w = cargar();
  const n = nodoYT(w, pago('a', { tier: 2, colores: { cabecera: 'red; background:url(//x)', textoCabecera: '#ffffff', cuerpo: '#000000', textoCuerpo: '#000000' } }));
  assert.equal(n.style.getPropertyValue('--yt-cuerpo'), '#00e5ff', 'cae a la tabla del nivel');
  assert.ok(!/url\(/.test(n.getAttribute('style')));
});

test('Super Sticker con su descripción', () => {
  const w = cargar();
  const n = nodoYT(w, pago('s', { tipo: 'supersticker', texto: 'gato bailando', importeTexto: 'ARS 500.00', tier: 5 }));
  assert.equal(n.querySelector('.origen').textContent, 'YouTube · Super Sticker');
  assert.equal(n.querySelector('.texto').textContent, 'gato bailando');
});

test('membresía: muestra el detalle en lugar del importe y su color propio', () => {
  const w = cargar();
  const n = nodoYT(w, pago('m', { tipo: 'membresia', importeTexto: '', moneda: '', importeMicros: null, tier: null, texto: '', detalle: 'Nuevo miembro · VIP' }));
  assert.equal(n.querySelector('.origen').textContent, 'YouTube · Membresía');
  assert.equal(n.querySelector('.importe').textContent, 'Nuevo miembro · VIP');
  assert.equal(n.style.getPropertyValue('--yt-cuerpo'), '#0f9d58');
  const sin = nodoYT(w, pago('m2', { tipo: 'membresia', importeTexto: '', tier: null, texto: '', detalle: '' }));
  assert.equal(sin.querySelector('.importe').textContent, 'Nuevo miembro');
});

test('sin comentario, el cuerpo queda oculto; sin nombre, se muestra "Sin nombre"', () => {
  const w = cargar();
  const n = nodoYT(w, pago('a', { texto: '', autor: '' }));
  assert.equal(n.querySelector('.texto').hidden, true);
  assert.equal(n.dataset.sinTexto, '1');
  assert.equal(n.querySelector('.remitente').textContent, 'Sin nombre');
  assert.equal(nodoYT(w, pago('b')).dataset.sinTexto, undefined);
});

test('los enlaces de un pago de YouTube son clicables y seguros', () => {
  const w = cargar();
  const n = nodoYT(w, pago('a', { texto: 'mirá https://example.com/x ya' }));
  const a = n.querySelector('.texto a');
  assert.equal(a.href, 'https://example.com/x');
  assert.equal(a.rel, 'noopener noreferrer');
  assert.ok(n.querySelector('.btn-copiar'));
  const malo = nodoYT(w, pago('b', { texto: 'javascript:alert(1)' }));
  assert.equal(malo.querySelector('.texto a'), null);
});

test('un mensaje leído se marca como tal', () => {
  const w = cargar();
  const m = w.CenekaCore.crearMensajeYouTube(pago('a'), AHORA);
  m.leido = true;
  const n = w.CenekaNodos.crearNodo(m, 'ars');
  assert.ok(n.classList.contains('leido'));
  assert.equal(n.querySelector('.btn-leido').textContent, 'Marcar como no leído');
});

test('sin el módulo de colores la tarjeta igual se dibuja (sin colores propios)', () => {
  const w = cargar(['parser.js', 'core.js', 'nodos.js']);
  const n = nodoYT(w, pago('a'));
  assert.equal(n.querySelector('.importe').textContent, 'MX$4,999.00');
  assert.equal(n.style.getPropertyValue('--yt-cuerpo'), '');
});

test('la tarjeta de Ceneka no cambia, y solo lleva etiqueta si se pide', () => {
  const w = cargar();
  const sin = w.CenekaNodos.crearNodo(ceneka(), 'ars');
  assert.equal(sin.querySelector('.origen'), null);
  assert.equal(sin.dataset.origen, undefined);
  assert.equal(sin.dataset.id, '9');
  assert.equal(sin.querySelector('.importe').textContent, '$ 100');
  const con = w.CenekaNodos.crearNodo(ceneka(), 'usd', true);
  assert.equal(con.querySelector('.origen').textContent, 'Ceneka');
  assert.equal(con.querySelector('.importe').textContent, 'US$ 12,00');
  assert.equal(con.dataset.nivel, '3', 'US$ 12 está sobre el umbral de 10');
  assert.deepEqual([...con.querySelector('.msg-cab').children].map((c) => c.className), ['origen', 'importe', 'remitente', 'antig']);
});

test('la tarjeta de YouTube lleva el icono propio (decorativo) antes de la etiqueta, y la de Ceneka no', () => {
  const w = cargar();
  const n = nodoYT(w, pago('i'));
  const icono = n.querySelector('.msg-cab > img.yt-icono');
  assert.ok(icono);
  assert.match(icono.getAttribute('src'), /^youtube\.(svg|webp|png)$/);
  assert.equal(icono.getAttribute('alt'), '', 'decorativo: el texto de la etiqueta ya dice YouTube');
  assert.equal(icono.nextElementSibling.className, 'origen');
  assert.match(n.querySelector('.origen').textContent, /^YouTube · Super Chat$/);
  assert.equal(w.CenekaNodos.crearNodo(ceneka(), 'ars', true).querySelector('img'), null);
  assert.ok(fs.existsSync(path.join(PUBLIC, icono.getAttribute('src'))));
});
