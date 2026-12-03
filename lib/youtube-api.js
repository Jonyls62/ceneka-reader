'use strict';
// Fuente "API oficial de YouTube" (Data API v3): lee los mensajes destacados (Super Chat,
// Super Sticker, membresías) del chat de un directo, con una clave de API (sin OAuth).
// No guarda estado: el cursor (chatId y pageToken) lo lleva quien la usa.
// Se prueba en tests/youtube-api.test.js con respuestas inventadas.

const { leerLimitado, contar, esquema } = require('./comun.js');
const { ErrorYouTube } = require('./youtube-errores.js');

const BASE = 'https://www.googleapis.com/youtube/v3/';
const TIMEOUT_MS = 10000;
const TAMANO_MAX = 6_000_000; // 2000 mensajes caben de sobra
const MAX_RESULTADOS = 2000;  // máximo de la API; trae todo el historial disponible de una vez
const MAX_AUTOR = 100;
const MAX_TEXTO = 600;
const MAX_ID = 200;

const TIPOS = {
  superChatEvent: 'superchat',
  superStickerEvent: 'supersticker',
  newSponsorEvent: 'membresia',
  memberMilestoneChatEvent: 'membresia',
  membershipGiftingEvent: 'membresia',
};

// Tipos que la fuente ya sabe interpretar. Todo lo demás se informa como desconocido
// para descubrir eventos nuevos (regalos de membresías, expulsiones, etc.).
const TIPOS_CONOCIDOS = new Set([...Object.keys(TIPOS), 'textMessageEvent', 'messageDeletedEvent']);

const corto = (valor, max) => (typeof valor === 'string' ? valor.slice(0, max) : '');

// Traduce un error de la API a un código de ErrorYouTube. Los motivos (`reason`) son los
// que documenta la API; el de clave inválida (HTTP 400 "API key not valid") se comprobó a
// mano. El resto no se pudo provocar a propósito (la cuota agotada, por ejemplo).
function clasificarError(http, cuerpo) {
  const e = cuerpo && typeof cuerpo === 'object' && cuerpo.error && typeof cuerpo.error === 'object' ? cuerpo.error : {};
  const razon = corto(e.errors && e.errors[0] && e.errors[0].reason, 80);
  const detalle = Array.isArray(e.details) ? e.details.map((d) => (d && typeof d.reason === 'string' ? d.reason : '')).find(Boolean) || '' : '';
  const mensaje = corto(e.message, 300);
  const info = { http, razon: razon || detalle };

  if (razon === 'liveChatEnded') return new ErrorYouTube('fin', 'El directo terminó.', info);
  if (['liveChatNotFound', 'liveChatDisabled', 'videoNotFound'].includes(razon)) {
    return new ErrorYouTube('sin_chat', 'El video no tiene un chat en vivo disponible.', info);
  }
  if (['quotaExceeded', 'dailyLimitExceeded'].includes(razon)) {
    return new ErrorYouTube('cuota', 'Se agotó la cuota diaria de la API de YouTube.', info);
  }
  if (['rateLimitExceeded', 'userRateLimitExceeded'].includes(razon) || http === 429) {
    return new ErrorYouTube('limite', 'YouTube pide espaciar más las consultas.', info);
  }
  const claveMal =
    http === 401 ||
    razon === 'keyInvalid' || razon === 'accessNotConfigured' || razon === 'ipRefererBlocked' ||
    ['API_KEY_INVALID', 'API_KEY_SERVICE_BLOCKED', 'SERVICE_DISABLED', 'API_KEY_HTTP_REFERRER_BLOCKED', 'API_KEY_IP_ADDRESS_BLOCKED'].includes(detalle) ||
    (http === 400 && /api key/i.test(mensaje));
  if (claveMal) return new ErrorYouTube('clave', 'La clave de la API de YouTube no es válida o no tiene permiso.', info);
  if (http >= 500) return new ErrorYouTube('servidor', 'YouTube tuvo un error interno (HTTP ' + http + ').', info);
  if (http === 404) return new ErrorYouTube('sin_chat', 'No se encontró el video o su chat.', info);
  return new ErrorYouTube('otro', 'La API de YouTube respondió un error (HTTP ' + http + ').', info);
}

// Convierte un elemento del chat en un pago normalizado, o null si no es un mensaje destacado
// (o está incompleto). Es el formato común que también usará la fuente InnerTube.
function normalizarItem(item) {
  const s = item && item.snippet;
  if (!s || typeof s !== 'object') return null;
  const tipo = TIPOS[s.type];
  if (!tipo) return null;
  const id = typeof item.id === 'string' && item.id && item.id.length <= MAX_ID ? item.id : null;
  const ts = Date.parse(s.publishedAt);
  if (id === null || !Number.isFinite(ts)) return null;

  const autor = item.authorDetails || {};
  const pago = {
    id,
    tipo,
    ts,
    autor: corto(autor.displayName, MAX_AUTOR),
    autorId: corto(autor.channelId, MAX_ID),
    texto: '',
    importeTexto: '',
    moneda: '',
    importeMicros: null,
    tier: null,
    colores: null, // la API informa un nivel (`tier`), no colores
    detalle: '',
  };

  const d = s.superChatDetails || s.superStickerDetails;
  if (tipo === 'superchat' || tipo === 'supersticker') {
    if (!d) return null;
    pago.importeTexto = corto(d.amountDisplayString, 40);
    pago.moneda = corto(d.currency, 8);
    const micros = Number(d.amountMicros);
    pago.importeMicros = Number.isFinite(micros) && micros >= 0 ? micros : null;
    pago.tier = Number.isInteger(d.tier) ? d.tier : null;
    if (tipo === 'superchat') pago.texto = corto(d.userComment, MAX_TEXTO);
    else pago.texto = corto(d.superStickerMetadata && d.superStickerMetadata.altText, MAX_TEXTO);
    return pago;
  }

  // Membresías: sin importe; se guarda un detalle corto para mostrar.
  if (s.type === 'newSponsorEvent') {
    const n = s.newSponsorDetails || {};
    pago.detalle = corto(n.memberLevelName, 80) || 'Nuevo miembro';
  } else if (s.type === 'memberMilestoneChatEvent') {
    const n = s.memberMilestoneChatDetails || {};
    pago.texto = corto(n.userComment, MAX_TEXTO);
    pago.detalle = [corto(n.memberLevelName, 80), Number.isInteger(n.memberMonth) ? n.memberMonth + ' meses' : ''].filter(Boolean).join(' · ') || 'Hito de miembro';
  } else {
    const n = s.membershipGiftingDetails || {};
    pago.detalle = Number.isInteger(n.giftMembershipsCount) ? 'Regaló ' + n.giftMembershipsCount + ' membresías' : 'Regaló membresías';
  }
  return pago;
}

// pedir: función de red (por defecto fetch); se cambia en las pruebas.
function crearClienteApi({ clave, pedir = (...a) => fetch(...a) } = {}) {
  if (!clave || typeof clave !== 'string') throw new ErrorYouTube('clave', 'Falta la clave de la API de YouTube.');

  async function llamar(ruta, parametros) {
    const url = BASE + ruta + '?' + new URLSearchParams({ ...parametros, key: clave });
    let r;
    try {
      r = await pedir(url, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (e) {
      // Mensaje fijo: el de la excepción podría incluir la URL, y la URL lleva la clave.
      const tiempo = e && (e.name === 'TimeoutError' || e.name === 'AbortError');
      throw new ErrorYouTube('red', tiempo ? 'Se agotó el tiempo esperando a YouTube.' : 'No se pudo contactar a YouTube.');
    }
    const texto = await leerLimitado(r, TAMANO_MAX).catch(() => null);
    let cuerpo = null;
    if (texto !== null) {
      try { cuerpo = JSON.parse(texto); } catch { cuerpo = null; }
    }
    if (r.status >= 300 && r.status < 400) throw new ErrorYouTube('otro', 'YouTube respondió una redirección inesperada.', { http: r.status });
    if (!r.ok) throw clasificarError(r.status, cuerpo);
    if (cuerpo === null || typeof cuerpo !== 'object') {
      throw new ErrorYouTube('formato', texto === null ? 'La respuesta de YouTube es demasiado grande.' : 'La respuesta de YouTube no es JSON válido.');
    }
    return cuerpo;
  }

  // Busca el chat activo de un video. Cuesta una consulta de la cuota.
  async function buscarChat(videoId) {
    const j = await llamar('videos', { part: 'liveStreamingDetails', id: videoId });
    if (!Array.isArray(j.items)) throw new ErrorYouTube('formato', 'La respuesta de YouTube no tiene la forma esperada.');
    const v = j.items[0];
    if (!v) throw new ErrorYouTube('sin_chat', 'El video no existe o no es accesible.');
    const det = v.liveStreamingDetails || {};
    if (typeof det.activeLiveChatId === 'string' && det.activeLiveChatId) return { chatId: det.activeLiveChatId };
    if (det.actualEndTime) throw new ErrorYouTube('fin', 'El directo terminó.');
    throw new ErrorYouTube('sin_chat', 'El video no tiene un chat en vivo activo.');
  }

  // Una consulta al chat. Sin pageToken trae el historial disponible; con pageToken, lo nuevo.
  // Devuelve { pagos, mensajes, siguiente, esperaMs, finEn }.
  async function leerChat({ chatId, pageToken }) {
    const p = { liveChatId: chatId, part: 'snippet,authorDetails', maxResults: String(MAX_RESULTADOS) };
    if (pageToken) p.pageToken = pageToken;
    const j = await llamar('liveChat/messages', p);
    if (!Array.isArray(j.items) || typeof j.nextPageToken !== 'string' || !j.nextPageToken) {
      throw new ErrorYouTube('formato', 'La respuesta de YouTube no tiene la forma esperada.');
    }
    const pagos = [];
    const vistos = new Set();
    const tipos = {};
    const tiposNoReconocidos = {};
    const borrados = [];
    const muestras = [];
    const muestrasVistas = new Set();
    for (const it of j.items) {
      const s = it && it.snippet && typeof it.snippet === 'object' ? it.snippet : null;
      const tipo = s && typeof s.type === 'string' && s.type ? s.type : 'sin_tipo';
      contar(tipos, tipo);
      if (!TIPOS_CONOCIDOS.has(tipo)) contar(tiposNoReconocidos, tipo);
      if (!muestrasVistas.has(tipo)) {
        muestrasVistas.add(tipo);
        muestras.push({ tipo, esquema: esquema(it) });
      }
      if (/delete|retract/i.test(tipo)) {
        const d = (s && (s.messageDeletedDetails || s.messageRetractedDetails)) || {};
        const id = typeof d.deletedMessageId === 'string' && d.deletedMessageId
          ? d.deletedMessageId
          : typeof d.messageId === 'string' && d.messageId ? d.messageId : null;
        const ts = s ? Date.parse(s.publishedAt) : NaN;
        borrados.push({ tipo, id, ts: Number.isFinite(ts) ? ts : null });
      }
      const pago = normalizarItem(it);
      if (pago && !vistos.has(pago.id)) {
        vistos.add(pago.id);
        pagos.push(pago);
      }
    }
    return {
      pagos,
      mensajes: j.items.length,
      siguiente: j.nextPageToken,
      esperaMs: Number.isFinite(j.pollingIntervalMillis) && j.pollingIntervalMillis > 0 ? j.pollingIntervalMillis : 0,
      finEn: typeof j.offlineAt === 'string' ? j.offlineAt : null,
      tipos,
      tiposNoReconocidos,
      borrados,
      muestras,
    };
  }

  return { buscarChat, leerChat };
}

module.exports = { crearClienteApi, clasificarError, normalizarItem, TIPOS };
