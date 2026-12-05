'use strict';
// Lógica compartida: la usan tanto la función de Vercel (api/ceneka.js)
// como el servidor local (servidor-local.js). No tiene dependencias.

const { leerDonaciones } = require('../public/parser.js');
const { crearEsperaTurno, claveValida, entero, json, leerLimitado } = require('./comun.js');

const ORIGEN = 'https://ceneka.net/mp/apis/listarDonaciones.php'; // host fijo
const TIMEOUT_MS = 8000;
const LIMIT_MAX = 50;
const PAGINA_MAX = 200;
const TAMANO_MAX = 2_000_000; // bytes de respuesta aceptados
const PERFIL_RE = /^[A-Za-z0-9_.-]{1,50}$/;

// Pausa mínima de 1 segundo entre pedidos a Ceneka (por instancia).
const esperarTurno = crearEsperaTurno(1000);

// Recibe { query, headers } y devuelve { status, headers, body }.
async function manejar({ query = {}, headers = {} }) {
  if (!claveValida(headers['x-reader-key'])) {
    return json(401, { error: 'Clave inválida o ausente.' });
  }

  const u = String(query.u || '');
  if (!PERFIL_RE.test(u)) {
    return json(400, { error: 'Parámetro u inválido (letras, números, _ . - hasta 50).' });
  }
  const p = entero(query.p, 1, 1, PAGINA_MAX);
  if (p === null) return json(400, { error: 'Parámetro p inválido (1 a ' + PAGINA_MAX + ').' });
  const limit = entero(query.limit, 4, 1, LIMIT_MAX);
  if (limit === null) return json(400, { error: 'Parámetro limit inválido (1 a ' + LIMIT_MAX + ').' });

  // Sin el parámetro "format", el endpoint de Ceneka responde JSON.
  // Ojo: la paginación de Ceneka cuenta desde 0 (p=0 es lo más nuevo; con p=1 se saltea
  // la primera página entera). Hacia afuera mantenemos páginas desde 1 y traducimos acá.
  const url = ORIGEN + '?' + new URLSearchParams({ u, p: String(p - 1), limit: String(limit) });

  await esperarTurno();

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(url, {
      headers: { 'User-Agent': 'CenekaReader/0.3 (lector personal)', Accept: 'application/json' },
      signal: ctrl.signal,
      redirect: 'error',
    });
    if (!r.ok) {
      return json(502, { error: 'Ceneka respondió con un error.', estadoCeneka: r.status });
    }
    const crudo = await leerLimitado(r, TAMANO_MAX);
    if (crudo === null) {
      return json(502, { error: 'La respuesta de Ceneka es demasiado grande.' });
    }
    let datos;
    try {
      datos = JSON.parse(crudo);
    } catch {
      return json(502, { error: 'Ceneka no devolvió JSON válido (¿cambió la API?).' });
    }
    // Se reenvían solo los campos conocidos y ya saneados (por ejemplo, sin el
    // texto de los mensajes privados): el resto de lo que mande Ceneka no sale de acá.
    const lista = leerDonaciones(datos);
    if (lista === null || (datos.length > 0 && lista.length === 0)) {
      return json(502, { error: 'Ceneka devolvió un formato inesperado (¿cambió la API?).' });
    }
    return json(200, lista);
  } catch (e) {
    if (e && e.name === 'AbortError') {
      return json(504, { error: 'Ceneka tardó demasiado en responder.' });
    }
    return json(502, {
      error: 'No se pudo consultar a Ceneka.',
      detalle: (e && e.cause && e.cause.code) || (e && e.name) || 'desconocido',
    });
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { manejar, leerLimitado, PERFIL_RE, LIMIT_MAX, PAGINA_MAX, TAMANO_MAX };
