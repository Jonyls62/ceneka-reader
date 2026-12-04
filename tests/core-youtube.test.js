'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../public/core.js');

const AHORA = 1_700_000_000_000;
const pago = (id, extra = {}) => ({
  id, tipo: 'superchat', ts: AHORA - 60_000, autor: 'Ana', autorId: 'UC1', texto: 'hola', importeTexto: 'ARS 100.00',
  moneda: 'ARS', importeMicros: 100_000_000, tier: 4, colores: null, detalle: '', fuente: 'api', ...extra,
});
const cen = (id, aproxMs, extra = {}) => ({
  id, importe: '$ 1', importeNum: 1, monto: 0.1, remitente: 'C' + id, contenido: 'c', antiguedad: 'Hace 1 minuto',
  aproxMs, vistoMs: aproxMs, leido: false, privado: false, ...extra,
});
const yt = (ytId, ts, extra = {}) => C.crearMensajeYouTube(pago(ytId, { ts, ...extra }), AHORA);
const ids = (l) => l.map((m) => m.id);
const vacio = () => C.crearEstadoVacio('perfil');

test('un pago de YouTube se convierte en mensaje con id propio y la hora real', () => {
  const m = C.crearMensajeYouTube(pago('abc'), AHORA);
  assert.equal(m.id, 'yt:abc');
  assert.equal(m.ytId, 'abc');
  assert.equal(m.origen, 'youtube');
  assert.equal(m.aproxMs, AHORA - 60_000);
  assert.equal(m.vistoMs, AHORA);
  assert.equal(m.remitente, 'Ana');
  assert.equal(m.contenido, 'hola');
  assert.equal(m.importeTexto, 'ARS 100.00', 'el importe tal cual, sin convertir');
  assert.equal(m.leido, false);
  assert.equal(m.privado, false);
  assert.equal(m.fuente, 'api');
  assert.equal(C.origenDe(m), 'youtube');
});

test('los mensajes de Ceneka no llevan origen y se reconocen como tales', () => {
  assert.equal(C.origenDe(cen(5, 1)), 'ceneka');
  assert.equal(C.origenDe(null), 'ceneka');
});

test('un pago inválido no genera mensaje', () => {
  for (const malo of [null, 'x', pago(''), pago('a', { tipo: 'chat' }), pago('a', { ts: 0 }), pago('a', { ts: NaN }), pago('x'.repeat(201))]) {
    assert.equal(C.crearMensajeYouTube(malo, AHORA), null);
  }
});

test('el mensaje recorta textos largos y descarta números y colores inválidos', () => {
  const m = C.crearMensajeYouTube(pago('a', { texto: 't'.repeat(9000), autor: 'a'.repeat(900), tier: 2.5, colores: { cabecera: 'red' }, fuente: 'otra' }), AHORA);
  assert.equal(m.contenido.length, 5000);
  assert.equal(m.remitente.length, 200);
  assert.equal(m.tier, null);
  assert.equal(m.colores, null);
  assert.equal(m.fuente, '');
});

test('agregarNuevosYouTube ignora lo ya guardado y no toca ultimaActualizacion', () => {
  let e = C.agregarNuevosYouTube(vacio(), [pago('a'), pago('b'), pago('a')], AHORA);
  assert.deepEqual(ids(e.mensajes).sort(), ['yt:a', 'yt:b']);
  const e2 = C.agregarNuevosYouTube(e, [pago('b'), pago('c')], AHORA);
  assert.deepEqual(ids(e2.mensajes).sort(), ['yt:a', 'yt:b', 'yt:c']);
  assert.equal(e2.ultimaActualizacion, null);
  assert.equal(C.agregarNuevosYouTube(e2, [pago('c'), null], AHORA), e2, 'sin nuevos devuelve el mismo estado');
});

test('un id de YouTube nunca choca con uno de Ceneka', () => {
  const e = C.agregarNuevos(vacio(), [{ id: 12, importeNum: 1, monto: 1, antiguedad: 'Hace 1 minuto', remitente: 'X', contenido: 'y', privado: false }], AHORA);
  const e2 = C.agregarNuevosYouTube(e, [pago('12')], AHORA);
  assert.equal(e2.mensajes.length, 2);
});

test('agregar donaciones de Ceneka a una lista mezclada no desordena ni rompe lo de YouTube', () => {
  let e = C.agregarNuevosYouTube(vacio(), [pago('a', { ts: AHORA - 120_000 })], AHORA);
  e = C.agregarNuevos(e, [{ id: 5, importeNum: 1, monto: 1, antiguedad: 'Hace 1 minuto', remitente: 'X', contenido: 'y', privado: false }], AHORA);
  assert.deepEqual(ids(e.mensajes), [5, 'yt:a']);
  assert.ok(e.mensajes.every((m) => m.id !== undefined));
});

// ---------- Orden ----------

test('dentro de cada fuente el orden es exacto aunque las horas aproximadas se contradigan', () => {
  // Ceneka: el id manda. Las horas aproximadas están "al revés" a propósito.
  const c = [cen(1, 5000), cen(2, 4000), cen(3, 6000)];
  assert.deepEqual(ids(C.ordenar(c, 'viejos')), [1, 2, 3]);
  assert.deepEqual(ids(C.ordenar(c, 'nuevos')), [3, 2, 1]);
  const y = [yt('c', 3000), yt('a', 1000), yt('b', 2000)];
  assert.deepEqual(ids(C.ordenar(y, 'viejos')), ['yt:a', 'yt:b', 'yt:c']);
  assert.deepEqual(ids(C.ordenar(y, 'nuevos')), ['yt:c', 'yt:b', 'yt:a']);
});

test('las dos fuentes se entrelazan por hora, y un orden es el espejo del otro', () => {
  const lista = [cen(1, 1000), cen(2, 3000), cen(3, 5000), yt('a', 2000), yt('b', 4000), yt('c', 6000)];
  assert.deepEqual(ids(C.ordenar(lista, 'viejos')), [1, 'yt:a', 2, 'yt:b', 3, 'yt:c']);
  assert.deepEqual(ids(C.ordenar(lista, 'nuevos')), ['yt:c', 3, 'yt:b', 2, 'yt:a', 1]);
});

test('el entrelazado no depende del orden en que estaba guardada la lista', () => {
  const lista = [cen(1, 1000), cen(2, 3000), yt('a', 2000), yt('b', 4000)];
  const esperado = ids(C.ordenar(lista, 'viejos'));
  for (const perm of [[3, 2, 1, 0], [2, 0, 3, 1], [1, 3, 0, 2]]) {
    assert.deepEqual(ids(C.ordenar(perm.map((i) => lista[i]), 'viejos')), esperado);
  }
});

test('con la misma hora: en "viejos" primero Ceneka, en "nuevos" primero YouTube (espejo)', () => {
  const lista = [cen(1, 1000), yt('a', 1000)];
  assert.deepEqual(ids(C.ordenar(lista, 'viejos')), [1, 'yt:a']);
  assert.deepEqual(ids(C.ordenar(lista, 'nuevos')), ['yt:a', 1]);
});

test('dos pagos de YouTube con la misma hora quedan en un orden fijo y espejado', () => {
  const lista = [yt('b', 1000), yt('a', 1000)];
  assert.deepEqual(ids(C.ordenar(lista, 'viejos')), ['yt:a', 'yt:b']);
  assert.deepEqual(ids(C.ordenar(lista, 'nuevos')), ['yt:b', 'yt:a']);
  assert.deepEqual(ids(C.ordenar(C.ordenar(lista, 'nuevos'), 'nuevos')), ['yt:b', 'yt:a'], 'reordenar no los voltea');
});

test('ordenar no modifica la lista original', () => {
  const lista = [cen(2, 1), cen(1, 1), yt('a', 1)];
  const copia = lista.slice();
  C.ordenar(lista, 'viejos');
  assert.deepEqual(lista, copia);
});

// ---------- Filtros y retención ----------

test('el filtro por fuente deja solo Ceneka o solo YouTube', () => {
  const lista = [cen(1, 1), yt('a', 2)];
  assert.deepEqual(ids(C.filtrar(lista, { origen: 'ceneka' })), [1]);
  assert.deepEqual(ids(C.filtrar(lista, { origen: 'youtube' })), ['yt:a']);
  assert.equal(C.filtrar(lista, { origen: 'todos' }).length, 2);
  assert.equal(C.filtrar(lista, {}).length, 2);
  assert.equal(C.filtrar(lista, { origen: 'inventado' }).length, 2);
});

test('la búsqueda encuentra por autor, texto y detalle de la membresía', () => {
  const lista = [yt('a', 1, { autor: 'Beatriz', texto: 'saludos' }), yt('m', 2, { tipo: 'membresia', detalle: 'Nuevo miembro · Nivel VIP', texto: '', importeTexto: '' })];
  assert.deepEqual(ids(C.filtrar(lista, { texto: 'beatriz' })), ['yt:a']);
  assert.deepEqual(ids(C.filtrar(lista, { texto: 'vip' })), ['yt:m']);
});

test('el estado leído y "solo enlaces" valen también para YouTube', () => {
  const lista = [yt('a', 1, { texto: 'mirá https://example.com/x' }), yt('b', 2)];
  lista[1].leido = true;
  assert.deepEqual(ids(C.filtrar(lista, { soloEnlaces: true })), ['yt:a']);
  assert.deepEqual(ids(C.filtrar(lista, { estado: 'leidos' })), ['yt:b']);
  assert.deepEqual(ids(C.filtrar(lista, { estado: 'nuevos' })), ['yt:a']);
});

test('la retención de 7 días descarta también pagos viejos de YouTube', () => {
  const e = { ...vacio(), mensajes: [yt('viejo', AHORA - 8 * 86_400_000), yt('nuevo', AHORA - 1000)] };
  const r = C.purgarAntiguos(e, AHORA);
  assert.equal(r.borrados, 1);
  assert.deepEqual(ids(r.estado.mensajes), ['yt:nuevo']);
});

test('la ventana de 24 h no descarta mensajes de YouTube (no tienen antigüedad relativa)', () => {
  assert.equal(C.dentroDeVentana(yt('a', 1), 24), true);
});

// ---------- Lo guardado ----------

test('pagosConocidosYouTube entrega lo que necesita el proveedor y no incluye a Ceneka', () => {
  const e = { ...vacio(), mensajes: [cen(1, 1), yt('a', 5000, { autorId: 'UC9', fuente: 'innertube' })] };
  assert.deepEqual(C.pagosConocidosYouTube(e), [{ id: 'a', ts: 5000, autorId: 'UC9', tipo: 'superchat', fuente: 'innertube' }]);
});

test('exportar e importar una lista mezclada conserva todo', () => {
  let e = C.agregarNuevosYouTube(vacio(), [pago('a', { colores: { cabecera: '#111111', textoCabecera: '#ffffff', cuerpo: '#222222', textoCuerpo: '#ffffff' }, tier: 5 })], AHORA);
  e = C.agregarNuevos(e, [{ id: 7, importeNum: 50, monto: 0.3, antiguedad: 'Hace 2 minutos', remitente: 'Cen', contenido: 'hola', privado: false }], AHORA);
  e.mensajes.find((m) => m.id === 'yt:a').leido = true;
  const r = C.validarImportacion(JSON.parse(JSON.stringify(e)));
  assert.equal(r.ok, true);
  assert.deepEqual(r.estado.mensajes, e.mensajes);
});

test('importar rechaza mensajes de YouTube inválidos o con id que no corresponde', () => {
  const base = C.agregarNuevosYouTube(vacio(), [pago('a')], AHORA);
  const con = (cambio) => JSON.parse(JSON.stringify({ ...base, mensajes: [{ ...base.mensajes[0], ...cambio }] }));
  assert.equal(C.validarImportacion(con({})).ok, true);
  for (const cambio of [{ id: 'yt:otro' }, { id: 5 }, { ytId: '' }, { tipo: 'chat' }, { aproxMs: 'ayer' }]) {
    assert.equal(C.validarImportacion(con(cambio)).ok, false, JSON.stringify(cambio));
  }
});

test('importar sanea colores y textos de YouTube, y descarta repetidos', () => {
  const base = C.agregarNuevosYouTube(vacio(), [pago('a')], AHORA);
  const m = { ...base.mensajes[0], colores: { cabecera: 'red; x:y', textoCabecera: '#fff', cuerpo: '#000', textoCuerpo: '#000' }, contenido: 'x'.repeat(9000) };
  const r = C.validarImportacion(JSON.parse(JSON.stringify({ ...base, mensajes: [m, m] })));
  assert.equal(r.ok, true);
  assert.equal(r.estado.mensajes.length, 1);
  assert.equal(r.estado.mensajes[0].colores, null);
  assert.equal(r.estado.mensajes[0].contenido.length, 5000);
});

test('el nivel (tier) fuera de 0 a 100 se descarta', () => {
  assert.equal(C.crearMensajeYouTube(pago('a', { tier: 101 }), AHORA).tier, null);
  assert.equal(C.crearMensajeYouTube(pago('a', { tier: -1 }), AHORA).tier, null);
  assert.equal(C.crearMensajeYouTube(pago('a', { tier: 0 }), AHORA).tier, 0);
  assert.equal(C.crearMensajeYouTube(pago('a', { tier: 100 }), AHORA).tier, 100);
});
