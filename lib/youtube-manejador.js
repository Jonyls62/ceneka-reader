'use strict';
// Intermediario de YouTube: lo usan la función de Vercel (api/youtube.js) y el servidor
// local. Lee la clave YT_API_KEY del entorno (nunca llega al navegador) y delega en el
// selector (youtube-fuente.js) la elección entre la API oficial e InnerTube.
//
//   GET /api/youtube?v=VIDEO_ID[&c=CURSOR]
//   200 { pagos, mensajes, cursor, metodo, esperaMs, fin, aviso }
//   error { error, codigo }  (codigo: ver youtube-errores.js)

const { claveValida, json } = require('./comun.js');
const { ErrorYouTube } = require('./youtube-errores.js');
const { crearClienteApi } = require('./youtube-api.js');
const { crearClienteInnerTube, VIDEO_RE } = require('./youtube-innertube.js');
const { leerYouTube, codificarCursor, decodificarCursor } = require('./youtube-fuente.js');

const STATUS = { limite: 429, sin_chat: 404 }; // el resto de los errores de YouTube: 502

// Se crean una vez por instancia: InnerTube recuerda su configuración y la pausa entre pedidos.
let innertubeCompartido = null;
let apiCompartida = null; // { clave, cliente }

function clientes(env) {
  if (!innertubeCompartido) innertubeCompartido = crearClienteInnerTube();
  const clave = env.YT_API_KEY ? String(env.YT_API_KEY).trim() : '';
  let api = null;
  if (clave) {
    if (!apiCompartida || apiCompartida.clave !== clave) apiCompartida = { clave, cliente: crearClienteApi({ clave }) };
    api = apiCompartida.cliente;
  }
  return { api, innertube: innertubeCompartido };
}

// Recibe { query, headers } y devuelve { status, headers, body }. `deps` solo se usa en pruebas.
async function manejar({ query = {}, headers = {} }, deps = {}) {
  if (!claveValida(headers['x-reader-key'])) return json(401, { error: 'Clave inválida o ausente.' });

  const videoId = String(query.v || '');
  if (!VIDEO_RE.test(videoId)) return json(400, { error: 'Parámetro v inválido (el id de 11 caracteres del video).' });

  const { api, innertube } = deps.api !== undefined || deps.innertube ? deps : clientes(process.env);
  const cursor = decodificarCursor(query.c, videoId); // un cursor inválido se ignora: se empieza de nuevo

  try {
    const r = await leerYouTube({ videoId, cursor, api: api || null, innertube, ahora: deps.ahora });
    return json(200, {
      pagos: r.pagos,
      mensajes: r.mensajes,
      cursor: r.cursor ? codificarCursor(r.cursor) : null,
      metodo: r.metodo,
      esperaMs: r.esperaMs,
      fin: r.fin,
      aviso: r.aviso,
    });
  } catch (e) {
    // `http` y `razon` son el estado y el motivo cortos que informó YouTube (sin URLs ni claves):
    // sirven para distinguir, por ejemplo, un 403 de un 429 detrás de un mismo código `limite`.
    if (e instanceof ErrorYouTube) return json(STATUS[e.codigo] || 502, { error: e.message, codigo: e.codigo, http: e.http, razon: e.razon });
    return json(500, { error: 'Error interno al consultar YouTube.', codigo: 'otro' });
  }
}

module.exports = { manejar };
