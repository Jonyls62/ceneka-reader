'use strict';
// Lógica compartida: la usan tanto la función de Vercel (api/ceneka.js)
// como el servidor local (server.js). No tiene dependencias.

const crypto = require('node:crypto');

const ORIGEN = 'https://ceneka.net/mp/apis/listarDonaciones.php'; // host fijo
const PAUSA_MINIMA_MS = 1000; // pausa mínima entre pedidos a Ceneka
const TIMEOUT_MS = 8000;
const LIMIT_MAX = 50; // tope prudente: el máximo real de Ceneka no está verificado
const PAGINA_MAX = 200;
const TAMANO_MAX = 2_000_000; // bytes de HTML aceptados
const PERFIL_RE = /^[A-Za-z0-9_.-]{1,50}$/;

let ultimoPedido = 0;
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

// Serializa los pedidos con una pausa mínima (por instancia).
async function esperarTurno() {
  const espera = Math.max(0, ultimoPedido + PAUSA_MINIMA_MS - Date.now());
  ultimoPedido = Date.now() + espera;
  if (espera) await dormir(espera);
}

// Si existe la variable CENEKA_READER_KEY, se exige el encabezado x-reader-key.
function claveValida(recibida) {
  const esperada = process.env.CENEKA_READER_KEY;
  if (!esperada) return true;
  const a = Buffer.from(String(recibida || ''));
  const b = Buffer.from(esperada);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function entero(valor, defecto, min, max) {
  if (valor === undefined || valor === '') return defecto;
  const n = Number(valor);
  if (!Number.isInteger(n) || n < min || n > max) return null;
  return n;
}

function json(status, objeto) {
  return {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
    body: JSON.stringify(objeto),
  };
}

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

  const url =
    ORIGEN +
    '?' +
    new URLSearchParams({ u, p: String(p), limit: String(limit), format: 'html', type: 'card' });

  await esperarTurno();

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(url, {
      headers: { 'User-Agent': 'CenekaReader/0.1 (lector personal)', Accept: 'text/html' },
      signal: ctrl.signal,
      redirect: 'error',
    });
    if (!r.ok) {
      return json(502, { error: 'Ceneka respondió con un error.', estadoCeneka: r.status });
    }
    const html = await r.text();
    if (html.length > TAMANO_MAX) {
      return json(502, { error: 'La respuesta de Ceneka es demasiado grande.' });
    }
    return {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
      body: html,
    };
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

module.exports = { manejar, PERFIL_RE, LIMIT_MAX, PAGINA_MAX };
