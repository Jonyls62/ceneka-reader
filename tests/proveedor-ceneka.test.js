'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { crearProveedor, ErrorProveedor, LIMITE, PAGINAS_MAX } = require('../public/proveedor-ceneka.js');

// El índice 0 es la donación más reciente; un id mayor es más nuevo.
const msg = (i, extra = {}) => ({
  id: 1_000_000 - i, importeNum: 100, monto: 0.1, antiguedad: 'Hace ' + (i + 1) + ' minutos',
  remitente: 'U' + i, contenido: 'texto ' + i, privado: false, ...extra,
});
const lista = (n, desde = 0) => Array.from({ length: n }, (_, i) => msg(desde + i));

// Red falsa: sirve páginas de una lista, como el intermediario (páginas desde 1).
function red(mensajes, { tope = Infinity } = {}) {
  const f = { pedidos: [], cabeceras: [], mensajes };
  f.pedir = async (url, opciones) => {
    const u = new URL(url, 'http://x');
    const p = Number(u.searchParams.get('p'));
    const limit = Math.min(Number(u.searchParams.get('limit')), tope);
    f.pedidos.push({ u: u.searchParams.get('u'), p, limit: Number(u.searchParams.get('limit')) });
    f.cabeceras.push(opciones.headers);
    const trozo = f.mensajes.slice((p - 1) * limit, p * limit);
    return { ok: true, status: 200, json: async () => trozo };
  };
  return f;
}
const proveedor = (f, opciones = {}) => crearProveedor({ pedir: f.pedir, ...opciones });
const ids = (r) => r.nuevos.map((d) => d.id);

test('primera carga: baja todas las páginas, pide páginas de 50 y cuenta los pedidos', async () => {
  const f = red(lista(120));
  const r = await proveedor(f).sincronizar({ perfil: 'perfil', conocidos: new Set(), esPrimera: true });
  assert.equal(r.nuevos.length, 120);
  assert.deepEqual(f.pedidos.map((x) => x.p), [1, 2, 3, 4]);
  assert.equal(f.pedidos[0].limit, LIMITE);
  assert.equal(r.peticiones, 4);
  assert.equal(r.aviso, '');
});

test('una primera página corta fija el tamaño de las siguientes', async () => {
  const f = red(lista(30));
  const r = await proveedor(f).sincronizar({ perfil: 'perfil', conocidos: new Set(), esPrimera: true });
  assert.equal(r.nuevos.length, 30);
  assert.deepEqual(f.pedidos.map((x) => x.limit), [50, 30]);
});

test('un tope del servidor menor al pedido no deja huecos ni repetidos', async () => {
  const f = red(lista(70), { tope: 20 });
  const r = await proveedor(f).sincronizar({ perfil: 'perfil', conocidos: new Set(), esPrimera: true });
  assert.equal(new Set(ids(r)).size, 70);
  assert.equal(r.nuevos.length, 70);
});

test('actualización: se detiene en el primer mensaje ya conocido, con un solo pedido', async () => {
  const todos = lista(60);
  const conocidos = new Set(todos.slice(5).map((d) => d.id));
  const f = red(todos);
  const r = await proveedor(f).sincronizar({ perfil: 'perfil', conocidos, esPrimera: false });
  assert.deepEqual(ids(r), todos.slice(0, 5).map((d) => d.id));
  assert.equal(f.pedidos.length, 1);
  assert.equal(r.aviso, '');
});

test('actualización sin novedades: nada nuevo y sin aviso', async () => {
  const todos = lista(10);
  const f = red(todos);
  const r = await proveedor(f).sincronizar({ perfil: 'perfil', conocidos: new Set(todos.map((d) => d.id)), esPrimera: false });
  assert.deepEqual(r.nuevos, []);
  assert.equal(r.aviso, '');
});

test('si no aparece ningún mensaje conocido avisa que pueden faltar mensajes intermedios', async () => {
  const f = red(lista(30));
  const r = await proveedor(f).sincronizar({ perfil: 'perfil', conocidos: new Set([42]), esPrimera: false });
  assert.equal(r.nuevos.length, 30);
  assert.match(r.aviso, /No se encontró ningún mensaje ya guardado/);
});

test('el tope de páginas se avisa, en la primera carga y en las actualizaciones', async () => {
  const muchos = lista(PAGINAS_MAX * LIMITE + 100);
  const primera = await proveedor(red(muchos)).sincronizar({ perfil: 'p', conocidos: new Set(), esPrimera: true });
  assert.equal(primera.nuevos.length, PAGINAS_MAX * LIMITE);
  assert.match(primera.aviso, /tope de 10 páginas \(500 mensajes\) sin llegar a las 24 h/);

  const f = red(muchos);
  const act = await proveedor(f).sincronizar({ perfil: 'p', conocidos: new Set([42]), esPrimera: false });
  assert.equal(f.pedidos.length, PAGINAS_MAX);
  assert.match(act.aviso, /tope de 10 páginas sin encontrar ningún mensaje ya guardado/);
});

test('primera carga: se corta al pasar de las 24 h y descarta lo que quedó fuera de la ventana', async () => {
  const dentro = lista(20);
  const fuera = lista(10, 20).map((d) => ({ ...d, antiguedad: 'Hace 3 días' }));
  const f = red([...dentro, ...fuera]);
  const r = await proveedor(f).sincronizar({ perfil: 'p', conocidos: new Set(), esPrimera: true });
  assert.equal(r.nuevos.length, 20);
  assert.ok(r.nuevos.every((d) => d.antiguedad.startsWith('Hace ') && !d.antiguedad.includes('días')));
});

test('si una donación entra durante la descarga, el repetido del borde se descarta por id', async () => {
  const todos = lista(120);
  const f = red(todos);
  const original = f.pedir;
  f.pedir = async (url, o) => {
    const r = await original(url, o);
    if (f.pedidos.length === 1) f.mensajes = [msg(-1), ...f.mensajes]; // entra una nueva tras la página 1
    return r;
  };
  const r = await proveedor(f).sincronizar({ perfil: 'p', conocidos: new Set(), esPrimera: true });
  assert.equal(new Set(ids(r)).size, r.nuevos.length, 'sin repetidos');
  assert.equal(r.nuevos.length, 120);
});

test('envía el perfil y la clave de acceso solo si hay una', async () => {
  const f = red(lista(1));
  await proveedor(f, { obtenerClave: () => 'secreta' }).sincronizar({ perfil: 'Perfil', conocidos: new Set(), esPrimera: true });
  assert.equal(f.pedidos[0].u, 'Perfil');
  assert.equal(f.cabeceras[0]['x-reader-key'], 'secreta');

  const g = red(lista(1));
  await proveedor(g).sincronizar({ perfil: 'p', conocidos: new Set(), esPrimera: true });
  assert.equal('x-reader-key' in g.cabeceras[0], false);
});

test('informa el progreso página por página', async () => {
  const f = red(lista(120));
  const vistas = [];
  await proveedor(f).sincronizar({ perfil: 'p', conocidos: new Set(), esPrimera: true, alProgreso: (n) => vistas.push(n) });
  assert.deepEqual(vistas, [1, 2, 3, 4]);
});

test('mensajes privados: no llega su texto', async () => {
  const f = red([msg(0, { privado: true, contenido: 'secreto' }), msg(1, { privado: 'si', contenido: 'otro secreto' })]);
  const r = await proveedor(f).sincronizar({ perfil: 'p', conocidos: new Set(), esPrimera: true });
  assert.ok(r.nuevos.every((d) => d.privado === true && d.contenido === ''));
});

// --- Errores ---
const rechaza = async (p, mensaje) => {
  await assert.rejects(p, (e) => {
    assert.ok(e instanceof ErrorProveedor, 'es un ErrorProveedor');
    if (mensaje) assert.match(e.message, mensaje);
    return true;
  });
};
const sync = (pedir) => crearProveedor({ pedir }).sincronizar({ perfil: 'p', conocidos: new Set(), esPrimera: true });

test('clave inválida (401): error fatal que pide mostrar la clave', async () => {
  await assert.rejects(sync(async () => ({ ok: false, status: 401, json: async () => ({}) })), (e) => {
    assert.ok(e instanceof ErrorProveedor);
    assert.equal(e.fatal, true);
    assert.equal(e.pedirClave, true);
    assert.match(e.message, /Clave inválida/);
    return true;
  });
});

test('servidor caído: error claro y no fatal', async () => {
  await assert.rejects(sync(async () => { throw new TypeError('fetch failed'); }), (e) => {
    assert.ok(e instanceof ErrorProveedor);
    assert.equal(e.fatal, false);
    assert.equal(e.pedirClave, false);
    assert.match(e.message, /No se pudo contactar/);
    return true;
  });
});

test('error del intermediario: muestra su detalle y el estado de Ceneka', async () => {
  await rechaza(sync(async () => ({ ok: false, status: 502, json: async () => ({ error: 'Ceneka no respondió', estadoCeneka: 503 }) })),
    /Ceneka no respondió \(Ceneka respondió 503\)/);
});

test('error sin detalle legible: cae en el código HTTP', async () => {
  await rechaza(sync(async () => ({ ok: false, status: 500, json: async () => { throw new Error('no json'); } })), /Error HTTP 500/);
});

test('respuesta que no es JSON, o que no es una lista, se rechaza', async () => {
  await rechaza(sync(async () => ({ ok: true, status: 200, json: async () => { throw new Error('x'); } })), /no es JSON válido/);
  await rechaza(sync(async () => ({ ok: true, status: 200, json: async () => ({ error: 'otra cosa' }) })), /formato esperado/);
});

test('un error a mitad de la descarga no devuelve resultados parciales', async () => {
  let n = 0;
  const pedir = async (url) => {
    n++;
    if (n === 2) throw new TypeError('se cortó');
    const trozo = lista(50);
    return { ok: true, status: 200, json: async () => trozo };
  };
  await rechaza(sync(pedir), /No se pudo contactar/);
});
