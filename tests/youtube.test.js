'use strict';
// Pruebas de la prueba de viabilidad de YouTube con respuestas FALSAS inventadas
// (ninguna llega a YouTube). No demuestran que YouTube responda así: eso se comprueba
// con un directo real; acá se verifica nuestro código.
process.env.YOUTUBE_PAUSA_MS = '0'; // sin pausas entre pedidos en los tests

const test = require('node:test');
const assert = require('node:assert/strict');
const { manejarPrueba, extraerObjetoJSON, leerConfiguracion, resumirChat } = require('../lib/youtube.js');

const VIDEO = 'abcDEF12345';
const CLAVE_FALSA = 'AIzaClaveFalsaDePrueba';
const TOKEN_FALSO = 'TOKEN_INICIAL_FALSO';

// Página inventada con la misma forma general: una configuración con la clave y el
// contexto (con llaves y comillas dentro de un texto, a propósito) y los datos iniciales.
const htmlConChat = () => `<html><script>ytcfg.set({"INNERTUBE_API_KEY":"${CLAVE_FALSA}","INNERTUBE_CONTEXT":{"client":{"clientName":"WEB","clientVersion":"2.0","nota":"llave } y { y comilla \\" dentro"}},"otro":1});</script>
<script>var ytInitialData = {"contents":{"a":{"conversationBar":{"liveChatRenderer":{"continuations":[{"reloadContinuationData":{"continuation":"${TOKEN_FALSO}"}}]}}}}};</script></html>`;
const htmlSinChat = () => htmlConChat().replace('"liveChatRenderer"', '"otraCosa"');

const respuestaChat = () => ({
  continuationContents: { liveChatContinuation: {
    actions: [
      { addChatItemAction: { item: { liveChatTextMessageRenderer: { id: 't1', authorName: { simpleText: 'Autor_Secreto' }, message: { runs: [{ text: 'texto-secreto' }] } } } } },
      { addChatItemAction: { item: { liveChatPaidMessageRenderer: { id: 'p1', purchaseAmountText: { simpleText: 'ARS 500.00' }, authorName: { simpleText: 'Autor_Secreto' } } } } },
      { addChatItemAction: { item: { liveChatPaidMessageRenderer: { id: 'p1', purchaseAmountText: { simpleText: 'ARS 500.00' } } } } }, // repetido
      { addChatItemAction: { item: { liveChatPaidMessageRenderer: { id: 'p2', purchaseAmountText: { simpleText: 'ARS 500.00' }, authorName: { simpleText: 'Autor_Secreto' } } } } }, // mismo importe, otro id
      { addChatItemAction: { item: { liveChatPaidStickerRenderer: { id: 's1', purchaseAmountText: { simpleText: 'US$2.00' }, authorName: { simpleText: 'Autor_Secreto' } } } } },
      { addLiveChatTickerItemAction: { item: { liveChatTickerPaidMessageItemRenderer: { id: 'p1' } } } }, // auxiliar: no es un pago
    ],
    continuations: [{ invalidationContinuationData: { invalidationId: {}, timeoutMs: 10000, continuation: 'TOKEN_SIGUIENTE_FALSO' } }],
  } },
});

function conFetch(falso, f) {
  const original = globalThis.fetch;
  globalThis.fetch = falso;
  return Promise.resolve(f()).finally(() => { globalThis.fetch = original; });
}
const html = (cuerpo, status = 200) => new Response(cuerpo, { status, headers: { 'content-type': 'text/html' } });
const jsonResp = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });
const cuerpoDe = (r) => JSON.parse(r.body);

test('extraerObjetoJSON respeta llaves y comillas dentro de textos y devuelve null si no hay nada', () => {
  assert.deepEqual(extraerObjetoJSON('x = {"a":"}{","b":{"c":"\\"}"}}; resto {', 'x ='), { a: '}{', b: { c: '"}' } });
  assert.equal(extraerObjetoJSON('sin marcador', 'x ='), null);
  assert.equal(extraerObjetoJSON('x = {"abierto":', 'x ='), null);
  assert.equal(extraerObjetoJSON('x = {no es json}', 'x ='), null);
});

test('leerConfiguracion encuentra clave, contexto, datos iniciales, chat y token', () => {
  const c = leerConfiguracion(htmlConChat());
  assert.equal(c.clave, CLAVE_FALSA);
  assert.equal(c.contexto.client.clientName, 'WEB');
  assert.equal(c.hayDatos, true);
  assert.equal(c.hayChat, true);
  assert.equal(c.continuation, TOKEN_FALSO);
  const sin = leerConfiguracion(htmlSinChat());
  assert.equal(sin.hayChat, false);
  assert.equal(sin.continuation, null);
  assert.deepEqual(leerConfiguracion('<html></html>'), { clave: null, contexto: null, hayDatos: false, hayChat: false, continuation: null });
});

test('resumirChat cuenta por tipo, deduplica pagos por id y no cuenta el ticker', () => {
  const r = resumirChat(respuestaChat());
  assert.equal(r.acciones, 6);
  assert.equal(r.mensajes, 1);
  assert.equal(r.superChats, 2, 'dos pagos distintos con el mismo importe, el repetido por id no cuenta');
  assert.equal(r.superStickers, 1);
  assert.equal(r.otros, 1);
  assert.deepEqual(r.montos, ['ARS 500.00', 'ARS 500.00', 'US$2.00']);
  assert.deepEqual(r.siguiente, { tipo: 'invalidationContinuationData', esperaMs: 10000, token: true });
  assert.deepEqual(resumirChat({}), { hayContinuacion: false });
  assert.equal(resumirChat({ continuationContents: { liveChatContinuation: {} } }).acciones, 0);
});

test('rechaza parámetros inválidos y pide la clave si está configurada', async () => {
  for (const v of ['', 'corto', 'demasiado_largo_123', 'abc/../1234', 'abcDEF1234!']) {
    assert.equal((await manejarPrueba({ query: { v }, headers: {} })).status, 400, 'v=' + v);
  }
  assert.equal((await manejarPrueba({ query: { v: VIDEO, chat: '2' }, headers: {} })).status, 400);
  process.env.CENEKA_READER_KEY = 'secreta';
  try {
    assert.equal((await manejarPrueba({ query: { v: VIDEO }, headers: {} })).status, 401);
  } finally { delete process.env.CENEKA_READER_KEY; }
});

test('solo la página: pide al host fijo sin seguir redirecciones y resume lo encontrado', async () => {
  const pedidos = [];
  await conFetch(async (url, op) => { pedidos.push({ url: new URL(url), op }); return html(htmlConChat()); }, async () => {
    const r = await manejarPrueba({ query: { v: VIDEO }, headers: {} });
    assert.equal(r.status, 200);
    const o = cuerpoDe(r);
    assert.equal(o.pagina.estado, 200);
    assert.deepEqual([o.pagina.claveInterna, o.pagina.contexto, o.pagina.datosIniciales, o.pagina.chat, o.pagina.tokenInicial], [true, true, true, true, true]);
    assert.equal(o.chat, undefined, 'sin chat=1 no consulta el chat');
  });
  assert.equal(pedidos.length, 1);
  assert.equal(pedidos[0].url.origin, 'https://www.youtube.com');
  assert.equal(pedidos[0].url.pathname, '/watch');
  assert.equal(pedidos[0].url.searchParams.get('v'), VIDEO);
  assert.equal(pedidos[0].op.redirect, 'manual');
});

test('con chat=1 hace la consulta al chat con la clave, el contexto y el token, y no filtra datos', async () => {
  const pedidos = [];
  await conFetch(async (url, op) => {
    pedidos.push({ url: new URL(url), op });
    return pedidos.length === 1 ? html(htmlConChat()) : jsonResp(respuestaChat());
  }, async () => {
    const r = await manejarPrueba({ query: { v: VIDEO, chat: '1' }, headers: {} });
    assert.equal(r.status, 200);
    const o = cuerpoDe(r);
    assert.equal(o.chat.estado, 200);
    assert.equal(o.chat.superChats, 2);
    assert.equal(o.chat.superStickers, 1);
    assert.equal(o.chat.siguiente.esperaMs, 10000);
    // No salen la clave interna, los tokens, ni autores o textos del chat.
    for (const prohibido of [CLAVE_FALSA, TOKEN_FALSO, 'TOKEN_SIGUIENTE_FALSO', 'Autor_Secreto', 'texto-secreto']) {
      assert.equal(r.body.includes(prohibido), false, 'no debe aparecer ' + prohibido);
    }
  });
  assert.equal(pedidos.length, 2);
  const c = pedidos[1];
  assert.equal(c.op.method, 'POST');
  assert.equal(c.url.origin + c.url.pathname, 'https://www.youtube.com/youtubei/v1/live_chat/get_live_chat');
  assert.equal(c.url.searchParams.get('key'), CLAVE_FALSA);
  const cuerpo = JSON.parse(c.op.body);
  assert.equal(cuerpo.continuation, TOKEN_FALSO);
  assert.equal(cuerpo.context.client.clientName, 'WEB');
  assert.equal(c.op.redirect, 'manual');
});

test('una redirección (por ejemplo a una página de consentimiento) se informa y no se sigue', async () => {
  let pedidos = 0;
  await conFetch(async () => {
    pedidos++;
    return new Response(null, { status: 302, headers: { location: 'https://consent.youtube.com/m?continue=x' } });
  }, async () => {
    const o = cuerpoDe(await manejarPrueba({ query: { v: VIDEO, chat: '1' }, headers: {} }));
    assert.equal(o.pagina.estado, 302);
    assert.equal(o.pagina.redirigeA, 'consent.youtube.com');
    assert.equal(o.chat, undefined);
  });
  assert.equal(pedidos, 1);
});

test('si la página no tiene chat, no consulta el chat y lo explica', async () => {
  let pedidos = 0;
  await conFetch(async () => { pedidos++; return html(htmlSinChat()); }, async () => {
    const o = cuerpoDe(await manejarPrueba({ query: { v: VIDEO, chat: '1' }, headers: {} }));
    assert.equal(o.pagina.chat, false);
    assert.match(o.chat.omitido, /no tiene chat/);
  });
  assert.equal(pedidos, 1);
});

test('si YouTube responde un error HTTP, se informa el código y un inicio del cuerpo', async () => {
  await conFetch(async () => html('<html>Too many requests</html>', 429), async () => {
    const o = cuerpoDe(await manejarPrueba({ query: { v: VIDEO }, headers: {} }));
    assert.equal(o.pagina.estado, 429);
    assert.match(o.pagina.inicio, /Too many requests/);
  });
  let n = 0;
  await conFetch(async () => (++n === 1 ? html(htmlConChat()) : jsonResp({ error: { code: 400, message: 'Request contains an invalid argument.' } }, 400)), async () => {
    const o = cuerpoDe(await manejarPrueba({ query: { v: VIDEO, chat: '1' }, headers: {} }));
    assert.equal(o.chat.estado, 400);
    assert.match(o.chat.inicio, /invalid argument/);
  });
});

test('si la respuesta del chat no es JSON o no trae acciones, se informa', async () => {
  let n = 0;
  await conFetch(async () => (++n === 1 ? html(htmlConChat()) : html('no es json')), async () => {
    const o = cuerpoDe(await manejarPrueba({ query: { v: VIDEO, chat: '1' }, headers: {} }));
    assert.match(o.chat.error, /no es JSON/);
  });
  n = 0;
  await conFetch(async () => (++n === 1 ? html(htmlConChat()) : jsonResp({ otraCosa: 1 })), async () => {
    const o = cuerpoDe(await manejarPrueba({ query: { v: VIDEO, chat: '1' }, headers: {} }));
    assert.equal(o.chat.hayContinuacion, false);
  });
});

test('una página demasiado grande se corta en lugar de descargarla entera', async () => {
  await conFetch(async () => html('x'.repeat(4_100_000)), async () => {
    const o = cuerpoDe(await manejarPrueba({ query: { v: VIDEO }, headers: {} }));
    assert.match(o.pagina.error, /tamaño máximo/);
  });
});

test('errores de red y tiempo de espera agotado devuelven 502 y 504 sin romper', async () => {
  await conFetch(async () => { throw Object.assign(new Error('x'), { cause: { code: 'ENOTFOUND' } }); }, async () => {
    const r = await manejarPrueba({ query: { v: VIDEO }, headers: {} });
    assert.equal(r.status, 502);
    assert.equal(cuerpoDe(r).detalle, 'ENOTFOUND');
  });
  await conFetch(async () => { throw Object.assign(new Error('abortado'), { name: 'AbortError' }); }, async () => {
    assert.equal((await manejarPrueba({ query: { v: VIDEO }, headers: {} })).status, 504);
  });
});
