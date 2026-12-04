'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  crearProveedorYouTube, ErrorProveedorYouTube, validarPagos,
  ESPERA_BASE_MS, ESPERA_MAX_MS, UMBRAL_HUECO_MS, TOLERANCIA_MS,
} = require('../public/proveedor-youtube.js');
const { ErrorProveedor } = require('../public/proveedor-ceneka.js');

const V = 'abcdefghijk';
const pago = (id, extra = {}) => ({
  id, tipo: 'superchat', ts: 1_700_000_000_000, autor: 'Ana', autorId: 'UC1', texto: 'hola', importeTexto: '$4.99',
  moneda: 'ARS', importeMicros: 4_990_000, tier: 4, colores: null, detalle: '', ...extra,
});
const cuerpo = (pagos, extra = {}) => ({ pagos, mensajes: pagos.length, cursor: 'CUR1', metodo: 'api', esperaMs: 5000, fin: false, aviso: null, ...extra });

// Red falsa: responde en orden lo que se le da (objeto = 200 con ese JSON; función = lo decide).
function red(respuestas) {
  const f = { pedidos: [] };
  f.pedir = async (url, opciones) => {
    const u = new URL(url, 'http://x');
    f.pedidos.push({ v: u.searchParams.get('v'), c: u.searchParams.get('c'), cabeceras: opciones.headers, ruta: u.pathname });
    const r = respuestas.shift();
    if (r instanceof Error) throw r;
    if (typeof r === 'function') return r();
    return { ok: true, status: 200, json: async () => r };
  };
  return f;
}
const falla = (status, cuerpoJson) => () => ({ ok: false, status, json: async () => { if (cuerpoJson === undefined) throw new Error('no json'); return cuerpoJson; } });
const prov = (f, opciones = {}) => crearProveedorYouTube({ pedir: f.pedir, ...opciones });

test('pide /api/youtube con el video, sin cursor la primera vez, y devuelve el cursor y la hora', async () => {
  const f = red([cuerpo([pago('a')])]);
  const r = await prov(f, { ahora: () => 123 }).sincronizar({ videoId: V });
  assert.deepEqual([f.pedidos[0].ruta, f.pedidos[0].v, f.pedidos[0].c], ['/api/youtube', V, null]);
  assert.equal(r.cursor, 'CUR1');
  assert.equal(r.leidoEn, 123);
  assert.equal(r.metodo, 'api');
  assert.equal(r.nuevos.length, 1);
  assert.equal(r.nuevos[0].fuente, 'api', 'cada pago anota con qué método se leyó');
});

test('envía el cursor y la clave de acceso solo si existen', async () => {
  const f = red([cuerpo([]), cuerpo([])]);
  const p = prov(f, { obtenerClave: () => 'secreta' });
  await p.sincronizar({ videoId: V, cursor: 'CURSOR-X' });
  assert.equal(f.pedidos[0].c, 'CURSOR-X');
  assert.equal(f.pedidos[0].cabeceras['x-reader-key'], 'secreta');
  await prov(f).sincronizar({ videoId: V });
  assert.equal('x-reader-key' in f.pedidos[1].cabeceras, false);
});

test('devuelve los nuevos en orden cronológico y descarta los ya guardados por id', async () => {
  const f = red([cuerpo([pago('c', { ts: 3000 }), pago('a', { ts: 1000 }), pago('b', { ts: 2000 })])]);
  const conocidos = [pago('b', { ts: 2000, fuente: 'api' })];
  const r = await prov(f).sincronizar({ videoId: V, conocidos });
  assert.deepEqual(r.nuevos.map((p) => p.id), ['a', 'c']);
});

test('un mismo pago leído por el otro método se reconoce por hora, canal y tipo', async () => {
  // Guardado con la API; ahora llega por InnerTube con otro id y otro texto de importe.
  const guardado = pago('id-api', { ts: 10_000, fuente: 'api', importeTexto: '$4.99' });
  const mismo = pago('id-it', { ts: 10_000 + TOLERANCIA_MS, importeTexto: 'USD 4.99' });
  const lejos = pago('id-lejos', { ts: 10_000 + TOLERANCIA_MS + 1 });
  const otroCanal = pago('id-otro', { ts: 10_000, autorId: 'UC2' });
  const otroTipo = pago('id-tipo', { ts: 10_000, tipo: 'supersticker' });
  const f = red([cuerpo([mismo, lejos, otroCanal, otroTipo], { metodo: 'innertube' })]);
  const r = await prov(f).sincronizar({ videoId: V, conocidos: [guardado] });
  assert.deepEqual(r.nuevos.map((p) => p.id).sort(), ['id-lejos', 'id-otro', 'id-tipo']);
});

test('dentro del mismo método, dos pagos de la misma persona en el mismo segundo no se confunden', async () => {
  const guardado = pago('p1', { ts: 10_000, fuente: 'api' });
  const f = red([cuerpo([pago('p2', { ts: 10_200 })], { metodo: 'api' })]);
  const r = await prov(f).sincronizar({ videoId: V, conocidos: [guardado] });
  assert.deepEqual(r.nuevos.map((p) => p.id), ['p2']);
  const f2 = red([cuerpo([pago('q1', { ts: 10_000 }), pago('q2', { ts: 10_100 })])]);
  assert.equal((await prov(f2).sincronizar({ videoId: V })).nuevos.length, 2, 'ni dentro de una misma respuesta');
});

test('sin id de canal no se puede emparejar entre métodos: se conserva', async () => {
  const guardado = pago('a', { ts: 10_000, fuente: 'api', autorId: '' });
  const f = red([cuerpo([pago('b', { ts: 10_000, autorId: '' })], { metodo: 'innertube' })]);
  assert.equal((await prov(f).sincronizar({ videoId: V, conocidos: [guardado] })).nuevos.length, 1);
});

test('tras un hueco largo se leen el historial (sin cursor) y lo reciente (con el cursor viejo); con un hueco corto, una sola lectura', async () => {
  const t0 = 1_000_000;
  const f = red([cuerpo([]), cuerpo([], { cursor: 'CUR2' }), cuerpo([]), cuerpo([])]);
  const largo = await prov(f, { ahora: () => t0 + UMBRAL_HUECO_MS + 1 }).sincronizar({ videoId: V, cursor: 'CUR', ultimaLectura: t0 });
  assert.deepEqual(f.pedidos.map((x) => x.c), [null, 'CUR']);
  assert.equal(largo.recuperado, true);
  assert.equal(largo.peticiones, 2);
  assert.equal(largo.cursor, 'CUR2', 'sigue con el cursor de la lectura más reciente');
  const corto = await prov(f, { ahora: () => t0 + UMBRAL_HUECO_MS }).sincronizar({ videoId: V, cursor: 'CUR', ultimaLectura: t0 });
  assert.equal(f.pedidos[2].c, 'CUR');
  assert.deepEqual([corto.recuperado, corto.peticiones], [false, 1]);
  const sinHora = await prov(f, { ahora: () => t0 * 100 }).sincronizar({ videoId: V, cursor: 'CUR', ultimaLectura: 0 });
  assert.equal(f.pedidos.length, 4, 'sin lectura anterior registrada no hay hueco que medir');
  assert.equal(sinHora.recuperado, false);
});

test('tras un hueco se unen los pagos de las dos lecturas (ninguna trae todo) sin repetir', async () => {
  const historial = cuerpo([pago('fijado', { ts: 1 }), pago('comun', { ts: 5 })]);
  const reciente = cuerpo([pago('comun', { ts: 5 }), pago('ultimo', { ts: 9 })], { cursor: 'CUR2' });
  const f = red([historial, reciente]);
  const r = await prov(f, { ahora: () => 10 * UMBRAL_HUECO_MS }).sincronizar({ videoId: V, cursor: 'CUR', ultimaLectura: 1 });
  assert.deepEqual(r.nuevos.map((p) => p.id), ['fijado', 'comun', 'ultimo']);
});

test('el hueco largo no duplica lo ya guardado', async () => {
  const guardados = [pago('a', { fuente: 'api' }), pago('b', { ts: 2, fuente: 'api' })];
  const f = red([cuerpo([pago('a'), pago('b', { ts: 2 }), pago('c', { ts: 3 })]), cuerpo([pago('b', { ts: 2 })])]);
  const r = await prov(f, { ahora: () => 10 * UMBRAL_HUECO_MS }).sincronizar({ videoId: V, cursor: 'CUR', ultimaLectura: 1, conocidos: guardados });
  assert.deepEqual(r.nuevos.map((p) => p.id), ['c']);
});

test('si la segunda lectura del hueco falla (cursor vencido, límite) se sigue con la primera y no cuenta como fallo', async () => {
  for (const segunda of [falla(429, { codigo: 'limite' }), falla(400, { codigo: 'otro' }), new TypeError('red')]) {
    const f = red([cuerpo([pago('a')], { cursor: 'CUR1' }), segunda]);
    const p = prov(f, { ahora: () => 10 * UMBRAL_HUECO_MS });
    const r = await p.sincronizar({ videoId: V, cursor: 'CUR', ultimaLectura: 1 });
    assert.deepEqual(r.nuevos.map((x) => x.id), ['a']);
    assert.equal(r.cursor, 'CUR1', 'el cursor es el de la primera lectura');
    assert.deepEqual([r.recuperado, r.peticiones], [true, 1]);
    assert.equal(p.proximaEsperaMs(), 30_000, 'sin penalización por fallos');
  }
});

test('si falla la primera lectura del hueco, es un error y no se hace la segunda', async () => {
  const f = red([falla(502, { codigo: 'servidor' }), cuerpo([pago('a')])]);
  const p = prov(f, { ahora: () => 10 * UMBRAL_HUECO_MS });
  await assert.rejects(() => p.sincronizar({ videoId: V, cursor: 'CUR', ultimaLectura: 1 }), (e) => e.codigo === 'servidor');
  assert.equal(f.pedidos.length, 1);
  assert.equal(p.proximaEsperaMs(), 60_000);
});

test('el fin del directo en la lectura más reciente del hueco manda', async () => {
  const f = red([cuerpo([pago('a')]), cuerpo([pago('b', { ts: 2 })], { fin: true, cursor: null })]);
  const p = prov(f, { ahora: () => 10 * UMBRAL_HUECO_MS });
  const r = await p.sincronizar({ videoId: V, cursor: 'CUR', ultimaLectura: 1 });
  assert.deepEqual([r.fin, r.cursor], [true, null]);
  assert.equal(r.nuevos.length, 2);
  assert.equal(p.proximaEsperaMs(), null);
});

test('el directo terminado devuelve fin y cursor null, y la espera pasa a null', async () => {
  const f = red([cuerpo([pago('a')], { fin: true, cursor: null })]);
  const p = prov(f);
  const r = await p.sincronizar({ videoId: V });
  assert.equal(r.fin, true);
  assert.equal(r.cursor, null);
  assert.equal(r.nuevos.length, 1, 'lo último que llegó no se pierde');
  assert.equal(p.proximaEsperaMs(), null);
});

test('si dice fin, el cursor se descarta aunque el servidor mande uno', async () => {
  const r = await prov(red([cuerpo([], { fin: true, cursor: 'SOBRA' })])).sincronizar({ videoId: V });
  assert.equal(r.cursor, null);
});

test('el aviso del respaldo se pasa saneado', async () => {
  const f = red([cuerpo([], { metodo: 'innertube', aviso: { codigo: 'clave', mensaje: 'La clave no sirve', otro: 1 } })]);
  const r = await prov(f).sincronizar({ videoId: V });
  assert.deepEqual(r.aviso, { codigo: 'clave', mensaje: 'La clave no sirve' });
  const f2 = red([cuerpo([], { aviso: { codigo: 'inventado', mensaje: 'x'.repeat(1000) } })]);
  const r2 = await prov(f2).sincronizar({ videoId: V });
  assert.equal(r2.aviso.codigo, 'otro');
  assert.equal(r2.aviso.mensaje.length, 300);
  assert.equal((await prov(red([cuerpo([])])).sincronizar({ videoId: V })).aviso, null);
});

// ---------- Validación ----------

test('validarPagos descarta lo inválido y recorta lo largo', () => {
  const r = validarPagos([
    pago('ok'),
    pago(''), pago('x'.repeat(201)), pago('tipo', { tipo: 'chat' }), pago('ts', { ts: NaN }), pago('ts0', { ts: 0 }),
    null, 'texto', 5,
    pago('largo', { autor: 'a'.repeat(500), texto: 't'.repeat(5000), importeTexto: 'i'.repeat(100), moneda: 'M'.repeat(50), detalle: 'd'.repeat(999) }),
  ], 'api');
  assert.deepEqual(r.map((p) => p.id), ['ok', 'largo']);
  const l = r[1];
  assert.deepEqual([l.autor.length, l.texto.length, l.importeTexto.length, l.moneda.length, l.detalle.length], [100, 600, 40, 8, 200]);
  assert.equal(validarPagos('no es lista', 'api'), null);
  assert.equal(validarPagos(null, 'api'), null);
});

test('validarPagos: números inválidos quedan en null sin descartar el pago', () => {
  const [p] = validarPagos([pago('a', { importeMicros: -5, tier: 2.5 })], 'api');
  assert.equal(p.importeMicros, null);
  assert.equal(p.tier, null);
  const [q] = validarPagos([pago('b', { importeMicros: '4990000', tier: 101 })], 'api');
  assert.equal(q.importeMicros, null);
  assert.equal(q.tier, null);
  const [ok] = validarPagos([pago('c', { importeMicros: 0, tier: 0 })], 'api');
  assert.deepEqual([ok.importeMicros, ok.tier], [0, 0]);
});

test('validarPagos: los colores solo valen con la forma #rrggbb (van a un estilo)', () => {
  const buenos = { cabecera: '#00b8d4', textoCabecera: '#000000', cuerpo: '#00e5ff', textoCuerpo: '#FFFFFF' };
  assert.deepEqual(validarPagos([pago('a', { colores: buenos })], 'innertube')[0].colores, buenos);
  for (const malo of [
    { ...buenos, cabecera: 'red; background:url(//x)' }, { ...buenos, cuerpo: '#fff' }, { ...buenos, textoCuerpo: 5 },
    { cabecera: '#000000' }, 'rojo', 5,
  ]) {
    assert.equal(validarPagos([pago('a', { colores: malo })], 'innertube')[0].colores, null);
  }
});

test('validarPagos no copia campos desconocidos', () => {
  const [p] = validarPagos([pago('a', { extra: '<img onerror=x>', __proto__x: 1 })], 'api');
  assert.equal('extra' in p, false);
});

test('una respuesta con forma inesperada es un error de formato, no fatal', async () => {
  const malas = [null, [], { pagos: [] }, cuerpo([], { metodo: 'otra' }), cuerpo([], { fin: 'no' }), cuerpo([], { cursor: 5 }), cuerpo('no lista')];
  for (const m of malas) {
    await assert.rejects(
      () => prov(red([m])).sincronizar({ videoId: V }),
      (e) => e instanceof ErrorProveedorYouTube && e.codigo === 'formato' && e.fatal === false
    );
  }
  await assert.rejects(
    () => prov(red([() => ({ ok: true, status: 200, json: async () => { throw new Error('x'); } })])).sincronizar({ videoId: V }),
    (e) => e.codigo === 'formato'
  );
});

// ---------- Errores y espera ----------

test('un video inválido es fatal y no llama a la red', async () => {
  const f = red([]);
  await assert.rejects(() => prov(f).sincronizar({ videoId: 'corto' }), (e) => e.fatal === true && e.codigo === 'sin_chat');
  assert.equal(f.pedidos.length, 0);
});

test('error de red: no fatal, código red', async () => {
  await assert.rejects(
    () => prov(red([new TypeError('Failed to fetch')])).sincronizar({ videoId: V }),
    (e) => e instanceof ErrorProveedor && e.codigo === 'red' && e.fatal === false && /servidor del lector/.test(e.message)
  );
});

test('401: fatal y pide la clave', async () => {
  await assert.rejects(
    () => prov(red([falla(401, { error: 'Clave inválida' })])).sincronizar({ videoId: V }),
    (e) => e.fatal === true && e.pedirClave === true
  );
});

test('404 sin chat es fatal; 429 límite y 502 son reintentables y traen el mensaje del servidor', async () => {
  await assert.rejects(
    () => prov(red([falla(404, { error: 'El video no existe', codigo: 'sin_chat' })])).sincronizar({ videoId: V }),
    (e) => e.fatal === true && e.codigo === 'sin_chat' && e.message === 'El video no existe'
  );
  await assert.rejects(
    () => prov(red([falla(429, { error: 'YouTube pide espaciar', codigo: 'limite' })])).sincronizar({ videoId: V }),
    (e) => e.fatal === false && e.codigo === 'limite' && e.message === 'YouTube pide espaciar'
  );
  await assert.rejects(
    () => prov(red([falla(502, { error: 'cayó', codigo: 'servidor' })])).sincronizar({ videoId: V }),
    (e) => e.fatal === false && e.codigo === 'servidor'
  );
});

test('un error sin cuerpo JSON se informa con su estado HTTP', async () => {
  await assert.rejects(
    () => prov(red([falla(500, undefined)])).sincronizar({ videoId: V }),
    (e) => e.codigo === 'otro' && e.message === 'Error HTTP 500' && e.fatal === false
  );
});

test('la espera es de 30 s, o lo que pida YouTube si es más (con tope de 5 min)', async () => {
  const p = prov(red([cuerpo([], { esperaMs: 5000 }), cuerpo([], { esperaMs: 45_000 }), cuerpo([], { esperaMs: 10 * 60_000 }), cuerpo([], { esperaMs: 0 })]));
  await p.sincronizar({ videoId: V });
  assert.equal(p.proximaEsperaMs(), ESPERA_BASE_MS);
  await p.sincronizar({ videoId: V });
  assert.equal(p.proximaEsperaMs(), 45_000);
  await p.sincronizar({ videoId: V });
  assert.equal(p.proximaEsperaMs(), ESPERA_MAX_MS);
  await p.sincronizar({ videoId: V });
  assert.equal(p.proximaEsperaMs(), ESPERA_BASE_MS);
});

test('tras fallos seguidos la espera se duplica hasta el tope, y un éxito la reinicia', async () => {
  const p = prov(red([falla(502, { codigo: 'servidor' }), falla(502, { codigo: 'servidor' }), falla(502, { codigo: 'servidor' }),
    falla(502, { codigo: 'servidor' }), falla(502, { codigo: 'servidor' }), cuerpo([])]));
  const esperas = [];
  for (let i = 0; i < 5; i++) {
    await p.sincronizar({ videoId: V }).catch(() => {});
    esperas.push(p.proximaEsperaMs());
  }
  assert.deepEqual(esperas, [60_000, 120_000, 240_000, ESPERA_MAX_MS, ESPERA_MAX_MS]);
  await p.sincronizar({ videoId: V });
  assert.equal(p.proximaEsperaMs(), ESPERA_BASE_MS);
});

test('la espera tras un fallo nunca baja de lo que pidió YouTube', async () => {
  const p = prov(red([cuerpo([], { esperaMs: 200_000 }), falla(429, { codigo: 'limite' })]));
  await p.sincronizar({ videoId: V });
  await p.sincronizar({ videoId: V }).catch(() => {});
  assert.equal(p.proximaEsperaMs(), 200_000, 'max(200 s pedidos, 60 s del primer fallo)');
});

test('reiniciar() borra la espera, los fallos y el fin (cambio de directo)', async () => {
  const p = prov(red([cuerpo([], { fin: true, cursor: null })]));
  await p.sincronizar({ videoId: V });
  assert.equal(p.proximaEsperaMs(), null);
  p.reiniciar();
  assert.equal(p.proximaEsperaMs(), ESPERA_BASE_MS);
});

test('un mismo id repetido dentro de una respuesta cuenta una sola vez', async () => {
  const f = red([cuerpo([pago('dup', { ts: 5 }), pago('dup', { ts: 5 }), pago('otro', { ts: 6 })])]);
  const r = await prov(f).sincronizar({ videoId: V });
  assert.deepEqual(r.nuevos.map((p) => p.id), ['dup', 'otro']);
});

test('un pago guardado sin `fuente` (datos viejos) no se usa para emparejar por hora', async () => {
  const viejo = pago('viejo', { ts: 10_000 });
  delete viejo.fuente;
  const f = red([cuerpo([pago('nuevo', { ts: 10_100 })], { metodo: 'innertube' })]);
  const r = await prov(f).sincronizar({ videoId: V, conocidos: [viejo] });
  assert.deepEqual(r.nuevos.map((p) => p.id), ['nuevo']);
});
