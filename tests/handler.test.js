'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { manejar } = require('../lib/ceneka.js');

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

test('consulta siempre al host fijo de Ceneka con los parámetros esperados', async () => {
  const original = globalThis.fetch;
  let pedida;
  globalThis.fetch = async (url) => {
    pedida = new URL(url);
    return new Response('<div class="border-b">ok</div>', { status: 200 });
  };
  try {
    const r = await manejar({ query: { u: 'Perfil_1', p: '2', limit: '10' }, headers: {} });
    assert.equal(r.status, 200);
    assert.equal(pedida.origin, 'https://ceneka.net');
    assert.equal(pedida.pathname, '/mp/apis/listarDonaciones.php');
    assert.equal(pedida.searchParams.get('u'), 'Perfil_1');
    assert.equal(pedida.searchParams.get('p'), '2');
    assert.equal(pedida.searchParams.get('limit'), '10');
    assert.equal(pedida.searchParams.get('format'), 'html');
    assert.equal(pedida.searchParams.get('type'), 'card');
  } finally {
    globalThis.fetch = original;
  }
});

test('si Ceneka responde error, devuelve 502 con el estado', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response('x', { status: 403 });
  try {
    const r = await manejar({ query: { u: 'abc' }, headers: {} });
    assert.equal(r.status, 502);
    assert.equal(JSON.parse(r.body).estadoCeneka, 403);
  } finally {
    globalThis.fetch = original;
  }
});

test('si falla la red, devuelve 502 sin romper', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => { throw new TypeError('fetch failed'); };
  try {
    const r = await manejar({ query: { u: 'abc' }, headers: {} });
    assert.equal(r.status, 502);
  } finally {
    globalThis.fetch = original;
  }
});
