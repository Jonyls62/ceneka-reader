'use strict';
// PRUEBA DE VIABILIDAD (no es parte de la aplicación todavía).
// Responde una sola pregunta: ¿puede esta infraestructura leer el chat de un directo
// de YouTube mediante InnerTube, la interfaz interna (no oficial) de YouTube?
//
// Devuelve solo un RESUMEN: códigos HTTP, tamaños, qué se encontró y cuántas acciones
// y pagos llegaron. No devuelve autores ni textos del chat, ni la clave interna.

const { claveValida, entero, json, leerLimitado, crearEsperaTurno } = require('./comun.js');

const ORIGEN_PAGINA = 'https://www.youtube.com/watch';
const ORIGEN_CHAT = 'https://www.youtube.com/youtubei/v1/live_chat/get_live_chat';
const VIDEO_RE = /^[A-Za-z0-9_-]{11}$/;
const TIMEOUT_MS = 10000;          // por paso; vercel.json le da a esta función hasta 30 s en total
const TAMANO_MAX = 4_000_000;      // la página del video pesa ~1,4 MB
const AGENTE = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

// Pausa mínima entre pedidos a YouTube (por instancia). La variable de entorno
// existe para que los tests no esperen; en uso normal no hace falta tocarla.
const PAUSA_MS = Number(process.env.YOUTUBE_PAUSA_MS) >= 0 && process.env.YOUTUBE_PAUSA_MS !== undefined
  ? Number(process.env.YOUTUBE_PAUSA_MS)
  : 2000;
const esperarTurno = crearEsperaTurno(PAUSA_MS);

// Extrae el objeto JSON que sigue a `marcador` en un texto (por ejemplo
// "ytInitialData = {...};"), contando llaves y respetando las que están dentro de
// textos. Devuelve el objeto o null. No usa expresiones regulares sobre el JSON.
function extraerObjetoJSON(texto, marcador) {
  const inicio = texto.indexOf(marcador);
  if (inicio === -1) return null;
  const abre = texto.indexOf('{', inicio + marcador.length);
  if (abre === -1) return null;
  let nivel = 0;
  let enTexto = false;
  let escape = false;
  for (let i = abre; i < texto.length; i++) {
    const c = texto[i];
    if (enTexto) {
      if (escape) escape = false;
      else if (c === '\\') escape = true;
      else if (c === '"') enTexto = false;
      continue;
    }
    if (c === '"') enTexto = true;
    else if (c === '{') nivel++;
    else if (c === '}') {
      nivel--;
      if (nivel === 0) {
        try { return JSON.parse(texto.slice(abre, i + 1)); } catch { return null; }
      }
    }
  }
  return null;
}

// Busca en profundidad (acotada) el primer valor de la clave `nombre`.
function buscarClave(obj, nombre, profundidad = 0) {
  if (!obj || typeof obj !== 'object' || profundidad > 25) return undefined;
  if (Object.prototype.hasOwnProperty.call(obj, nombre)) return obj[nombre];
  for (const k of Object.keys(obj)) {
    const r = buscarClave(obj[k], nombre, profundidad + 1);
    if (r !== undefined) return r;
  }
  return undefined;
}

// De la página del video: clave interna, contexto y token inicial del chat.
function leerConfiguracion(html) {
  const clave = (html.match(/"INNERTUBE_API_KEY":"([^"]+)"/) || [])[1] || null;
  const contexto = extraerObjetoJSON(html, '"INNERTUBE_CONTEXT":');
  const datos = extraerObjetoJSON(html, 'ytInitialData =') || extraerObjetoJSON(html, 'ytInitialData=');
  const renderer = datos ? buscarClave(datos, 'liveChatRenderer') : undefined;
  const conts = renderer && Array.isArray(renderer.continuations) ? renderer.continuations : [];
  const reload = conts.map((c) => c && c.reloadContinuationData).find(Boolean);
  const continuation = reload && typeof reload.continuation === 'string' ? reload.continuation : null;
  return { clave, contexto, hayDatos: !!datos, hayChat: !!renderer, continuation };
}

// Cuenta lo que llegó en una respuesta del chat, sin guardar autores ni textos.
function resumirChat(datos) {
  const cont = datos && datos.continuationContents && datos.continuationContents.liveChatContinuation;
  if (!cont) return { hayContinuacion: false };
  const acciones = Array.isArray(cont.actions) ? cont.actions : [];
  const resumen = {
    hayContinuacion: true,
    acciones: acciones.length,
    mensajes: 0,
    superChats: 0,
    superStickers: 0,
    otros: 0,
    montos: [],
  };
  const vistos = new Set(); // un mismo pago puede aparecer repetido: se cuenta por id
  for (const a of acciones) {
    const item = a && a.addChatItemAction && a.addChatItemAction.item;
    if (!item) { resumen.otros++; continue; }
    const texto = item.liveChatTextMessageRenderer;
    const pago = item.liveChatPaidMessageRenderer;
    const sticker = item.liveChatPaidStickerRenderer;
    if (texto) { resumen.mensajes++; continue; }
    const r = pago || sticker;
    if (!r) { resumen.otros++; continue; }
    if (typeof r.id === 'string') {
      if (vistos.has(r.id)) continue;
      vistos.add(r.id);
    }
    if (pago) resumen.superChats++; else resumen.superStickers++;
    const monto = r.purchaseAmountText && (r.purchaseAmountText.simpleText || '');
    if (monto) resumen.montos.push(String(monto).slice(0, 30));
  }
  // Siguiente token: tipo y espera que pide YouTube (no se devuelve el token).
  const conts = Array.isArray(cont.continuations) ? cont.continuations : [];
  const sig = conts[0] ? Object.keys(conts[0]).find((k) => /ContinuationData$/.test(k)) : null;
  resumen.siguiente = sig
    ? { tipo: sig, esperaMs: conts[0][sig].timeoutMs ?? null, token: !!conts[0][sig].continuation }
    : null;
  return resumen;
}

async function pedir(url, opciones) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { ...opciones, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

const hostDe = (location) => {
  try { return new URL(location, 'https://www.youtube.com').host; } catch { return 'desconocido'; }
};

// GET ?v=VIDEO_ID[&chat=1]
async function manejarPrueba({ query = {}, headers = {} }) {
  if (!claveValida(headers['x-reader-key'])) {
    return json(401, { error: 'Clave inválida o ausente.' });
  }
  const v = String(query.v || '');
  if (!VIDEO_RE.test(v)) {
    return json(400, { error: 'Parámetro v inválido (el identificador del video tiene 11 caracteres).' });
  }
  const chat = entero(query.chat, 0, 0, 1);
  if (chat === null) return json(400, { error: 'Parámetro chat inválido (0 o 1).' });

  const salida = { video: v };
  try {
    await esperarTurno();
    // Paso 1: la página del video. No se siguen redirecciones: si YouTube manda a una
    // página de consentimiento o similar, es justo lo que queremos ver.
    const r1 = await pedir(ORIGEN_PAGINA + '?v=' + v, {
      headers: { 'User-Agent': AGENTE, 'Accept-Language': 'es-AR,es;q=0.9', Accept: 'text/html' },
      redirect: 'manual',
    });
    salida.pagina = { estado: r1.status };
    if (r1.status >= 300 && r1.status < 400) {
      salida.pagina.redirigeA = hostDe(r1.headers.get('location') || '');
      if (r1.body) await r1.body.cancel().catch(() => {});
      return json(200, salida);
    }
    const html = await leerLimitado(r1, TAMANO_MAX);
    if (html === null) {
      salida.pagina.error = 'La página supera el tamaño máximo aceptado.';
      return json(200, salida);
    }
    salida.pagina.bytes = Buffer.byteLength(html);
    if (!r1.ok) {
      salida.pagina.inicio = html.slice(0, 200).replace(/\s+/g, ' ');
      return json(200, salida);
    }

    const cfg = leerConfiguracion(html);
    salida.pagina.claveInterna = !!cfg.clave;
    salida.pagina.contexto = !!cfg.contexto;
    salida.pagina.datosIniciales = cfg.hayDatos;
    salida.pagina.chat = cfg.hayChat;
    salida.pagina.tokenInicial = !!cfg.continuation;
    if (!chat) return json(200, salida);
    if (!cfg.clave || !cfg.contexto || !cfg.continuation) {
      salida.chat = { omitido: 'Falta clave, contexto o token inicial (¿el video no tiene chat en vivo?).' };
      return json(200, salida);
    }

    // Paso 2: una sola consulta al chat.
    await esperarTurno();
    const r2 = await pedir(ORIGEN_CHAT + '?key=' + encodeURIComponent(cfg.clave), {
      method: 'POST',
      headers: { 'User-Agent': AGENTE, 'Content-Type': 'application/json' },
      body: JSON.stringify({ context: cfg.contexto, continuation: cfg.continuation }),
      redirect: 'manual',
    });
    salida.chat = { estado: r2.status };
    const crudo = await leerLimitado(r2, TAMANO_MAX);
    if (crudo === null) {
      salida.chat.error = 'La respuesta supera el tamaño máximo aceptado.';
      return json(200, salida);
    }
    salida.chat.bytes = Buffer.byteLength(crudo);
    if (!r2.ok) {
      salida.chat.inicio = crudo.slice(0, 300).replace(/\s+/g, ' ');
      return json(200, salida);
    }
    let datos;
    try { datos = JSON.parse(crudo); } catch { salida.chat.error = 'La respuesta no es JSON.'; return json(200, salida); }
    Object.assign(salida.chat, resumirChat(datos));
    return json(200, salida);
  } catch (e) {
    if (e && e.name === 'AbortError') return json(504, { ...salida, error: 'YouTube tardó demasiado en responder.' });
    return json(502, {
      ...salida,
      error: 'No se pudo consultar a YouTube.',
      detalle: (e && e.cause && e.cause.code) || (e && e.name) || 'desconocido',
    });
  }
}

module.exports = { manejarPrueba, extraerObjetoJSON, leerConfiguracion, resumirChat, VIDEO_RE };
