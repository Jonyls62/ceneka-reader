'use strict';
// Estado propio de YouTube (el directo actual), el campo del link y su guardado local.
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../public/core.js');
const { crearAlmacen, CLAVE_YOUTUBE } = require('../public/almacen.js');

const ID = 'dQw4w9WgXcQ';
const AHORA = 1_700_000_000_000;
const pago = (id, extra = {}) => ({
  id, tipo: 'superchat', ts: AHORA - 1000, autor: 'Ana', autorId: 'UC1', texto: 'hola', importeTexto: 'ARS 100.00',
  moneda: 'ARS', importeMicros: 1, tier: 4, colores: null, detalle: '', fuente: 'api', ...extra,
});
const conPagos = (video = ID) => C.agregarNuevosYouTube({ ...C.crearEstadoYouTube(video), cursor: 'CUR', ultimaLectura: 123 }, [pago('a'), pago('b')], AHORA);

// Almacenamiento falso con la forma de localStorage.
function falso(inicial = {}, { falla = false } = {}) {
  const datos = { ...inicial };
  return {
    datos,
    getItem: (k) => { if (falla) throw new Error('bloqueado'); return k in datos ? datos[k] : null; },
    setItem: (k, v) => { if (falla) throw new Error('lleno'); datos[k] = String(v); },
    removeItem: (k) => { delete datos[k]; },
  };
}

// ---------- Link o id del video ----------

test('extraerVideoId acepta el id suelto y las formas habituales del link', () => {
  for (const t of [
    ID, '  ' + ID + '  ',
    'https://www.youtube.com/watch?v=' + ID, 'https://www.youtube.com/watch?v=' + ID + '&t=30s&list=PL1',
    'https://youtube.com/watch?feature=share&v=' + ID, 'youtube.com/watch?v=' + ID, 'www.youtube.com/watch?v=' + ID,
    'https://m.youtube.com/watch?v=' + ID, 'https://music.youtube.com/watch?v=' + ID,
    'https://youtu.be/' + ID, 'youtu.be/' + ID + '?si=abc', 'http://youtu.be/' + ID + '/',
    'https://www.youtube.com/live/' + ID + '?feature=share', 'https://www.youtube.com/shorts/' + ID,
    'https://www.youtube.com/embed/' + ID, 'https://www.youtube.com/v/' + ID,
  ]) assert.equal(C.extraerVideoId(t), ID, t);
});

test('extraerVideoId rechaza lo que no es un video de YouTube', () => {
  for (const t of [
    '', '   ', null, undefined, 5, 'corto', ID + 'x', 'abc def ghi', 'hola.com',
    'https://evil.com/watch?v=' + ID, 'https://youtube.com.evil.com/watch?v=' + ID, 'https://notyoutube.com/watch?v=' + ID,
    'https://evil.com/youtu.be/' + ID, 'https://www.youtube.com/@canal/live', 'https://www.youtube.com/watch',
    'https://www.youtube.com/watch?v=corto', 'https://www.youtube.com/watch?v=' + ID + 'x', 'https://youtu.be/', 'https://youtu.be/corto',
    'https://evilyoutu.be/' + ID, 'https://youtu.be.evil.com/' + ID, 'https://www.youtube.com/playlist?list=' + ID, 'javascript:alert(1)', 'https://ceneka.net/' + ID,
  ]) assert.equal(C.extraerVideoId(t), null, String(t));
});

// ---------- Estado ----------

test('el estado vacío de YouTube', () => {
  assert.deepEqual(C.crearEstadoYouTube(), { version: 1, video: '', cursor: null, ultimaLectura: 0, ultimaActualizacion: null, mensajes: [] });
  assert.equal(C.crearEstadoYouTube(ID).video, ID);
  assert.equal(C.RETENCION_YOUTUBE_DIAS < 7, true, 'dura menos que los mensajes de Ceneka');
});

test('cambiarVideo: con el mismo video no toca nada', () => {
  const e = conPagos();
  assert.equal(C.cambiarVideo(e, ID, false), e);
});

test('cambiarVideo: otro directo empieza de cero (sin cursor ni pagos) salvo que se conserve', () => {
  const e = conPagos();
  const nuevo = 'AAAAAAAAAAA';
  const limpio = C.cambiarVideo(e, nuevo, false);
  assert.deepEqual([limpio.video, limpio.cursor, limpio.ultimaLectura, limpio.mensajes.length], [nuevo, null, 0, 0]);
  const conservado = C.cambiarVideo(e, nuevo, true);
  assert.deepEqual([conservado.video, conservado.cursor, conservado.ultimaLectura, conservado.mensajes.length], [nuevo, null, 0, 2]);
  assert.equal(e.video, ID, 'no modifica el estado original');
  assert.equal(e.mensajes.length, 2);
});

test('la retención de YouTube descarta lo viejo con su propio plazo', () => {
  const e = C.agregarNuevosYouTube(C.crearEstadoYouTube(ID), [pago('viejo', { ts: AHORA - 3 * 86_400_000 }), pago('nuevo', { ts: AHORA - 86_400_000 })], AHORA);
  const r = C.purgarAntiguos(e, AHORA, C.RETENCION_YOUTUBE_DIAS);
  assert.deepEqual(r.estado.mensajes.map((m) => m.id), ['yt:nuevo']);
  assert.equal(r.borrados, 1);
});

test('validarEstadoYouTube acepta lo que se guarda y lo devuelve igual', () => {
  const e = conPagos();
  const r = C.validarEstadoYouTube(JSON.parse(JSON.stringify(e)));
  assert.equal(r.ok, true);
  assert.deepEqual(r.estado, e);
  assert.equal(C.validarEstadoYouTube(JSON.parse(JSON.stringify(C.crearEstadoYouTube()))).ok, true, 'sin video todavía');
});

test('validarEstadoYouTube rechaza formatos inválidos', () => {
  const base = JSON.parse(JSON.stringify(conPagos()));
  const malos = [
    null, 'x', 5, {}, { ...base, version: 2 }, { ...base, video: 'corto' }, { ...base, video: 5 }, { ...base, mensajes: 'no' },
    { ...base, mensajes: [{ ...base.mensajes[0], id: 'yt:otro' }] }, { ...base, mensajes: [{ ...base.mensajes[0], tipo: 'chat' }] },
    { ...base, mensajes: [5] },
  ];
  for (const m of malos) assert.equal(C.validarEstadoYouTube(m).ok, false, JSON.stringify(m).slice(0, 60));
});

test('validarEstadoYouTube sanea el cursor y la hora, y descarta repetidos', () => {
  const base = JSON.parse(JSON.stringify(conPagos()));
  const r = C.validarEstadoYouTube({ ...base, cursor: 'x'.repeat(8001), ultimaLectura: 'ayer', ultimaActualizacion: 'hoy', mensajes: [base.mensajes[0], base.mensajes[0]] });
  assert.equal(r.ok, true);
  assert.deepEqual([r.estado.cursor, r.estado.ultimaLectura, r.estado.ultimaActualizacion, r.estado.mensajes.length], [null, 0, null, 1]);
  assert.equal(C.validarEstadoYouTube({ ...base, cursor: 'ok' }).estado.cursor, 'ok');
});

// ---------- Guardado ----------

test('guardar y cargar el estado de YouTube', () => {
  const ls = falso();
  const a = crearAlmacen(() => ls);
  const e = conPagos();
  assert.equal(a.guardarEstadoYouTube(e), true);
  assert.ok(CLAVE_YOUTUBE in ls.datos);
  const r = a.cargarEstadoYouTube();
  assert.equal(r.danado, false);
  assert.deepEqual(r.estado, e);
});

test('sin nada guardado se empieza con el estado vacío, sin avisar de daño', () => {
  const r = crearAlmacen(() => falso()).cargarEstadoYouTube();
  assert.deepEqual(r, { estado: C.crearEstadoYouTube(), danado: false });
});

test('lo dañado se conserva aparte y se empieza de cero avisando', () => {
  for (const malo of ['{no es json', JSON.stringify({ version: 9 }), JSON.stringify({ ...conPagos(), mensajes: [5] })]) {
    const ls = falso({ [CLAVE_YOUTUBE]: malo });
    const r = crearAlmacen(() => ls).cargarEstadoYouTube();
    assert.equal(r.danado, true);
    assert.deepEqual(r.estado, C.crearEstadoYouTube());
    assert.equal(ls.datos[CLAVE_YOUTUBE + ':corrupto'], malo);
  }
});

test('el almacenamiento bloqueado no rompe: se carga vacío y guardar devuelve false', () => {
  const a = crearAlmacen(() => falso({}, { falla: true }));
  assert.deepEqual(a.cargarEstadoYouTube(), { estado: C.crearEstadoYouTube(), danado: false });
  assert.equal(a.guardarEstadoYouTube(conPagos()), false);
  a.borrarEstadoYouTube();
});

test('borrar el estado de YouTube no toca el de Ceneka', () => {
  const ls = falso();
  const a = crearAlmacen(() => ls);
  a.guardarEstado(C.crearEstadoVacio('perfil'));
  a.guardarEstadoYouTube(conPagos());
  a.borrarEstadoYouTube();
  assert.equal(CLAVE_YOUTUBE in ls.datos, false);
  assert.equal(Object.keys(ls.datos).some((k) => k.includes(':estado:perfil')), true);
  assert.deepEqual(a.cargarEstadoYouTube().estado, C.crearEstadoYouTube());
});

test('el estado de YouTube y el de Ceneka usan claves distintas', () => {
  const ls = falso();
  const a = crearAlmacen(() => ls);
  a.guardarEstado(C.crearEstadoVacio('youtube'));
  a.guardarEstadoYouTube(conPagos());
  assert.equal(Object.keys(ls.datos).length, 2);
});

test('cambiarVideo: el directo nuevo no cuenta como ya leído (la automática espera a la primera lectura)', () => {
  const e = { ...C.cambiarVideo(C.crearEstadoYouTube(), ID, false), ultimaActualizacion: AHORA, ultimaLectura: AHORA };
  for (const conservar of [false, true]) {
    const n = C.cambiarVideo(e, 'abcdefghijk', conservar);
    assert.equal(n.ultimaActualizacion, null);
    assert.equal(n.ultimaLectura, 0);
    assert.equal(n.cursor, null);
  }
});
