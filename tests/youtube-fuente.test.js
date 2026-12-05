'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { ErrorYouTube } = require('../lib/youtube-errores.js');
const { leerYouTube, codificarCursor, decodificarCursor, REINTENTO_API_MS } = require('../lib/youtube-fuente.js');
const { manejar } = require('../lib/youtube-manejador.js');

const V = 'abcdefghijk';
const pago = (id) => ({ id, tipo: 'superchat', ts: 1000, autor: 'A', autorId: 'UC1', texto: '', importeTexto: '$1', moneda: 'ARS', importeMicros: 1e6, tier: 1, colores: null, detalle: '' });

// Clientes falsos que anotan las llamadas. `fallos` es una cola de errores a lanzar.
function falsoApi({ fallos = [] } = {}) {
  const llamadas = { buscar: 0, leer: [] };
  return {
    llamadas,
    async buscarChat() {
      llamadas.buscar++;
      const f = fallos.shift();
      if (f) throw f;
      return { chatId: 'CHAT1' };
    },
    async leerChat({ chatId, pageToken }) {
      llamadas.leer.push({ chatId, pageToken });
      const f = fallos.shift();
      if (f) throw f;
      return { pagos: [pago('a1')], mensajes: 3, siguiente: 'TOK_API_' + llamadas.leer.length, esperaMs: 5000, finEn: null };
    },
  };
}
function falsoIt({ fallos = [], fin = false } = {}) {
  const llamadas = { iniciar: 0, leer: [] };
  return {
    llamadas,
    async iniciar() { llamadas.iniciar++; return { token: 'TOK_IT_0' }; },
    async leer({ token }) {
      llamadas.leer.push(token);
      const f = fallos.shift();
      if (f) throw f;
      return { pagos: [pago('i1')], mensajes: 2, siguiente: fin ? '' : 'TOK_IT_' + llamadas.leer.length, fin, esperaMs: 10000, vencido: false };
    },
  };
}
const err = (codigo) => new ErrorYouTube(codigo, 'mensaje ' + codigo);

test('sin clave usa InnerTube, sin aviso', async () => {
  const it = falsoIt();
  const r = await leerYouTube({ videoId: V, api: null, innertube: it });
  assert.equal(r.metodo, 'innertube');
  assert.equal(r.aviso, null);
  assert.deepEqual(r.cursor, { m: 'it', v: V, tok: 'TOK_IT_1' });
  assert.equal(it.llamadas.iniciar, 1);
  const r2 = await leerYouTube({ videoId: V, cursor: r.cursor, api: null, innertube: it });
  assert.equal(it.llamadas.iniciar, 1, 'con cursor no vuelve a iniciar');
  assert.deepEqual(it.llamadas.leer, ['TOK_IT_0', 'TOK_IT_1']);
  assert.equal(r2.cursor.tok, 'TOK_IT_2');
});

test('con clave usa la API y reutiliza el chat y el cursor', async () => {
  const api = falsoApi();
  const it = falsoIt();
  const r = await leerYouTube({ videoId: V, api, innertube: it });
  assert.equal(r.metodo, 'api');
  assert.equal(r.pagos[0].id, 'a1');
  assert.deepEqual(r.cursor, { m: 'api', v: V, chat: 'CHAT1', tok: 'TOK_API_1' });
  await leerYouTube({ videoId: V, cursor: r.cursor, api, innertube: it });
  assert.equal(api.llamadas.buscar, 1, 'el chat se busca una sola vez');
  assert.deepEqual(api.llamadas.leer.map((x) => x.pageToken), [undefined, 'TOK_API_1']);
  assert.equal(it.llamadas.iniciar + it.llamadas.leer.length, 0, 'nunca se usan los dos métodos');
});

test('clave inválida: respaldo con InnerTube, aviso, y no vuelve a probar la API hasta la hora', async () => {
  let ahora = 1_000_000;
  const api = falsoApi({ fallos: [err('clave')] });
  const it = falsoIt();
  const r1 = await leerYouTube({ videoId: V, api, innertube: it, ahora: () => ahora });
  assert.equal(r1.metodo, 'innertube');
  assert.equal(r1.aviso.codigo, 'clave');
  assert.match(r1.aviso.mensaje, /clave/);
  assert.equal(r1.cursor.a, 'clave');
  assert.equal(r1.cursor.hasta, ahora + REINTENTO_API_MS.defecto);

  ahora += 60_000;
  const r2 = await leerYouTube({ videoId: V, cursor: r1.cursor, api, innertube: it, ahora: () => ahora });
  assert.equal(api.llamadas.buscar, 1, 'no se vuelve a llamar a la API antes de tiempo');
  assert.equal(r2.metodo, 'innertube');
  assert.equal(r2.aviso.codigo, 'clave', 'el aviso se mantiene');
  assert.deepEqual([r2.cursor.a, r2.cursor.hasta], [r1.cursor.a, r1.cursor.hasta]);
  assert.equal(it.llamadas.iniciar, 1, 'sigue con el mismo cursor de InnerTube');
});

test('cuota agotada: respaldo y reintento de la API a los 15 minutos; si anda, vuelve a la API', async () => {
  let ahora = 5_000_000;
  const api = falsoApi({ fallos: [err('cuota')] });
  const it = falsoIt();
  const r1 = await leerYouTube({ videoId: V, api, innertube: it, ahora: () => ahora });
  assert.equal(r1.aviso.codigo, 'cuota');
  assert.equal(r1.cursor.hasta, ahora + 15 * 60 * 1000);

  ahora = r1.cursor.hasta;
  const r2 = await leerYouTube({ videoId: V, cursor: r1.cursor, api, innertube: it, ahora: () => ahora });
  assert.equal(r2.metodo, 'api');
  assert.equal(r2.aviso, null);
  assert.equal(r2.cursor.m, 'api');
  assert.equal(api.llamadas.leer[0].pageToken, undefined, 'al volver a la API empieza sin cursor (trae historial)');
});

test('si el reintento de la API vuelve a fallar, se sigue con el cursor de InnerTube y se pospone', async () => {
  let ahora = 0;
  const api = falsoApi({ fallos: [err('cuota'), err('cuota')] });
  const it = falsoIt();
  const r1 = await leerYouTube({ videoId: V, api, innertube: it, ahora: () => ahora });
  ahora = r1.cursor.hasta + 1;
  const r2 = await leerYouTube({ videoId: V, cursor: r1.cursor, api, innertube: it, ahora: () => ahora });
  assert.equal(r2.metodo, 'innertube');
  assert.equal(it.llamadas.iniciar, 1);
  assert.equal(it.llamadas.leer[1], r1.cursor.tok);
  assert.equal(r2.cursor.hasta, ahora + REINTENTO_API_MS.cuota);
});

test('un cursor de la API no se usa como cursor de InnerTube al cambiar de método', async () => {
  const api = falsoApi();
  const it = falsoIt();
  const r1 = await leerYouTube({ videoId: V, api, innertube: it });
  const apiRota = falsoApi({ fallos: [err('clave')] });
  await leerYouTube({ videoId: V, cursor: r1.cursor, api: apiRota, innertube: it });
  assert.equal(it.llamadas.iniciar, 1, 'abre InnerTube desde cero');
  assert.deepEqual(it.llamadas.leer, ['TOK_IT_0']);
});

test('errores de red, servidor o límite no cambian de método: se propagan', async () => {
  for (const codigo of ['red', 'servidor', 'limite', 'sin_chat']) {
    const it = falsoIt();
    await assert.rejects(
      () => leerYouTube({ videoId: V, api: falsoApi({ fallos: [err(codigo)] }), innertube: it }),
      (e) => e.codigo === codigo
    );
    assert.equal(it.llamadas.iniciar, 0, codigo + ': no se pasó a InnerTube');
  }
});

test('formato inesperado de la API: respaldo con aviso genérico', async () => {
  const r = await leerYouTube({ videoId: V, api: falsoApi({ fallos: [err('formato')] }), innertube: falsoIt() });
  assert.equal(r.metodo, 'innertube');
  assert.equal(r.aviso.codigo, 'otro');
});

test('un error que no es de YouTube (un bug) no se disfraza de respaldo', async () => {
  const api = { buscarChat: async () => { throw new TypeError('bug'); }, leerChat: async () => ({}) };
  await assert.rejects(() => leerYouTube({ videoId: V, api, innertube: falsoIt() }), TypeError);
});

test('directo terminado según la API: fin sin cursor y sin tocar InnerTube', async () => {
  const it = falsoIt();
  const r = await leerYouTube({ videoId: V, api: falsoApi({ fallos: [err('fin')] }), innertube: it });
  assert.equal(r.fin, true);
  assert.equal(r.cursor, null);
  assert.equal(r.metodo, 'api');
  assert.equal(it.llamadas.iniciar, 0);
});

test('directo terminado según InnerTube: devuelve lo último y sin cursor', async () => {
  const r = await leerYouTube({ videoId: V, api: null, innertube: falsoIt({ fin: true }) });
  assert.equal(r.fin, true);
  assert.equal(r.cursor, null);
  assert.equal(r.pagos.length, 1);
});

test('API con cursor viejo: reinicia una sola vez desde el chat', async () => {
  const api = falsoApi(); // el primer leerChat (con el cursor viejo) falla; los demás andan
  api.leerChat = (function (orig) {
    let n = 0;
    return async (a) => { if (n++ === 0) { api.llamadas.leer.push(a); throw err('otro'); } return orig(a); };
  })(api.leerChat);
  const r = await leerYouTube({ videoId: V, cursor: { m: 'api', v: V, chat: 'VIEJO', tok: 'VIEJO_TOK' }, api, innertube: falsoIt() });
  assert.equal(r.metodo, 'api');
  assert.equal(api.llamadas.buscar, 1, 'volvió a buscar el chat');
  assert.equal(api.llamadas.leer[0].pageToken, 'VIEJO_TOK');
  assert.equal(api.llamadas.leer[1].pageToken, undefined);
});

test('API con cursor viejo que sigue fallando: no entra en bucle', async () => {
  const api = { llamadas: 0, buscarChat: async () => ({ chatId: 'C' }), leerChat: async () => { api.llamadas++; throw err('otro'); } };
  const r = await leerYouTube({ videoId: V, cursor: { m: 'api', v: V, chat: 'C', tok: 'T' }, api, innertube: falsoIt() });
  assert.equal(api.llamadas, 2, 'uno con el cursor y uno tras reiniciar');
  assert.equal(r.metodo, 'innertube', 'y entonces sí, respaldo');
});

test('InnerTube con cursor rechazado: reabre una vez', async () => {
  const it = falsoIt({ fallos: [err('token')] });
  const r = await leerYouTube({ videoId: V, cursor: { m: 'it', v: V, tok: 'VENCIDO' }, api: null, innertube: it });
  assert.equal(it.llamadas.iniciar, 1);
  assert.deepEqual(it.llamadas.leer, ['VENCIDO', 'TOK_IT_0']);
  assert.equal(r.pagos.length, 1);
});

test('InnerTube sin cursor previo y con error de token: no reintenta en bucle', async () => {
  const it = falsoIt({ fallos: [err('token')] });
  await assert.rejects(() => leerYouTube({ videoId: V, api: null, innertube: it }), (e) => e.codigo === 'token');
  assert.equal(it.llamadas.iniciar, 1);
});

test('un cursor de otro video se ignora', async () => {
  const it = falsoIt();
  await leerYouTube({ videoId: V, cursor: { m: 'it', v: 'zzzzzzzzzzz', tok: 'AJENO' }, api: null, innertube: it });
  assert.equal(it.llamadas.iniciar, 1);
  assert.deepEqual(it.llamadas.leer, ['TOK_IT_0']);
});

// ---------- Cursor ----------

test('el cursor se codifica y decodifica; lo inválido da null', () => {
  const api = { m: 'api', v: V, chat: 'CHAT', tok: 'T=' };
  assert.deepEqual(decodificarCursor(codificarCursor(api), V), api);
  const it = { m: 'it', v: V, tok: 'abc%3D', a: 'cuota', hasta: 12345 };
  assert.deepEqual(decodificarCursor(codificarCursor(it), V), it);
  assert.equal(decodificarCursor(codificarCursor(api), 'otrovideo12'), null, 'de otro video');
  for (const malo of [undefined, '', 'no es base64!', 'e30', codificarCursor({ m: 'x', v: V, tok: 't' }),
    codificarCursor({ m: 'api', v: V, tok: 't' }), codificarCursor({ m: 'it', v: V, tok: '' }),
    codificarCursor({ m: 'it', v: V, tok: 'x'.repeat(4001) }), 'A'.repeat(8001),
    codificarCursor({ m: 'it', v: V, tok: 'a\nb' })]) {
    assert.equal(decodificarCursor(malo, V), null, String(malo).slice(0, 20));
  }
});

test('el cursor descarta campos desconocidos y motivos inventados', () => {
  const c = decodificarCursor(codificarCursor({ m: 'it', v: V, tok: 't', a: 'hackeo', hasta: 'mañana', x: 1 }), V);
  assert.deepEqual(c, { m: 'it', v: V, tok: 't' });
});

// ---------- Manejador HTTP ----------

const fakeIt = (extra = {}) => ({ ...falsoIt(extra) });

test('manejador: valida v y la clave del lector', async () => {
  assert.equal((await manejar({ query: {}, headers: {} }, { api: null, innertube: fakeIt() })).status, 400);
  assert.equal((await manejar({ query: { v: 'corto' }, headers: {} }, { api: null, innertube: fakeIt() })).status, 400);
  process.env.CENEKA_READER_KEY = 'secreta';
  try {
    assert.equal((await manejar({ query: { v: V }, headers: {} }, { api: null, innertube: fakeIt() })).status, 401);
  } finally {
    delete process.env.CENEKA_READER_KEY;
  }
});

test('manejador: responde 200 con el cursor codificado y se puede encadenar', async () => {
  const it = fakeIt();
  const deps = { api: null, innertube: it };
  const r1 = await manejar({ query: { v: V }, headers: {} }, deps);
  assert.equal(r1.status, 200);
  assert.match(r1.headers['Content-Type'], /application\/json/);
  const b1 = JSON.parse(r1.body);
  assert.deepEqual(Object.keys(b1).sort(), ['aviso', 'cursor', 'esperaMs', 'fin', 'mensajes', 'metodo', 'pagos']);
  assert.equal(b1.metodo, 'innertube');
  assert.equal(typeof b1.cursor, 'string');
  const b2 = JSON.parse((await manejar({ query: { v: V, c: b1.cursor }, headers: {} }, deps)).body);
  assert.equal(it.llamadas.iniciar, 1);
  assert.equal(b2.cursor === b1.cursor, false);
});

test('manejador: un cursor basura se ignora en vez de dar error', async () => {
  const it = fakeIt();
  const r = await manejar({ query: { v: V, c: '%%%malo' }, headers: {} }, { api: null, innertube: it });
  assert.equal(r.status, 200);
  assert.equal(it.llamadas.iniciar, 1);
});

test('manejador: traduce los errores de YouTube a estados HTTP con su código', async () => {
  const casos = [['limite', 429], ['sin_chat', 404], ['red', 502], ['servidor', 502], ['formato', 502], ['token', 502]];
  for (const [codigo, status] of casos) {
    const r = await manejar({ query: { v: V }, headers: {} }, { api: null, innertube: { iniciar: async () => { throw err(codigo); }, leer: async () => ({}) } });
    assert.equal(r.status, status, codigo);
    assert.equal(JSON.parse(r.body).codigo, codigo);
  }
});

test('manejador: informa el estado y el motivo que dio YouTube, para distinguir un 403 de un 429', async () => {
  const e = new ErrorYouTube('limite', 'mensaje', { http: 403, razon: 'rateLimitExceeded' });
  const r = await manejar({ query: { v: V }, headers: {} }, { api: null, innertube: { iniciar: async () => { throw e; }, leer: async () => ({}) } });
  assert.equal(r.status, 429);
  const b = JSON.parse(r.body);
  assert.equal(b.http, 403);
  assert.equal(b.razon, 'rateLimitExceeded');
});

test('manejador: un error inesperado no filtra su mensaje', async () => {
  const it = { iniciar: async () => { throw new Error('clave=SECRETA123'); }, leer: async () => ({}) };
  const r = await manejar({ query: { v: V }, headers: {} }, { api: null, innertube: it });
  assert.equal(r.status, 500);
  assert.equal(r.body.includes('SECRETA123'), false);
});

test('manejador: la clave de la API viene del entorno y no sale en la respuesta', async () => {
  const original = process.env.YT_API_KEY;
  process.env.YT_API_KEY = 'AIzaClaveDePrueba';
  const pedidas = [];
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = async (url) => {
    pedidas.push(String(url));
    if (String(url).includes('/videos?')) {
      return new Response(JSON.stringify({ items: [{ liveStreamingDetails: { activeLiveChatId: 'CHATX' } }] }), { status: 200 });
    }
    return new Response(JSON.stringify({ items: [], nextPageToken: 'SIG', pollingIntervalMillis: 5000 }), { status: 200 });
  };
  try {
    const r = await manejar({ query: { v: V }, headers: {} });
    assert.equal(r.status, 200);
    assert.equal(JSON.parse(r.body).metodo, 'api');
    assert.equal(r.body.includes('AIzaClaveDePrueba'), false);
    assert.ok(pedidas.every((u) => u.startsWith('https://www.googleapis.com/youtube/v3/')), 'solo habla con la API oficial');
  } finally {
    globalThis.fetch = fetchOriginal;
    if (original === undefined) delete process.env.YT_API_KEY; else process.env.YT_API_KEY = original;
  }
});
