'use strict';
// Piezas compartidas por los intermediarios (Ceneka, YouTube...). Sin dependencias.
// Cada intermediario valida y limita lo suyo; acá va lo que no depende de la fuente.

const crypto = require('node:crypto');

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

// Crea una espera con pausa mínima entre pedidos. Cada fuente tiene la suya,
// porque son servidores distintos. Es por instancia: en un servidor local alcanza;
// en Vercel, instancias distintas no comparten este contador.
function crearEsperaTurno(pausaMs) {
  let ultimoPedido = 0;
  return async function esperarTurno() {
    const espera = Math.max(0, ultimoPedido + pausaMs - Date.now());
    ultimoPedido = Date.now() + espera;
    if (espera) await dormir(espera);
  };
}

// Si existe la variable CENEKA_READER_KEY, se exige el encabezado x-reader-key.
// La clave protege a todos los intermediarios por igual.
function claveValida(recibida) {
  const esperada = process.env.CENEKA_READER_KEY;
  if (!esperada) return true;
  const a = Buffer.from(String(recibida || ''));
  const b = Buffer.from(esperada);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Entero dentro de [min, max]; `defecto` si falta; null si es inválido.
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
      'X-Content-Type-Options': 'nosniff',
    },
    body: JSON.stringify(objeto),
  };
}

// Lee el cuerpo mientras llega y corta en cuanto supera el máximo de bytes,
// en lugar de descargarlo entero para recién después medirlo.
// Devuelve null si se excede el límite.
async function leerLimitado(respuesta, max) {
  const declarado = Number(respuesta.headers.get('content-length'));
  if (Number.isFinite(declarado) && declarado > max) {
    if (respuesta.body) await respuesta.body.cancel().catch(() => {});
    return null;
  }
  if (!respuesta.body) {
    const t = await respuesta.text();
    return Buffer.byteLength(t) > max ? null : t;
  }
  const lector = respuesta.body.getReader();
  const decodificador = new TextDecoder('utf-8');
  let total = 0;
  let texto = '';
  for (;;) {
    const { done, value } = await lector.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await lector.cancel().catch(() => {});
      return null;
    }
    texto += decodificador.decode(value, { stream: true });
  }
  return texto + decodificador.decode();
}

// Cuenta una clave en un objeto de conteos (tipos de mensaje, por ejemplo).
function contar(objeto, clave) {
  const k = typeof clave === 'string' && clave ? clave : 'sin_tipo';
  objeto[k] = (Object.prototype.hasOwnProperty.call(objeto, k) ? objeto[k] : 0) + 1;
}

// Esquema de una respuesta para las muestras de formato: conserva nombres de campos,
// números y booleanos; reemplaza cualquier texto por '<texto>'. No guarda autores,
// textos ni identificadores. Las listas se muestran con un solo elemento.
function esquema(valor, profundidad = 0) {
  if (profundidad > 6) return null;
  if (Array.isArray(valor)) return valor.length ? [esquema(valor[0], profundidad + 1)] : [];
  if (valor && typeof valor === 'object') {
    const salida = {};
    for (const k of Object.keys(valor)) salida[k] = esquema(valor[k], profundidad + 1);
    return salida;
  }
  if (typeof valor === 'string') return '<texto>';
  if (typeof valor === 'number' || typeof valor === 'boolean') return valor;
  return null;
}

// Adapta un manejador ({ query, headers }) -> { status, headers, body } a una
// función de Vercel. Así cada archivo de api/ queda en una línea.
function adaptarAVercel(manejar) {
  return async (req, res) => {
    if (req.method !== 'GET') {
      res.statusCode = 405;
      res.setHeader('Allow', 'GET');
      res.end();
      return;
    }
    const r = await manejar({ query: req.query || {}, headers: req.headers });
    res.statusCode = r.status;
    for (const [k, v] of Object.entries(r.headers)) res.setHeader(k, v);
    res.end(r.body);
  };
}

module.exports = { crearEsperaTurno, claveValida, entero, json, leerLimitado, contar, esquema, adaptarAVercel };
