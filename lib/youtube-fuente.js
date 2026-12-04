'use strict';
// Selector de fuente de YouTube: decide si una lectura va por la API oficial o por InnerTube.
// Nunca usa los dos a la vez. La API oficial es la favorita (si hay clave); InnerTube es el
// respaldo cuando no hay clave o cuando la API falla de una forma que no se arregla esperando.
//
// No guarda estado: el cursor lo lleva quien llama (el navegador) y vuelve en la siguiente
// consulta. En Vercel cada consulta puede caer en una instancia distinta, por eso.
// Se prueba en tests/youtube-fuente.test.js con clientes falsos.

const { ErrorYouTube } = require('./youtube-errores.js');

const REINTENTO_API_MS = { cuota: 15 * 60 * 1000, defecto: 60 * 60 * 1000 };
const MAX_TOKEN = 4000;
const MAX_CURSOR = 8000;

const AVISOS = {
  clave: 'La clave de la API de YouTube no sirve; se usa el método alternativo (ve menos historial).',
  cuota: 'Se agotó la cuota diaria de la API de YouTube; se usa el método alternativo y se reintentará más tarde.',
  otro: 'La API de YouTube falló; se usa el método alternativo (ve menos historial).',
};

// ---------- Cursor ----------
// Es un texto opaco para el navegador. Por dentro:
//   { m: 'api', v: video, chat, tok }                      lectura con la API
//   { m: 'it',  v: video, tok, a?: motivo, hasta?: ms }     lectura con InnerTube; si es un
//        respaldo, `a` es por qué se dejó la API y `hasta` cuándo volver a probarla.

const texto = (x, max) => typeof x === 'string' && x.length > 0 && x.length <= max && !/[\u0000-\u001f]/.test(x);

function codificarCursor(c) {
  return Buffer.from(JSON.stringify(c)).toString('base64url');
}

// Devuelve el cursor validado o null (cualquier cosa rara se trata como "sin cursor").
function decodificarCursor(s, videoId) {
  if (typeof s !== 'string' || s.length === 0 || s.length > MAX_CURSOR || !/^[A-Za-z0-9_-]+$/.test(s)) return null;
  let c;
  try { c = JSON.parse(Buffer.from(s, 'base64url').toString('utf8')); } catch { return null; }
  if (!c || typeof c !== 'object' || c.v !== videoId || !texto(c.tok, MAX_TOKEN)) return null;
  if (c.m === 'api') return texto(c.chat, 200) ? { m: 'api', v: c.v, chat: c.chat, tok: c.tok } : null;
  if (c.m === 'it') {
    const salida = { m: 'it', v: c.v, tok: c.tok };
    if (c.a === 'clave' || c.a === 'cuota' || c.a === 'otro') salida.a = c.a;
    if (Number.isFinite(c.hasta)) salida.hasta = c.hasta;
    return salida;
  }
  return null;
}

// ---------- Selector ----------

const esErrorYT = (e) => e instanceof ErrorYouTube;

// Resultado vacío de un directo terminado.
const finDelDirecto = (metodo) => ({ pagos: [], mensajes: 0, cursor: null, metodo, esperaMs: 0, fin: true, aviso: null });

async function viaApi(api, videoId, c) {
  let chat = c ? c.chat : null;
  let tok = c ? c.tok : null;
  const leer = async () => {
    if (!chat) { chat = (await api.buscarChat(videoId)).chatId; tok = null; }
    return api.leerChat({ chatId: chat, pageToken: tok || undefined });
  };
  let r;
  try {
    r = await leer();
  } catch (e) {
    // Con cursor, un error "raro" suele ser un cursor viejo o un chat que cambió: se
    // empieza de nuevo una sola vez (sin cursor trae el historial; se filtra por id afuera).
    if (esErrorYT(e) && c && ['otro', 'formato', 'sin_chat'].includes(e.codigo)) {
      chat = null; tok = null;
      r = await leer();
    } else {
      throw e;
    }
  }
  return {
    pagos: r.pagos, mensajes: r.mensajes, metodo: 'api', esperaMs: r.esperaMs, fin: false, aviso: null,
    cursor: { m: 'api', v: videoId, chat, tok: r.siguiente },
  };
}

async function viaInnerTube(it, videoId, c, extra) {
  let token = c && c.m === 'it' ? c.tok : null;
  const leer = async () => {
    if (!token) token = (await it.iniciar(videoId)).token;
    return it.leer({ videoId, token });
  };
  let r;
  try {
    r = await leer();
  } catch (e) {
    if (esErrorYT(e) && e.codigo === 'token' && c && c.m === 'it') { token = null; r = await leer(); } else throw e;
  }
  const aviso = extra.a ? { codigo: extra.a, mensaje: AVISOS[extra.a] } : null;
  return {
    pagos: r.pagos, mensajes: r.mensajes, metodo: 'innertube', esperaMs: r.esperaMs, fin: r.fin, aviso,
    cursor: r.fin ? null : { m: 'it', v: videoId, tok: r.siguiente, ...extra },
  };
}

// Una lectura. `api` es null si no hay clave. `cursor` es el devuelto en la lectura anterior
// (ya decodificado) o null. Devuelve { pagos, mensajes, cursor, metodo, esperaMs, fin, aviso }.
async function leerYouTube({ videoId, cursor = null, api = null, innertube, ahora = Date.now }) {
  const c = cursor && cursor.v === videoId ? cursor : null;
  let extra = {};

  if (api) {
    // ¿Toca probar la API? Siempre, salvo que se esté en respaldo y todavía no llegue la hora.
    const enRespaldo = c && c.m === 'it' && c.a;
    const tocaReintento = !enRespaldo || ahora() >= (c.hasta || 0);
    if (tocaReintento) {
      try {
        return await viaApi(api, videoId, c && c.m === 'api' ? c : null);
      } catch (e) {
        if (!esErrorYT(e)) throw e;
        if (e.codigo === 'fin') return finDelDirecto('api');
        // Solo estos errores justifican cambiar de método. Los de red, servidor o límite
        // se arreglan reintentando; "sin chat" no lo arregla otro método.
        if (!['clave', 'cuota', 'formato', 'otro'].includes(e.codigo)) throw e;
        const motivo = e.codigo === 'clave' || e.codigo === 'cuota' ? e.codigo : 'otro';
        extra = { a: motivo, hasta: ahora() + (REINTENTO_API_MS[motivo] || REINTENTO_API_MS.defecto) };
      }
    } else {
      extra = { a: c.a, hasta: c.hasta };
    }
  }
  return viaInnerTube(innertube, videoId, c, extra);
}

module.exports = { leerYouTube, codificarCursor, decodificarCursor, AVISOS, REINTENTO_API_MS };
