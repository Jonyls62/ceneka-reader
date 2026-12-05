'use strict';
// Fuente InnerTube con páginas y respuestas inventadas: ninguna llega a YouTube.
const test = require('node:test');
const assert = require('node:assert/strict');
const { crearClienteInnerTube, normalizarItem, interpretarRespuesta, argbAHex } = require('../lib/youtube-innertube.js');
const { ErrorYouTube } = require('../lib/youtube-errores.js');

const VIDEO = 'ABCDEFGHIJK';
const CLAVE_INTERNA = 'CLAVE-INTERNA-XYZ';

// Página del video inventada, con llaves y comillas dentro de textos para estresar la extracción.
const pagina = ({ chat = true, clave = true, contexto = true } = {}) =>
  '<html><script>' +
  (clave ? '"INNERTUBE_API_KEY":"' + CLAVE_INTERNA + '",' : '') +
  (contexto ? '"INNERTUBE_CONTEXT":{"client":{"clientName":"WEB","clientVersion":"2.0","nota":"un } suelto y \\" comillas"}},' : '') +
  'var ytInitialData = ' + JSON.stringify({ contents: chat ? { liveChatRenderer: { continuations: [{ reloadContinuationData: { continuation: 'TOKEN-INICIAL' } }] } } : {} }) + ';' +
  '</script></html>';

const respuesta = (cuerpo, status = 200) => new Response(typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo), { status });

const texto = (id) => ({ addChatItemAction: { item: { liveChatTextMessageRenderer: { id, timestampUsec: '1764552000000000' } } } });
const superChat = (id, extra = {}) => ({
  addChatItemAction: {
    item: {
      liveChatPaidMessageRenderer: {
        id,
        timestampUsec: '1764552123456789',
        authorName: { simpleText: 'Persona ' + id },
        authorExternalChannelId: 'UC' + id,
        purchaseAmountText: { simpleText: 'ARS 100.00' },
        message: { runs: [{ text: 'hola ' }, { emoji: { shortcuts: [':fiesta:'], emojiId: 'e1' } }, { text: ' fin' }] },
        headerBackgroundColor: 4280191205,
        headerTextColor: 4294967295,
        bodyBackgroundColor: 4278239141,
        bodyTextColor: 4294967295,
        ...extra,
      },
    },
  },
});
const sticker = (id) => ({
  addChatItemAction: {
    item: {
      liveChatPaidStickerRenderer: {
        id, timestampUsec: '1764552200000000', authorName: { simpleText: 'Quien ' + id }, authorExternalChannelId: 'UC' + id,
        purchaseAmountText: { simpleText: 'US$5.00' },
        sticker: { accessibility: { accessibilityData: { label: 'una estrella' } } },
        moneyChipBackgroundColor: 4278239141, moneyChipTextColor: 4294967295, backgroundColor: 4280191205,
      },
    },
  },
});
const membresia = (id) => ({
  addChatItemAction: {
    item: {
      liveChatMembershipItemRenderer: {
        id, timestampUsec: '1764552300000000', authorName: { simpleText: 'Miembro ' + id }, authorExternalChannelId: 'UC' + id,
        headerSubtext: { runs: [{ text: 'Bienvenido a ' }, { text: 'Nivel oro' }] },
      },
    },
  },
});
const desconocido = (tipo, extra = {}) => ({
  addChatItemAction: {
    item: {
      [tipo]: {
        id: 'x',
        timestampUsec: '1764552400000000',
        authorName: { simpleText: 'Persona ' + tipo },
        authorExternalChannelId: 'UCx',
        ...extra,
      },
    },
  },
});
const borrado = (target) => ({
  markChatItemAsDeletedAction: {
    targetItemId: target,
    deletedStateMessage: { runs: [{ text: 'mensaje borrado' }] },
  },
});

const chat = (acciones, tipo = 'invalidationContinuationData', token = 'TOKEN-2', timeoutMs = 10000) => ({
  continuationContents: { liveChatContinuation: { actions: acciones, continuations: token === null ? [] : [{ [tipo]: { continuation: token, timeoutMs } }] } },
});

// Cliente con red falsa: `guion` = lista de respuestas (o funciones) en el orden de los pedidos.
function cliente(guion) {
  const pedidos = [];
  const pedir = async (url, opciones) => {
    pedidos.push({ url: new URL(url), opciones });
    const siguiente = guion.shift();
    if (siguiente === undefined) throw new Error('pedido inesperado a ' + url);
    return typeof siguiente === 'function' ? siguiente(url, opciones) : siguiente;
  };
  return { api: crearClienteInnerTube({ pedir, pausaMs: 0 }), pedidos };
}
const paginaOk = () => respuesta(pagina());

const fallaCon = async (promesa, codigo) => {
  await assert.rejects(promesa, (e) => {
    assert.ok(e instanceof ErrorYouTube, 'es un ErrorYouTube: ' + e);
    assert.equal(e.codigo, codigo);
    return true;
  });
};

// --- Apertura ---
test('iniciar: pide la página del video al host fijo, sin seguir redirecciones, y devuelve el primer cursor', async () => {
  const { api, pedidos } = cliente([paginaOk()]);
  assert.deepEqual(await api.iniciar(VIDEO), { token: 'TOKEN-INICIAL' });
  const u = pedidos[0].url;
  assert.equal(u.origin + u.pathname, 'https://www.youtube.com/watch');
  assert.equal(u.searchParams.get('v'), VIDEO);
  assert.equal(pedidos[0].opciones.redirect, 'manual');
});

test('iniciar: identificador inválido, sin chat, sin configuración y redirección', async () => {
  await fallaCon(cliente([]).api.iniciar('corto'), 'otro');
  await fallaCon(cliente([respuesta(pagina({ chat: false }))]).api.iniciar(VIDEO), 'sin_chat');
  await fallaCon(cliente([respuesta(pagina({ clave: false }))]).api.iniciar(VIDEO), 'formato');
  await fallaCon(cliente([respuesta(pagina({ contexto: false }))]).api.iniciar(VIDEO), 'formato');
  await fallaCon(cliente([new Response('', { status: 302, headers: { location: 'https://consent.youtube.com/' } })]).api.iniciar(VIDEO), 'otro');
});

// --- Lectura ---
test('leer: consulta el chat con la clave interna, el contexto y el token, y devuelve el siguiente cursor', async () => {
  const { api, pedidos } = cliente([paginaOk(), respuesta(chat([texto('t1'), superChat('s1')]))]);
  const r = await api.leer({ videoId: VIDEO, token: 'TOKEN-1' });
  const chatPedido = pedidos[1];
  assert.equal(chatPedido.url.origin + chatPedido.url.pathname, 'https://www.youtube.com/youtubei/v1/live_chat/get_live_chat');
  assert.equal(chatPedido.url.searchParams.get('key'), CLAVE_INTERNA);
  assert.equal(chatPedido.opciones.method, 'POST');
  const cuerpo = JSON.parse(chatPedido.opciones.body);
  assert.equal(cuerpo.continuation, 'TOKEN-1');
  assert.equal(cuerpo.context.client.clientName, 'WEB');
  assert.equal(r.siguiente, 'TOKEN-2');
  assert.equal(r.esperaMs, 10000);
  assert.equal(r.fin, false);
  assert.equal(r.vencido, false);
  assert.equal(r.mensajes, 2);
  assert.deepEqual(r.pagos.map((p) => p.id), ['s1']);
});

test('leer: la configuración de la página se reutiliza en las consultas siguientes', async () => {
  const { api, pedidos } = cliente([paginaOk(), respuesta(chat([])), respuesta(chat([]))]);
  await api.leer({ videoId: VIDEO, token: 'T1' });
  await api.leer({ videoId: VIDEO, token: 'T2' });
  assert.equal(pedidos.filter((p) => p.url.pathname === '/watch').length, 1);
});

test('leer: cursor o identificador inválidos', async () => {
  await fallaCon(cliente([]).api.leer({ videoId: VIDEO, token: '' }), 'token');
  await fallaCon(cliente([]).api.leer({ videoId: 'x', token: 'T' }), 'otro');
});

test('normaliza Super Chat: importe, texto con emoji, autor, hora y colores propios de YouTube', () => {
  const p = normalizarItem(superChat('s1').addChatItemAction.item);
  assert.equal(p.tipo, 'superchat');
  assert.equal(p.importeTexto, 'ARS 100.00', 'el espacio duro pasa a espacio normal');
  assert.equal(p.texto, 'hola :fiesta: fin');
  assert.equal(p.autor, 'Persona s1');
  assert.equal(p.autorId, 'UCs1');
  assert.equal(p.ts, 1764552123456.789);
  assert.equal(p.tier, null);
  assert.equal(p.importeMicros, null);
  assert.deepEqual(p.colores, { cabecera: '#1e88e5', textoCabecera: '#ffffff', cuerpo: '#00bfa5', textoCuerpo: '#ffffff' });
});

test('normaliza Super Sticker y membresía', () => {
  const k = normalizarItem(sticker('k1').addChatItemAction.item);
  assert.equal(k.tipo, 'supersticker');
  assert.equal(k.importeTexto, 'US$5.00');
  assert.equal(k.texto, 'una estrella');
  assert.equal(k.colores.cabecera, '#00bfa5');
  assert.equal(k.colores.cuerpo, '#1e88e5');
  const m = normalizarItem(membresia('m1').addChatItemAction.item);
  assert.equal(m.tipo, 'membresia');
  assert.equal(m.detalle, 'Bienvenido a Nivel oro');
  assert.equal(m.importeTexto, '');
});

test('interpretarRespuesta informa tipos, desconocidos, borrados y muestras sin textos', () => {
  const r = interpretarRespuesta(chat([
    texto('t1'),
    superChat('s1'),
    desconocido('liveChatSponsorshipsGiftPurchaseAnnouncementRenderer'),
    borrado('s1'),
  ]));
  assert.equal(r.tipos.liveChatTextMessageRenderer, 1);
  assert.equal(r.tipos.liveChatPaidMessageRenderer, 1);
  assert.equal(r.tipos.liveChatSponsorshipsGiftPurchaseAnnouncementRenderer, 1);
  assert.equal(r.tipos.markChatItemAsDeletedAction, 1);
  assert.equal(r.tiposNoReconocidos.liveChatSponsorshipsGiftPurchaseAnnouncementRenderer, 1);
  assert.equal(r.tiposNoReconocidos.liveChatPaidMessageRenderer, undefined);
  assert.equal(r.tiposNoReconocidos.liveChatTextMessageRenderer, undefined);
  assert.deepEqual(r.borrados, [{ tipo: 'markChatItemAsDeletedAction', id: 's1', ts: null }]);
  const muestra = r.muestras.find((m) => m.tipo === 'liveChatSponsorshipsGiftPurchaseAnnouncementRenderer');
  assert.ok(muestra);
  assert.ok(JSON.stringify(muestra).includes('authorName'));
  assert.ok(!JSON.stringify(r.muestras).includes('Persona liveChatSponsorshipsGiftPurchaseAnnouncementRenderer'));
  assert.ok(!JSON.stringify(r.muestras).includes('UCx'));
  assert.ok(!JSON.stringify(r.muestras).includes('mensaje borrado'));
});

test('una acción desconocida se cuenta y se muestra sin valores de texto', () => {
  const r = interpretarRespuesta(chat([{ liveChatSomethingNewAction: { etiqueta: 'secreto', numero: 7 } }]));
  assert.equal(r.tipos.liveChatSomethingNewAction, 1);
  assert.equal(r.tiposNoReconocidos.liveChatSomethingNewAction, 1);
  const muestra = r.muestras.find((m) => m.tipo === 'liveChatSomethingNewAction');
  assert.ok(muestra);
  assert.ok(JSON.stringify(muestra).includes('etiqueta'));
  assert.ok(!JSON.stringify(muestra).includes('secreto'));
  assert.ok(JSON.stringify(muestra).includes('"numero":7'));
});

test('token vencido: combina tipos, desconocidos, borrados y muestras', async () => {
  const vencida = chat([superChat('a'), borrado('a')], 'reloadContinuationData', 'TOKEN-RECARGA', null);
  const nueva = chat([
    superChat('b'),
    desconocido('liveChatMembershipGiftingRenderer'),
    borrado('b'),
  ], 'invalidationContinuationData', 'TOKEN-3');
  const { api } = cliente([paginaOk(), respuesta(vencida), respuesta(nueva)]);
  const r = await api.leer({ videoId: VIDEO, token: 'T' });
  assert.equal(r.vencido, true);
  assert.equal(r.tipos.liveChatPaidMessageRenderer, 2);
  assert.equal(r.tipos.liveChatMembershipGiftingRenderer, 1);
  assert.equal(r.tipos.markChatItemAsDeletedAction, 2);
  assert.equal(r.tiposNoReconocidos.liveChatMembershipGiftingRenderer, 1);
  assert.deepEqual(r.borrados.map((b) => b.id), ['a', 'b']);
  assert.ok(r.muestras.some((m) => m.tipo === 'liveChatMembershipGiftingRenderer'));
});

test('colores ausentes o inválidos quedan en null; no rompen el pago', () => {
  const sin = normalizarItem(superChat('s1', { headerBackgroundColor: undefined }).addChatItemAction.item);
  assert.equal(sin.colores, null);
  assert.equal(sin.importeTexto, 'ARS 100.00');
  const malo = normalizarItem(superChat('s2', { headerTextColor: 'rojo' }).addChatItemAction.item);
  assert.equal(malo.colores, null);
});

test('argbAHex ignora la transparencia y rechaza lo que no es un color', () => {
  assert.equal(argbAHex(4280191205), '#1e88e5');
  assert.equal(argbAHex(0), '#000000');
  assert.equal(argbAHex(4294967295), '#ffffff');
  for (const x of [-1, 1.5, 'x', null, undefined, 2 ** 32]) assert.equal(argbAHex(x), null);
});

test('elementos incompletos o desconocidos se descartan sin romper', () => {
  assert.equal(normalizarItem(null), null);
  assert.equal(normalizarItem({}), null);
  assert.equal(normalizarItem({ liveChatTextMessageRenderer: { id: 'x' } }), null, 'un mensaje común no es destacado');
  assert.equal(normalizarItem({ liveChatTickerPaidMessageItemRenderer: { id: 'x' } }), null, 'el ticker no cuenta');
  assert.equal(normalizarItem({ liveChatPaidMessageRenderer: { timestampUsec: '1' } }), null, 'sin id');
  assert.equal(normalizarItem({ liveChatPaidMessageRenderer: { id: 'x', timestampUsec: 'nunca' } }), null, 'hora inválida');
});

test('un pago repetido en la respuesta cuenta una vez; dos pagos iguales con distinto id cuentan los dos', () => {
  const r = interpretarRespuesta(chat([superChat('a'), superChat('a'), superChat('b')]));
  assert.deepEqual(r.pagos.map((p) => p.id), ['a', 'b']);
});

test('los textos largos se recortan', () => {
  const p = normalizarItem(superChat('x', { message: { simpleText: 'a'.repeat(5000) } }).addChatItemAction.item);
  assert.equal(p.texto.length, 600);
});

// --- Token vencido ---
test('token vencido: consulta de inmediato con el token nuevo y junta lo recuperado', async () => {
  const vencida = chat([], 'reloadContinuationData', 'TOKEN-RECARGA', null);
  const { api, pedidos } = cliente([paginaOk(), respuesta(vencida), respuesta(chat([superChat('s1'), superChat('s2')], 'invalidationContinuationData', 'TOKEN-3'))]);
  const r = await api.leer({ videoId: VIDEO, token: 'TOKEN-VIEJO' });
  assert.equal(r.vencido, true);
  assert.equal(r.siguiente, 'TOKEN-3');
  assert.deepEqual(r.pagos.map((p) => p.id), ['s1', 's2']);
  const consultas = pedidos.filter((p) => p.url.pathname.includes('get_live_chat'));
  assert.equal(consultas.length, 2);
  assert.equal(JSON.parse(consultas[0].opciones.body).continuation, 'TOKEN-VIEJO');
  assert.equal(JSON.parse(consultas[1].opciones.body).continuation, 'TOKEN-RECARGA');
});

test('token vencido: si el aviso trae pagos, no se pierden', async () => {
  const vencida = chat([superChat('a')], 'reloadContinuationData', 'TOKEN-RECARGA', null);
  const { api } = cliente([paginaOk(), respuesta(vencida), respuesta(chat([superChat('b')]))]);
  const r = await api.leer({ videoId: VIDEO, token: 'T' });
  assert.deepEqual(r.pagos.map((p) => p.id), ['a', 'b']);
});

test('token vencido: lo que viene en las dos respuestas no se repite', async () => {
  const vencida = chat([superChat('a')], 'reloadContinuationData', 'TOKEN-RECARGA', null);
  const { api } = cliente([paginaOk(), respuesta(vencida), respuesta(chat([superChat('a'), superChat('b')]))]);
  const r = await api.leer({ videoId: VIDEO, token: 'T' });
  assert.deepEqual(r.pagos.map((p) => p.id), ['a', 'b']);
});

test('token vencido sin cursor nuevo, o que sigue vencido: error de token', async () => {
  const recargaSinCursor = { continuationContents: { liveChatContinuation: { actions: [], continuations: [{ reloadContinuationData: {} }] } } };
  await fallaCon(cliente([paginaOk(), respuesta(recargaSinCursor)]).api.leer({ videoId: VIDEO, token: 'T' }), 'token');
  await fallaCon(cliente([paginaOk(), respuesta(chat([], 'reloadContinuationData', 'R1')), respuesta(chat([], 'reloadContinuationData', 'R2'))]).api.leer({ videoId: VIDEO, token: 'T' }), 'token');
});

test('sin cursor siguiente: se informa el fin pero no se pierde lo que llegó', async () => {
  const { api } = cliente([paginaOk(), respuesta(chat([superChat('ultimo')], 'invalidationContinuationData', null))]);
  const r = await api.leer({ videoId: VIDEO, token: 'T' });
  assert.equal(r.fin, true);
  assert.equal(r.siguiente, null);
  assert.deepEqual(r.pagos.map((p) => p.id), ['ultimo']);
});

// --- Errores ---
test('errores HTTP del chat se clasifican', async () => {
  const caso = (status) => cliente([paginaOk(), respuesta('{}', status)]).api.leer({ videoId: VIDEO, token: 'T' });
  await fallaCon(caso(429), 'limite');
  await fallaCon(caso(503), 'servidor');
  await fallaCon(caso(400), 'token');
  await fallaCon(caso(404), 'token');
  await fallaCon(caso(403), 'otro');
});

test('respuestas que no son lo esperado: formato', async () => {
  await fallaCon(cliente([paginaOk(), respuesta('no es json')]).api.leer({ videoId: VIDEO, token: 'T' }), 'formato');
  await fallaCon(cliente([paginaOk(), respuesta({ otra: 1 })]).api.leer({ videoId: VIDEO, token: 'T' }), 'formato');
  await fallaCon(cliente([paginaOk(), respuesta('null')]).api.leer({ videoId: VIDEO, token: 'T' }), 'formato');
});

test('una página demasiado grande se corta', async () => {
  await fallaCon(cliente([respuesta('x'.repeat(4_100_000))]).api.iniciar(VIDEO), 'formato');
});

test('fallo de red y tiempo agotado: red, sin detalles internos en el mensaje', async () => {
  const fallos = [
    [() => { throw new TypeError('fetch failed: ' + CLAVE_INTERNA); }, /No se pudo contactar/],
    [() => { const e = new Error('x'); e.name = 'TimeoutError'; throw e; }, /Se agotó el tiempo/],
  ];
  for (const [f, mensaje] of fallos) {
    await assert.rejects(cliente([f]).api.iniciar(VIDEO), (e) => {
      assert.equal(e.codigo, 'red');
      assert.match(e.message, mensaje);
      assert.ok(!e.message.includes(CLAVE_INTERNA));
      return true;
    });
  }
});

test('la clave interna y el contexto no aparecen en lo que devuelve', async () => {
  const { api } = cliente([paginaOk(), respuesta(chat([superChat('s1')]))]);
  const ini = await api.iniciar(VIDEO);
  const r = await api.leer({ videoId: VIDEO, token: ini.token });
  assert.ok(!JSON.stringify([ini, r]).includes(CLAVE_INTERNA));
  assert.ok(!JSON.stringify([ini, r]).includes('clientVersion'));
});

test('la pausa mínima entre pedidos se respeta', async () => {
  const marcas = [];
  const pedir = async (url) => {
    marcas.push(Date.now());
    return String(url).includes('/watch') ? paginaOk() : respuesta(chat([]));
  };
  const api = crearClienteInnerTube({ pedir, pausaMs: 120 });
  await api.leer({ videoId: VIDEO, token: 'T' });
  assert.ok(marcas[1] - marcas[0] >= 100, 'pasaron al menos ~120 ms entre la página y el chat');
});
