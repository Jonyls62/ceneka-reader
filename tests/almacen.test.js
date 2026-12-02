'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { crearAlmacen, claveEstado, CLAVE_CONFIG } = require('../public/almacen.js');
const C = require('../public/core.js');

// Almacenamiento falso en memoria.
function falso() {
  const datos = new Map();
  return {
    datos,
    getItem: (k) => (datos.has(k) ? datos.get(k) : null),
    setItem: (k, v) => { datos.set(k, String(v)); },
    removeItem: (k) => { datos.delete(k); },
  };
}

const donacion = (id, extra = {}) => ({
  id, importeNum: 100, monto: 0.1, antiguedad: 'Hace 5 minutos', remitente: 'Alguien', contenido: 'hola', privado: false, ...extra,
});

test('la clave de estado no distingue mayúsculas del perfil', () => {
  assert.equal(claveEstado('PerfilX'), claveEstado('perfilx'));
  assert.match(claveEstado('abc'), /^cenekaReader:v2:estado:abc$/);
});

test('sin nada guardado: estado vacío y no dañado', () => {
  const a = crearAlmacen(() => falso());
  const r = a.cargarEstado('perfil');
  assert.equal(r.danado, false);
  assert.deepEqual(r.estado.mensajes, []);
  assert.equal(r.estado.perfil, 'perfil');
});

test('guardar y volver a cargar conserva los mensajes y el estado de lectura', () => {
  const alm = falso();
  const a = crearAlmacen(() => alm);
  let estado = C.agregarNuevos(C.crearEstadoVacio('perfil'), [donacion(5), donacion(7)], Date.now());
  estado.mensajes[0].leido = true;
  assert.equal(a.guardarEstado(estado), true);
  const r = a.cargarEstado('PERFIL'); // otra capitalización del mismo perfil
  assert.equal(r.danado, false);
  assert.deepEqual(r.estado.mensajes.map((m) => [m.id, m.leido]), [[7, true], [5, false]]);
});

test('datos dañados: se conserva una copia aparte y se empieza de cero', () => {
  const alm = falso();
  alm.setItem(claveEstado('perfil'), '{esto no es json');
  const a = crearAlmacen(() => alm);
  const r = a.cargarEstado('perfil');
  assert.equal(r.danado, true);
  assert.deepEqual(r.estado.mensajes, []);
  assert.equal(alm.getItem(claveEstado('perfil') + ':corrupto'), '{esto no es json');
});

test('datos de forma inválida o de otra versión también se tratan como dañados', () => {
  const alm = falso();
  alm.setItem(claveEstado('perfil'), JSON.stringify({ version: 1, perfil: 'perfil', mensajes: [] }));
  const r = crearAlmacen(() => alm).cargarEstado('perfil');
  assert.equal(r.danado, true);
  assert.ok(alm.getItem(claveEstado('perfil') + ':corrupto'));
});

test('borrar elimina solo el estado de ese perfil', () => {
  const alm = falso();
  const a = crearAlmacen(() => alm);
  a.guardarEstado(C.crearEstadoVacio('uno'));
  a.guardarEstado(C.crearEstadoVacio('dos'));
  a.borrarEstado('UNO');
  assert.equal(alm.getItem(claveEstado('uno')), null);
  assert.notEqual(alm.getItem(claveEstado('dos')), null);
});

test('la configuración se guarda con su propia clave y se lee de vuelta', () => {
  const alm = falso();
  const a = crearAlmacen(() => alm);
  assert.equal(a.leerConfig(), null);
  assert.equal(a.guardarConfig({ perfil: 'x', orden: 'viejos' }), true);
  assert.ok(alm.getItem(CLAVE_CONFIG));
  assert.deepEqual(a.leerConfig(), { perfil: 'x', orden: 'viejos' });
});

test('almacenamiento bloqueado o lleno: no lanza, informa el fallo', () => {
  const bloqueado = crearAlmacen(() => { throw new Error('SecurityError'); });
  assert.equal(bloqueado.leerConfig(), null);
  assert.equal(bloqueado.guardarConfig({}), false);
  assert.equal(bloqueado.guardarEstado(C.crearEstadoVacio('p')), false);
  const r = bloqueado.cargarEstado('p');
  assert.equal(r.danado, false);
  assert.deepEqual(r.estado.mensajes, []);
  bloqueado.borrarEstado('p'); // no debe lanzar

  const lleno = falso();
  lleno.setItem = () => { throw new Error('QuotaExceededError'); };
  assert.equal(crearAlmacen(() => lleno).guardarEstado(C.crearEstadoVacio('p')), false);
});

test('si no se puede guardar la copia del dato dañado, igual se arranca de cero', () => {
  const alm = falso();
  alm.setItem(claveEstado('p'), 'roto');
  alm.setItem = () => { throw new Error('QuotaExceededError'); };
  const r = crearAlmacen(() => alm).cargarEstado('p');
  assert.equal(r.danado, true);
  assert.deepEqual(r.estado.mensajes, []);
});
