'use strict';
// Fuente "API oficial de YouTube" con respuestas inventadas: ninguna llega a YouTube.
const test = require('node:test');
const assert = require('node:assert/strict');
const { crearClienteApi, clasificarError, normalizarItem } = require('../lib/youtube-api.js');
const { ErrorYouTube } = require('../lib/youtube-errores.js');

const CLAVE = 'CLAVE-DE-PRUEBA-123';
const respuesta = (cuerpo, status = 200) => new Response(typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo), { status });
const errorApi = (status, reason, message = 'mensaje', details) =>
  respuesta({ error: { code: status, message, errors: reason ? [{ reason }] : [], ...(details ? { details } : {}) } }, status);

// Cliente con una red falsa: `guion` es una lista de respuestas (o funciones) en orden.
function cliente(guion) {
  const pedidos = [];
  const pedir = async (url, opciones) => {
    pedidos.push({ url: new URL(url), opciones });
    const siguiente = guion.shift();
    if (siguiente === undefined) throw new Error('pedido inesperado');
    return typeof siguiente === 'function' ? siguiente(url) : siguiente;
  };
  return { api: crearClienteApi({ clave: CLAVE, pedir }), pedidos };
}

const item = (id, tipo, extra = {}, autor = {}) => ({
  id,
  snippet: { type: tipo, publishedAt: '2026-12-01T01:22:03.000Z', ...extra },
  authorDetails: { displayName: 'Persona ' + id, channelId: 'UC' + id, ...autor },
});
const superChat = (id, extra = {}) =>
  item(id, 'superChatEvent', {
    superChatDetails: { amountMicros: '100000000', currency: 'ARS', amountDisplayString: 'ARS 100.00', userComment: 'hola ' + id, tier: 2, ...extra },
  });
const pagina = (items, extra = {}) => ({ items, nextPageToken: 'TOKEN-2', pollingIntervalMillis: 2871, ...extra });

// --- Pedidos ---
test('buscarChat: pide videos.list al host fijo con la clave y devuelve el chat activo', async () => {
  const { api, pedidos } = cliente([respuesta({ items: [{ liveStreamingDetails: { activeLiveChatId: 'CHAT-1' } }] })]);
  assert.deepEqual(await api.buscarChat('ABCDEFGHIJK'), { chatId: 'CHAT-1' });
  const u = pedidos[0].url;
  assert.equal(u.origin + u.pathname, 'https://www.googleapis.com/youtube/v3/videos');
  assert.equal(u.searchParams.get('part'), 'liveStreamingDetails');
  assert.equal(u.searchParams.get('id'), 'ABCDEFGHIJK');
  assert.equal(u.searchParams.get('key'), CLAVE);
  assert.equal(pedidos[0].opciones.redirect, 'manual');
});

test('leerChat: sin pageToken pide el historial; con pageToken lo envía; siempre el máximo permitido', async () => {
  const { api, pedidos } = cliente([respuesta(pagina([])), respuesta(pagina([]))]);
  await api.leerChat({ chatId: 'CHAT/1 con espacio' });
  await api.leerChat({ chatId: 'CHAT-1', pageToken: 'TOKEN-1' });
  const a = pedidos[0].url;
  assert.equal(a.origin + a.pathname, 'https://www.googleapis.com/youtube/v3/liveChat/messages');
  assert.equal(a.searchParams.get('liveChatId'), 'CHAT/1 con espacio');
  assert.equal(a.searchParams.get('maxResults'), '2000');
  assert.equal(a.searchParams.get('part'), 'snippet,authorDetails');
  assert.equal(a.searchParams.has('pageToken'), false);
  assert.equal(pedidos[1].url.searchParams.get('pageToken'), 'TOKEN-1');
});

test('sin clave no se puede crear el cliente', () => {
  assert.throws(() => crearClienteApi({ clave: '' }), (e) => e instanceof ErrorYouTube && e.codigo === 'clave');
  assert.throws(() => crearClienteApi({}), (e) => e.codigo === 'clave');
});

// --- Lectura de mensajes ---
test('leerChat: devuelve solo los mensajes destacados, normalizados, y cuenta todos los mensajes', async () => {
  const items = [
    item('t1', 'textMessageEvent', { displayMessage: 'hola' }),
    superChat('s1'),
    item('t2', 'textMessageEvent'),
    item('k1', 'superStickerEvent', { superStickerDetails: { amountMicros: '5000000', currency: 'USD', amountDisplayString: '$5.00', tier: 4, superStickerMetadata: { altText: 'una estrella' } } }),
    item('m1', 'newSponsorEvent', { newSponsorDetails: { memberLevelName: 'Nivel oro' } }),
  ];
  const { api } = cliente([respuesta(pagina(items))]);
  const r = await api.leerChat({ chatId: 'C' });
  assert.equal(r.mensajes, 5);
  assert.deepEqual(r.pagos.map((p) => [p.id, p.tipo]), [['s1', 'superchat'], ['k1', 'supersticker'], ['m1', 'membresia']]);
  assert.equal(r.siguiente, 'TOKEN-2');
  assert.equal(r.esperaMs, 2871);
  const [s, k, m] = r.pagos;
  assert.equal(s.importeTexto, 'ARS 100.00');
  assert.equal(s.moneda, 'ARS');
  assert.equal(s.importeMicros, 100000000);
  assert.equal(s.tier, 2);
  assert.equal(s.texto, 'hola s1');
  assert.equal(s.autor, 'Persona s1');
  assert.equal(s.autorId, 'UCs1');
  assert.equal(s.ts, Date.parse('2026-12-01T01:22:03.000Z'));
  assert.equal(k.texto, 'una estrella');
  assert.equal(k.importeTexto, '$5.00');
  assert.equal(m.importeTexto, '');
  assert.equal(m.importeMicros, null);
  assert.equal(m.detalle, 'Nivel oro');
});

test('un mismo pago repetido en la respuesta cuenta una sola vez; dos pagos iguales con distinto id cuentan los dos', async () => {
  const { api } = cliente([respuesta(pagina([superChat('a'), superChat('a'), superChat('b')]))]);
  const r = await api.leerChat({ chatId: 'C' });
  assert.deepEqual(r.pagos.map((p) => p.id), ['a', 'b']);
});

test('elementos incompletos se descartan sin romper', () => {
  assert.equal(normalizarItem(null), null);
  assert.equal(normalizarItem({}), null);
  assert.equal(normalizarItem(item('x', 'superChatEvent', {})), null, 'sin detalles de pago');
  assert.equal(normalizarItem({ ...superChat('x'), id: 5 }), null, 'id que no es texto');
  assert.equal(normalizarItem(item('x', 'superChatEvent', { publishedAt: 'nunca', superChatDetails: {} })), null, 'fecha inválida');
  assert.equal(normalizarItem(item('x', 'tipoDesconocido')), null);
});

test('importes y niveles inválidos no rompen: quedan en null', () => {
  const p = normalizarItem(superChat('x', { amountMicros: 'abc', tier: 'alto' }));
  assert.equal(p.importeMicros, null);
  assert.equal(p.tier, null);
  assert.equal(normalizarItem(superChat('y', { amountMicros: '-5' })).importeMicros, null);
});

test('los textos largos se recortan', () => {
  const p = normalizarItem(superChat('x', { userComment: 'a'.repeat(5000) }));
  assert.equal(p.texto.length, 600);
  const q = normalizarItem(item('y', 'superChatEvent', { superChatDetails: { amountMicros: '1', currency: 'ARS', amountDisplayString: 'ARS 1' } }, { displayName: 'n'.repeat(500) }));
  assert.equal(q.autor.length, 100);
});

test('hito de miembro y regalo de membresías', () => {
  const hito = normalizarItem(item('h', 'memberMilestoneChatEvent', { memberMilestoneChatDetails: { userComment: 'gracias', memberMonth: 6, memberLevelName: 'Plata' } }));
  assert.equal(hito.tipo, 'membresia');
  assert.equal(hito.texto, 'gracias');
  assert.equal(hito.detalle, 'Plata · 6 meses');
  const regalo = normalizarItem(item('r', 'membershipGiftingEvent', { membershipGiftingDetails: { giftMembershipsCount: 5 } }));
  assert.equal(regalo.detalle, 'Regaló 5 membresías');
});

test('leerChat informa tipos, desconocidos y muestras sin autores ni textos', async () => {
  const items = [
    superChat('s1'),
    item('t1', 'textMessageEvent', { displayMessage: 'hola texto' }),
    item('u1', 'userBannedEvent', {
      userBannedDetails: {
        bannedUserDetails: { displayName: 'Persona prohibida', channelId: 'UCprohibido' },
        banType: 'permanent',
      },
    }),
  ];
  const { api } = cliente([respuesta(pagina(items))]);
  const r = await api.leerChat({ chatId: 'C' });
  assert.equal(r.tipos.superChatEvent, 1);
  assert.equal(r.tipos.textMessageEvent, 1);
  assert.equal(r.tipos.userBannedEvent, 1);
  assert.equal(r.tiposNoReconocidos.userBannedEvent, 1);
  assert.equal(r.tiposNoReconocidos.superChatEvent, undefined);
  assert.equal(r.tiposNoReconocidos.textMessageEvent, undefined);
  assert.equal(r.muestras.length, 3);
  const muestra = r.muestras.find((m) => m.tipo === 'userBannedEvent');
  assert.ok(muestra);
  assert.ok(JSON.stringify(muestra).includes('userBannedDetails'));
  assert.ok(JSON.stringify(muestra).includes('bannedUserDetails'));
  assert.ok(!JSON.stringify(r.muestras).includes('Persona prohibida'));
  assert.ok(!JSON.stringify(r.muestras).includes('UCprohibido'));
  assert.ok(!JSON.stringify(r.muestras).includes('hola texto'));
});

test('messageDeletedEvent se informa en borrados y no como tipo desconocido', async () => {
  const borrado = item('d1', 'messageDeletedEvent', {
    messageDeletedDetails: { deletedMessageId: 'm-borrado' },
  });
  const { api } = cliente([respuesta(pagina([superChat('s1'), borrado]))]);
  const r = await api.leerChat({ chatId: 'C' });
  assert.equal(r.tipos.messageDeletedEvent, 1);
  assert.equal(r.tiposNoReconocidos.messageDeletedEvent, undefined);
  assert.deepEqual(r.borrados, [
    { tipo: 'messageDeletedEvent', id: 'm-borrado', ts: Date.parse('2026-12-01T01:22:03.000Z') },
  ]);
  assert.equal(r.pagos.length, 1);
  const muestra = r.muestras.find((m) => m.tipo === 'messageDeletedEvent');
  assert.ok(muestra);
  assert.ok(JSON.stringify(muestra).includes('deletedMessageId'));
  assert.ok(!JSON.stringify(muestra).includes('m-borrado'));
});

test('si la API informa el fin del chat, se devuelve', async () => {
  const { api } = cliente([respuesta(pagina([], { offlineAt: '2026-12-01T05:00:00Z' }))]);
  assert.equal((await api.leerChat({ chatId: 'C' })).finEn, '2026-12-01T05:00:00Z');
});

// --- Búsqueda del chat: casos ---
const fallaCon = async (promesa, codigo) => {
  await assert.rejects(promesa, (e) => {
    assert.ok(e instanceof ErrorYouTube, 'es un ErrorYouTube: ' + e);
    assert.equal(e.codigo, codigo);
    return true;
  });
};

test('buscarChat: video inexistente, sin chat activo y directo terminado se distinguen', async () => {
  await fallaCon(cliente([respuesta({ items: [] })]).api.buscarChat('ABCDEFGHIJK'), 'sin_chat');
  await fallaCon(cliente([respuesta({ items: [{ liveStreamingDetails: {} }] })]).api.buscarChat('ABCDEFGHIJK'), 'sin_chat');
  await fallaCon(cliente([respuesta({ items: [{}] })]).api.buscarChat('ABCDEFGHIJK'), 'sin_chat');
  await fallaCon(cliente([respuesta({ items: [{ liveStreamingDetails: { actualEndTime: '2026-12-01T05:00:00Z' } }] })]).api.buscarChat('ABCDEFGHIJK'), 'fin');
  await fallaCon(cliente([respuesta({ otra: 1 })]).api.buscarChat('ABCDEFGHIJK'), 'formato');
});

// --- Clasificación de errores ---
test('clave inválida (HTTP 400 "API key not valid", comprobado a mano) es un error de clave', async () => {
  await fallaCon(cliente([errorApi(400, 'badRequest', 'API key not valid. Please pass a valid API key.')]).api.leerChat({ chatId: 'C' }), 'clave');
});

test('clasificarError: cada caso conocido y los que no se conocen', () => {
  const c = (http, reason, message, details) => clasificarError(http, { error: { message, errors: reason ? [{ reason }] : [], details } }).codigo;
  assert.equal(c(403, 'liveChatEnded'), 'fin');
  assert.equal(c(404, 'liveChatNotFound'), 'sin_chat');
  assert.equal(c(403, 'liveChatDisabled'), 'sin_chat');
  assert.equal(c(403, 'quotaExceeded'), 'cuota');
  assert.equal(c(403, 'rateLimitExceeded'), 'limite');
  assert.equal(c(429), 'limite');
  assert.equal(c(403, 'accessNotConfigured'), 'clave');
  assert.equal(c(400, 'badRequest', 'API key not valid'), 'clave');
  assert.equal(c(400, 'badRequest', 'x', [{ reason: 'API_KEY_INVALID' }]), 'clave');
  assert.equal(c(403, 'forbidden', 'x', [{ reason: 'API_KEY_HTTP_REFERRER_BLOCKED' }]), 'clave');
  assert.equal(c(401), 'clave');
  assert.equal(c(500), 'servidor');
  assert.equal(c(503), 'servidor');
  assert.equal(c(404), 'sin_chat');
  assert.equal(c(400, 'badRequest', 'otra cosa'), 'otro');
  assert.equal(c(403, 'forbidden'), 'otro');
});

test('clasificarError tolera cuerpos que no son lo esperado', () => {
  for (const cuerpo of [null, undefined, 'texto', 5, [], { error: 'solo texto' }, { error: { errors: 'no es lista', details: 7 } }]) {
    assert.equal(clasificarError(500, cuerpo).codigo, 'servidor');
    assert.equal(clasificarError(418, cuerpo).codigo, 'otro');
  }
});

test('cuota agotada y límite de pedidos se distinguen de un error de clave', async () => {
  await fallaCon(cliente([errorApi(403, 'quotaExceeded')]).api.leerChat({ chatId: 'C' }), 'cuota');
  await fallaCon(cliente([errorApi(403, 'rateLimitExceeded')]).api.leerChat({ chatId: 'C' }), 'limite');
  await fallaCon(cliente([errorApi(403, 'liveChatEnded')]).api.leerChat({ chatId: 'C' }), 'fin');
});

test('el error conserva el código HTTP y el motivo, pero no el cuerpo entero', async () => {
  const { api } = cliente([errorApi(403, 'quotaExceeded', 'x'.repeat(5000))]);
  await assert.rejects(api.leerChat({ chatId: 'C' }), (e) => {
    assert.equal(e.http, 403);
    assert.equal(e.razon, 'quotaExceeded');
    assert.ok(e.message.length < 200);
    return true;
  });
});

test('error 5xx: servidor; respuesta que no es JSON o sin la forma esperada: formato', async () => {
  await fallaCon(cliente([respuesta('<html>', 502)]).api.leerChat({ chatId: 'C' }), 'servidor');
  await fallaCon(cliente([respuesta('no es json')]).api.leerChat({ chatId: 'C' }), 'formato');
  await fallaCon(cliente([respuesta({ items: 'no es lista', nextPageToken: 'x' })]).api.leerChat({ chatId: 'C' }), 'formato');
  await fallaCon(cliente([respuesta({ items: [] })]).api.leerChat({ chatId: 'C' }), 'formato'); // sin nextPageToken
  await fallaCon(cliente([respuesta('null')]).api.leerChat({ chatId: 'C' }), 'formato');
});

test('una redirección no se sigue', async () => {
  await fallaCon(cliente([new Response('', { status: 302, headers: { location: 'https://otro.example/' } })]).api.leerChat({ chatId: 'C' }), 'otro');
});

test('una respuesta demasiado grande se corta', async () => {
  await fallaCon(cliente([respuesta('{"items":"' + 'a'.repeat(6_100_000) + '"}')]).api.leerChat({ chatId: 'C' }), 'formato');
});

test('fallo de red y tiempo agotado: red; el mensaje no contiene la clave ni la URL', async () => {
  const fallos = [
    [() => { throw new TypeError('fetch failed https://www.googleapis.com/youtube/v3/videos?key=' + CLAVE); }, /No se pudo contactar/],
    [() => { const e = new Error('timeout ' + CLAVE); e.name = 'TimeoutError'; throw e; }, /Se agotó el tiempo/],
  ];
  for (const [f, mensaje] of fallos) {
    await assert.rejects(cliente([f]).api.leerChat({ chatId: 'C' }), (e) => {
      assert.equal(e.codigo, 'red');
      assert.match(e.message, mensaje);
      assert.ok(!e.message.includes(CLAVE) && !e.message.includes('googleapis'));
      return true;
    });
  }
});

test('la clave no aparece en ningún resultado ni mensaje de error', async () => {
  const { api } = cliente([respuesta(pagina([superChat('s1')])), errorApi(400, 'badRequest', 'API key not valid ' + 'x')]);
  const ok = await api.leerChat({ chatId: 'C' });
  assert.ok(!JSON.stringify(ok).includes(CLAVE));
  await assert.rejects(api.leerChat({ chatId: 'C' }), (e) => {
    assert.ok(!JSON.stringify({ m: e.message, r: e.razon, h: e.http }).includes(CLAVE));
    return true;
  });
});
