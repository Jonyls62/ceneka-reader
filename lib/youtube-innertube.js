'use strict';
// Fuente "InnerTube" (la interfaz interna, no oficial ni documentada, que usa la web de
// YouTube): lee los mensajes destacados del chat de un directo sin clave propia.
// Es el respaldo de la API oficial. No guarda estado entre consultas: el cursor (el token
// de continuación) lo lleva quien la usa; solo se recuerda, como optimización, la clave
// interna y el contexto de la página, que no cambian de un video a otro.
//
// Lo medido (ver docs/PRUEBAS.md): consultando cada 30 s el token se renueva solo; si pasan
// ~5 minutos sin consultar vence y YouTube responde `reloadContinuationData` con 0 mensajes.
// Consultar de inmediato con el token nuevo recupera unos 5 minutos de historial.
// Se prueba en tests/youtube-innertube.test.js con respuestas inventadas.

const { leerLimitado, crearEsperaTurno, contar, esquema } = require('./comun.js');
const { ErrorYouTube } = require('./youtube-errores.js');

const ORIGEN_PAGINA = 'https://www.youtube.com/watch';
const ORIGEN_CHAT = 'https://www.youtube.com/youtubei/v1/live_chat/get_live_chat';
const TIMEOUT_MS = 10000;
const TAMANO_MAX = 4_000_000;   // la página del video pesa ~1,4 MB y el chat ~0,3-0,5 MB
const VIGENCIA_BASE_MS = 30 * 60 * 1000;
const AGENTE = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const MAX_AUTOR = 100;
const MAX_TEXTO = 600;
const MAX_ID = 200;
const VIDEO_RE = /^[A-Za-z0-9_-]{11}$/;

// Renderers que la fuente ya interpreta (o que se ignoran a propósito, como el ticker).
// Cualquier otro se informa como desconocido para descubrir eventos nuevos.
const RENDERERS_CONOCIDOS = new Set([
  'liveChatTextMessageRenderer',
  'liveChatPaidMessageRenderer',
  'liveChatPaidStickerRenderer',
  'liveChatMembershipItemRenderer',
  'liveChatTickerPaidMessageItemRenderer',
]);
const RE_BORRADO = /delete|deleted|remove|removed|retract/i;

const esBorrado = (clave) => typeof clave === 'string' && RE_BORRADO.test(clave);

function idDeBorrado(datos) {
  if (!datos || typeof datos !== 'object') return null;
  for (const clave of ['targetItemId', 'targetId', 'deletedMessageId', 'messageId', 'itemId']) {
    if (typeof datos[clave] === 'string' && datos[clave]) return datos[clave];
  }
  return null;
}

function tsDeBorrado(datos) {
  const n = Number(datos && datos.timestampUsec);
  return Number.isFinite(n) && n > 0 ? n / 1000 : null;
}

// ---------- Lectura de la página del video ----------

// Extrae el objeto JSON que sigue a `marcador` en un texto (por ejemplo "ytInitialData = {...};"),
// contando llaves y respetando las que están dentro de textos. Devuelve el objeto o null.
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

// ---------- Normalización de mensajes ----------

const corto = (valor, max) => (typeof valor === 'string' ? valor.slice(0, max) : '');

// Entero ARGB de YouTube (por ejemplo 4280191205) -> '#rrggbb'. null si no es un color.
function argbAHex(n) {
  if (!Number.isInteger(n) || n < 0 || n > 0xFFFFFFFF) return null;
  return '#' + (n & 0xFFFFFF).toString(16).padStart(6, '0');
}

// Une los fragmentos de un texto de YouTube ({ runs: [{ text } | { emoji }] } o { simpleText }).
function textoDe(t, max = MAX_TEXTO) {
  if (!t || typeof t !== 'object') return '';
  if (typeof t.simpleText === 'string') return t.simpleText.slice(0, max);
  if (!Array.isArray(t.runs)) return '';
  let s = '';
  for (const r of t.runs) {
    if (!r || typeof r !== 'object') continue;
    if (typeof r.text === 'string') s += r.text;
    else if (r.emoji) s += (Array.isArray(r.emoji.shortcuts) && typeof r.emoji.shortcuts[0] === 'string' && r.emoji.shortcuts[0]) || (typeof r.emoji.emojiId === 'string' ? r.emoji.emojiId : '');
    if (s.length >= max) break;
  }
  return s.slice(0, max);
}

// Colores propios que YouTube informa para un pago; null si no vienen todos.
function coloresDe(fondo, texto, fondoCuerpo, textoCuerpo) {
  const cabecera = argbAHex(fondo);
  const textoCab = argbAHex(texto);
  if (cabecera === null || textoCab === null) return null;
  return { cabecera, textoCabecera: textoCab, cuerpo: argbAHex(fondoCuerpo), textoCuerpo: argbAHex(textoCuerpo) };
}

function baseDe(r, tipo) {
  const id = typeof r.id === 'string' && r.id && r.id.length <= MAX_ID ? r.id : null;
  const ts = Number(r.timestampUsec) / 1000; // microsegundos -> milisegundos
  if (id === null || !Number.isFinite(ts)) return null;
  return {
    id,
    tipo,
    ts,
    autor: corto(r.authorName && r.authorName.simpleText, MAX_AUTOR),
    autorId: corto(r.authorExternalChannelId, MAX_ID),
    texto: '',
    importeTexto: '',
    moneda: '',
    importeMicros: null, // InnerTube no lo informa
    tier: null,          // InnerTube informa colores, no niveles
    colores: null,
    detalle: '',
  };
}

// Un elemento del chat (`addChatItemAction.item`) -> pago normalizado, o null si no es un
// mensaje destacado. Mismo formato que produce la fuente de la API oficial.
function normalizarItem(item) {
  if (!item || typeof item !== 'object') return null;

  const sc = item.liveChatPaidMessageRenderer;
  if (sc) {
    const p = baseDe(sc, 'superchat');
    if (!p) return null;
    p.importeTexto = corto(sc.purchaseAmountText && sc.purchaseAmountText.simpleText, 40).replace(/\u00a0/g, ' ');
    p.texto = textoDe(sc.message);
    p.colores = coloresDe(sc.headerBackgroundColor, sc.headerTextColor, sc.bodyBackgroundColor, sc.bodyTextColor);
    return p;
  }

  const st = item.liveChatPaidStickerRenderer;
  if (st) {
    const p = baseDe(st, 'supersticker');
    if (!p) return null;
    p.importeTexto = corto(st.purchaseAmountText && st.purchaseAmountText.simpleText, 40).replace(/\u00a0/g, ' ');
    const etiqueta = st.sticker && st.sticker.accessibility && st.sticker.accessibility.accessibilityData && st.sticker.accessibility.accessibilityData.label;
    p.texto = corto(etiqueta, MAX_TEXTO);
    p.colores = coloresDe(st.moneyChipBackgroundColor, st.moneyChipTextColor, st.backgroundColor, null);
    return p;
  }

  const mem = item.liveChatMembershipItemRenderer;
  if (mem) {
    const p = baseDe(mem, 'membresia');
    if (!p) return null;
    p.detalle = textoDe(mem.headerSubtext, 120) || textoDe(mem.headerPrimaryText, 120) || 'Nuevo miembro';
    p.texto = textoDe(mem.message);
    return p;
  }
  return null;
}

// ---------- Respuesta del chat ----------

// Interpreta una respuesta de get_live_chat. Devuelve
// { pagos, mensajes, siguiente, tipo, esperaMs, vencido }.
function interpretarRespuesta(datos) {
  const cont = datos && datos.continuationContents && datos.continuationContents.liveChatContinuation;
  if (!cont || typeof cont !== 'object') throw new ErrorYouTube('formato', 'La respuesta del chat no tiene la forma esperada.');
  const acciones = Array.isArray(cont.actions) ? cont.actions : [];
  const pagos = [];
  const vistos = new Set();
  let mensajes = 0;
  const contados = new Set();
  const tipos = {};
  const tiposNoReconocidos = {};
  const borrados = [];
  const borradosVistos = new Set();
  const muestras = [];
  const muestrasVistas = new Set();

  const guardarMuestra = (tipoMuestra, valor) => {
    if (muestrasVistas.has(tipoMuestra)) return;
    muestrasVistas.add(tipoMuestra);
    muestras.push({ tipo: tipoMuestra, esquema: esquema(valor) });
  };

  const guardarBorrado = (tipoBorrado, datos) => {
    const id = idDeBorrado(datos);
    const ts = tsDeBorrado(datos);
    const clave = tipoBorrado + '|' + (id || '') + '|' + (ts === null ? '' : ts);
    if (id && borradosVistos.has(clave)) return;
    if (id) borradosVistos.add(clave);
    borrados.push({ tipo: tipoBorrado, id, ts });
  };

  for (const a of acciones) {
    if (!a || typeof a !== 'object') {
      contar(tipos, 'accion_invalida');
      contar(tiposNoReconocidos, 'accion_invalida');
      continue;
    }
    for (const clave of Object.keys(a)) {
      if (clave === 'addChatItemAction') {
        const item = a.addChatItemAction && a.addChatItemAction.item;
        if (!item || typeof item !== 'object') {
          contar(tipos, 'item_invalido');
          contar(tiposNoReconocidos, 'item_invalido');
          continue;
        }
        for (const renderer of Object.keys(item)) {
          const datos = item[renderer];
          contar(tipos, renderer);
          if (esBorrado(renderer)) guardarBorrado(renderer, datos);
          else if (!RENDERERS_CONOCIDOS.has(renderer)) contar(tiposNoReconocidos, renderer);
          guardarMuestra(renderer, datos);
        }
        const comun = item.liveChatTextMessageRenderer;
        if (comun && typeof comun.id === 'string' && !contados.has(comun.id)) { contados.add(comun.id); mensajes++; }
        const pago = normalizarItem(item);
        if (pago && !vistos.has(pago.id)) {
          vistos.add(pago.id);
          pagos.push(pago);
          if (!contados.has(pago.id)) { contados.add(pago.id); mensajes++; }
        }
      } else if (esBorrado(clave)) {
        contar(tipos, clave);
        guardarBorrado(clave, a[clave]);
        guardarMuestra(clave, a[clave]);
      } else {
        contar(tipos, clave);
        contar(tiposNoReconocidos, clave);
        guardarMuestra(clave, a[clave]);
      }
    }
  }
  const conts = Array.isArray(cont.continuations) ? cont.continuations : [];
  const primero = conts[0] && typeof conts[0] === 'object' ? conts[0] : null;
  const tipo = primero ? Object.keys(primero).find((k) => /ContinuationData$/.test(k)) || null : null;
  const datosSig = tipo ? primero[tipo] : null;
  const siguiente = datosSig && typeof datosSig.continuation === 'string' && datosSig.continuation ? datosSig.continuation : null;
  const esperaMs = datosSig && Number.isFinite(datosSig.timeoutMs) && datosSig.timeoutMs > 0 ? datosSig.timeoutMs : 0;
  return {
    pagos,
    mensajes,
    siguiente,
    tipo,
    esperaMs,
    vencido: tipo === 'reloadContinuationData',
    tipos,
    tiposNoReconocidos,
    borrados,
    muestras,
  };
}

function sumarConteos(destino, origen) {
  for (const [clave, valor] of Object.entries(origen || {})) {
    if (Number.isFinite(valor) && valor > 0) destino[clave] = (destino[clave] || 0) + valor;
  }
  return destino;
}

function combinarMuestras(primero, segundo) {
  const vistos = new Set(primero.map((m) => m.tipo));
  return primero.concat(segundo.filter((m) => !vistos.has(m.tipo)));
}

function combinarBorrados(primero, segundo) {
  const vistos = new Set(
    primero.filter((b) => b.id).map((b) => b.tipo + '|' + b.id + '|' + (b.ts === null ? '' : b.ts))
  );
  const salida = primero.slice();
  for (const b of segundo) {
    const clave = b.tipo + '|' + (b.id || '') + '|' + (b.ts === null ? '' : b.ts);
    if (b.id && vistos.has(clave)) continue;
    if (b.id) vistos.add(clave);
    salida.push(b);
  }
  return salida;
}

function clasificarHttp(http) {
  if (http === 429) return new ErrorYouTube('limite', 'YouTube pide espaciar más las consultas.', { http });
  if (http >= 500) return new ErrorYouTube('servidor', 'YouTube tuvo un error interno (HTTP ' + http + ').', { http });
  if (http === 400 || http === 404) return new ErrorYouTube('token', 'YouTube rechazó el cursor de lectura (HTTP ' + http + ').', { http });
  return new ErrorYouTube('otro', 'YouTube respondió un error (HTTP ' + http + ').', { http });
}

// pedir: función de red (por defecto fetch); pausaMs: espera mínima entre pedidos a YouTube.
function crearClienteInnerTube({ pedir = (...a) => fetch(...a), pausaMs = 1000 } = {}) {
  const esperarTurno = crearEsperaTurno(pausaMs);
  let base = null; // { clave, contexto, desdeMs }

  async function ir(url, opciones) {
    await esperarTurno();
    let r;
    try {
      r = await pedir(url, { ...opciones, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (e) {
      const tiempo = e && (e.name === 'TimeoutError' || e.name === 'AbortError');
      throw new ErrorYouTube('red', tiempo ? 'Se agotó el tiempo esperando a YouTube.' : 'No se pudo contactar a YouTube.');
    }
    if (r.status >= 300 && r.status < 400) {
      if (r.body) await r.body.cancel().catch(() => {});
      throw new ErrorYouTube('otro', 'YouTube redirigió el pedido (¿página de consentimiento?).', { http: r.status });
    }
    const texto = await leerLimitado(r, TAMANO_MAX).catch(() => null);
    if (!r.ok) throw clasificarHttp(r.status);
    if (texto === null) throw new ErrorYouTube('formato', 'La respuesta de YouTube es demasiado grande.');
    return texto;
  }

  async function cargarPagina(videoId) {
    const html = await ir(ORIGEN_PAGINA + '?v=' + encodeURIComponent(videoId), {
      headers: { 'User-Agent': AGENTE, 'Accept-Language': 'es-AR,es;q=0.9', Accept: 'text/html' },
    });
    const cfg = leerConfiguracion(html);
    if (!cfg.clave || !cfg.contexto) throw new ErrorYouTube('formato', 'La página de YouTube no tiene la configuración esperada.');
    base = { clave: cfg.clave, contexto: cfg.contexto, desdeMs: Date.now() };
    return cfg;
  }

  async function consultar(token) {
    const texto = await ir(ORIGEN_CHAT + '?key=' + encodeURIComponent(base.clave), {
      method: 'POST',
      headers: { 'User-Agent': AGENTE, 'Content-Type': 'application/json' },
      body: JSON.stringify({ context: base.contexto, continuation: token }),
    });
    let datos;
    try { datos = JSON.parse(texto); } catch { throw new ErrorYouTube('formato', 'La respuesta del chat no es JSON válido.'); }
    return interpretarRespuesta(datos);
  }

  // Abre un directo: devuelve el primer cursor ({ token }). Pide la página del video.
  async function iniciar(videoId) {
    if (!VIDEO_RE.test(videoId || '')) throw new ErrorYouTube('otro', 'Identificador de video inválido.');
    const cfg = await cargarPagina(videoId);
    if (!cfg.continuation) throw new ErrorYouTube('sin_chat', 'El video no tiene un chat en vivo activo (¿terminó el directo?).');
    return { token: cfg.continuation };
  }

  // Una lectura. Si el token venció (YouTube pide recargar) se consulta de inmediato con el
  // token nuevo, que es lo que recupera el historial reciente. Devuelve
  // { pagos, mensajes, siguiente, fin, esperaMs, vencido }. `vencido` indica que hubo que
  // reconectar; `fin`, que ya no hay cursor siguiente.
  async function leer({ videoId, token }) {
    if (!VIDEO_RE.test(videoId || '')) throw new ErrorYouTube('otro', 'Identificador de video inválido.');
    if (!token || typeof token !== 'string') throw new ErrorYouTube('token', 'Falta el cursor de lectura.');
    if (!base || Date.now() - base.desdeMs > VIGENCIA_BASE_MS) await cargarPagina(videoId);

    let r = await consultar(token);
    let vencido = false;
    let resultado = r;
    if (r.vencido) {
      vencido = true;
      if (!r.siguiente) throw new ErrorYouTube('token', 'YouTube pidió recargar pero no entregó un cursor nuevo.');
      const antes = r;
      r = await consultar(r.siguiente);
      if (r.vencido) throw new ErrorYouTube('token', 'El cursor de lectura sigue sin servir tras recargar.');
      const ids = new Set(antes.pagos.map((p) => p.id));
      resultado = {
        pagos: antes.pagos.concat(r.pagos.filter((p) => !ids.has(p.id))),
        mensajes: antes.mensajes + r.mensajes,
        siguiente: r.siguiente,
        esperaMs: r.esperaMs,
        tipos: sumarConteos({ ...antes.tipos }, r.tipos),
        tiposNoReconocidos: sumarConteos({ ...antes.tiposNoReconocidos }, r.tiposNoReconocidos),
        borrados: combinarBorrados(antes.borrados, r.borrados),
        muestras: combinarMuestras(antes.muestras, r.muestras),
      };
    }
    // Sin cursor siguiente no se puede seguir leyendo (lo más probable: terminó el directo).
    // Se devuelve igual lo que llegó en esta consulta para no perder los últimos mensajes.
    return {
      pagos: resultado.pagos,
      mensajes: resultado.mensajes,
      siguiente: resultado.siguiente,
      fin: !resultado.siguiente,
      esperaMs: resultado.esperaMs,
      vencido,
      tipos: resultado.tipos,
      tiposNoReconocidos: resultado.tiposNoReconocidos,
      borrados: resultado.borrados,
      muestras: resultado.muestras,
    };
  }

  return { iniciar, leer };
}

module.exports = { crearClienteInnerTube, normalizarItem, interpretarRespuesta, extraerObjetoJSON, leerConfiguracion, argbAHex, VIDEO_RE };
