'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { manejar, TAMANO_MAX } = require('../lib/ceneka.js');

// Ejecuta f con un fetch falso y lo restaura al terminar.
async function conFetch(falso, f) {
  const original = globalThis.fetch;
  globalThis.fetch = falso;
  try {
    return await f();
  } finally {
    globalThis.fetch = original;
  }
}
const respuestaJSON = (objeto, status = 200) =>
  new Response(JSON.stringify(objeto), { status, headers: { 'content-type': 'application/json' } });

// Respuesta con la forma real de Ceneka, datos inventados.
const donacion = (id, extra = {}) => ({
  id, monto: '0.1', fecha: 'Hace 5 minutos', nombre: 'Usuario_' + id, mensaje: 'hola ' + id, valor: '160.80', privado: 0, ...extra,
});

test('rechaza un perfil con caracteres inválidos', async () => {
  const r = await manejar({ query: { u: 'a/b?x=1' }, headers: {} });
  assert.equal(r.status, 400);
});

test('rechaza p y limit fuera de rango', async () => {
  assert.equal((await manejar({ query: { u: 'abc', p: '0' }, headers: {} })).status, 400);
  assert.equal((await manejar({ query: { u: 'abc', p: '1.5' }, headers: {} })).status, 400);
  assert.equal((await manejar({ query: { u: 'abc', limit: '9999' }, headers: {} })).status, 400);
});

test('exige la clave si CENEKA_READER_KEY está definida', async () => {
  process.env.CENEKA_READER_KEY = 'secreta';
  try {
    assert.equal((await manejar({ query: { u: 'abc' }, headers: {} })).status, 401);
    assert.equal((await manejar({ query: { u: 'abc' }, headers: { 'x-reader-key': 'otra' } })).status, 401);
  } finally {
    delete process.env.CENEKA_READER_KEY;
  }
});

test('consulta siempre al host fijo, sin el parámetro format, y devuelve JSON', async () => {
  let pedida;
  await conFetch(async (url) => { pedida = new URL(url); return respuestaJSON([donacion(1)]); }, async () => {
    const r = await manejar({ query: { u: 'Perfil_1', p: '2', limit: '10' }, headers: {} });
    assert.equal(r.status, 200);
    assert.match(r.headers['Content-Type'], /application\/json/);
    assert.equal(pedida.origin, 'https://ceneka.net');
    assert.equal(pedida.pathname, '/mp/apis/listarDonaciones.php');
    assert.equal(pedida.searchParams.get('u'), 'Perfil_1');
assert.equal(pedida.searchParams.get('p'), '1', 'nuestra página 2 es la p=1 de Ceneka (empieza en 0)');    assert.equal(pedida.searchParams.get('limit'), '10');
    assert.equal(pedida.searchParams.has('format'), false);
    assert.equal(pedida.searchParams.has('type'), false);
    assert.deepEqual(JSON.parse(r.body), [{
      id: 1, importeNum: 160.8, monto: 0.1, antiguedad: 'Hace 5 minutos', remitente: 'Usuario_1', contenido: 'hola 1', privado: false,
    }]);
  });
});

test('privacidad: el texto de un mensaje privado y los campos desconocidos no salen del intermediario', async () => {
  await conFetch(async () => respuestaJSON([
    donacion(1, { privado: 1, mensaje: 'texto-secreto-xyz', email: 'dato-interno@example.com', token: 'abc' }),
    donacion(2, { privado: undefined, mensaje: 'sin-campo-secreto' }),
    donacion(3),
  ]), async () => {
    const r = await manejar({ query: { u: 'abc' }, headers: {} });
    assert.equal(r.status, 200);
    for (const prohibido of ['texto-secreto-xyz', 'dato-interno', 'token', 'sin-campo-secreto']) {
      assert.equal(r.body.includes(prohibido), false, prohibido);
    }
    const lista = JSON.parse(r.body);
    assert.equal(lista.length, 3);
    assert.equal(lista[0].privado, true);
    assert.equal(lista[2].contenido, 'hola 3');
  });
});

test('una lista vacía es válida (fin del historial)', async () => {
  await conFetch(async () => respuestaJSON([]), async () => {
    const r = await manejar({ query: { u: 'abc' }, headers: {} });
    assert.equal(r.status, 200);
    assert.equal(r.body, '[]');
  });
});

test('si Ceneka responde error, devuelve 502 con el estado', async () => {
  await conFetch(async () => new Response('x', { status: 403 }), async () => {
    const r = await manejar({ query: { u: 'abc' }, headers: {} });
    assert.equal(r.status, 502);
    assert.equal(JSON.parse(r.body).estadoCeneka, 403);
  });
});

test('si falla la red, devuelve 502 sin romper', async () => {
  await conFetch(async () => { throw new TypeError('fetch failed'); }, async () => {
    const r = await manejar({ query: { u: 'abc' }, headers: {} });
    assert.equal(r.status, 502);
  });
});

test('si Ceneka devuelve algo que no es JSON (por ejemplo HTML), avisa', async () => {
  await conFetch(async () => new Response('<html>Just a moment...</html>', { status: 200 }), async () => {
    const r = await manejar({ query: { u: 'abc' }, headers: {} });
    assert.equal(r.status, 502);
    assert.match(JSON.parse(r.body).error, /no devolvió JSON/);
  });
});

test('si el JSON no tiene la forma esperada, avisa en lugar de dar una lista vacía', async () => {
  await conFetch(async () => respuestaJSON({ error: 'algo' }), async () => {
    assert.equal((await manejar({ query: { u: 'abc' }, headers: {} })).status, 502);
  });
  await conFetch(async () => respuestaJSON([{ otra: 'estructura' }, { sin: 'id' }]), async () => {
    const r = await manejar({ query: { u: 'abc' }, headers: {} });
    assert.equal(r.status, 502);
    assert.match(JSON.parse(r.body).error, /formato inesperado/);
  });
});

test('corta la lectura cuando la respuesta supera el máximo, sin leerla entera', async () => {
  let bytesEntregados = 0;
  const trozo = new Uint8Array(100_000).fill(97);
  const flujo = new ReadableStream({
    pull(controlador) {
      bytesEntregados += trozo.byteLength;
      controlador.enqueue(trozo);
      if (bytesEntregados > TAMANO_MAX * 20) controlador.close(); // por si no se corta nunca
    },
  });
  await conFetch(async () => new Response(flujo, { status: 200 }), async () => {
    const r = await manejar({ query: { u: 'abc' }, headers: {} });
    assert.equal(r.status, 502);
    assert.match(JSON.parse(r.body).error, /demasiado grande/);
    assert.ok(bytesEntregados < TAMANO_MAX * 2, 'dejó de leer poco después del límite');
  });
});

test('rechaza de entrada si Content-Length declara más del máximo', async () => {
  await conFetch(
    async () => new Response('[]', { status: 200, headers: { 'content-length': String(TAMANO_MAX + 1) } }),
    async () => {
      const r = await manejar({ query: { u: 'abc' }, headers: {} });
      assert.equal(r.status, 502);
      assert.match(JSON.parse(r.body).error, /demasiado grande/);
    }
  );
});

test('lee bien texto con caracteres multibyte repartidos en trozos', async () => {
  const bytes = new TextEncoder().encode(JSON.stringify([donacion(1, { nombre: 'Ñandú', mensaje: 'canción 🕷️ ñandú' })]));
  const flujo = new ReadableStream({
    start(c) {
      for (const b of bytes) c.enqueue(new Uint8Array([b])); // un byte por trozo
      c.close();
    },
  });
  await conFetch(async () => new Response(flujo, { status: 200 }), async () => {
    const r = await manejar({ query: { u: 'abc' }, headers: {} });
    assert.equal(r.status, 200);
    const [d] = JSON.parse(r.body);
    assert.equal(d.remitente, 'Ñandú');
    assert.equal(d.contenido, 'canción 🕷️ ñandú');
  });
});

test('la primera página (p=1) se pide a Ceneka como p=0: su paginación empieza en 0', async () => {
  let pedida;

  await conFetch(async (url) => {
    pedida = new URL(url);
    return respuestaJSON([donacion(1)]);
  }, async () => {
    const r = await manejar({
      query: { u: 'Perfil_1', p: '1', limit: '10' },
      headers: {},
    });

    assert.equal(r.status, 200);
    assert.equal(
      pedida.searchParams.get('p'),
      '0',
      'nuestra página 1 debe ser la p=0 de Ceneka'
    );
  });
});
