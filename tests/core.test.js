'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../public/core.js');

const borrador = (id, remitente, contenido = 'texto', extra = {}) => ({
  id, remitente, contenido, importeNum: 100, monto: 0.1, antiguedad: 'Hace 5 minutos', privado: false, ...extra,
});
const DIA = 24 * 3600 * 1000;

test('extraerPerfil acepta URL, dominio con ruta y nombre solo', () => {
  assert.equal(C.extraerPerfil('https://ceneka.net/SarubbiB'), 'SarubbiB');
  assert.equal(C.extraerPerfil('ceneka.net/SarubbiB'), 'SarubbiB');
  assert.equal(C.extraerPerfil('  https://ceneka.net/SarubbiB/?x=1  '), 'SarubbiB');
  assert.equal(C.extraerPerfil('SarubbiB'), 'SarubbiB');
});

test('extraerPerfil rechaza otros dominios y entradas inválidas', () => {
  assert.equal(C.extraerPerfil('https://otro.com/SarubbiB'), null);
  assert.equal(C.extraerPerfil('https://ceneka.net/'), null);
  assert.equal(C.extraerPerfil('ceneka.net'), null);
  assert.equal(C.extraerPerfil(''), null);
  assert.equal(C.extraerPerfil('a b c'), null);
  assert.equal(C.extraerPerfil('https://ceneka.net/ab$cd'), null);
});

test('parsearAntiguedad entiende las etiquetas observadas', () => {
  assert.equal(C.parsearAntiguedad('Hace 44 segundos'), 44 * 1000);
  assert.equal(C.parsearAntiguedad('Hace 5 minutos'), 5 * 60 * 1000);
  assert.equal(C.parsearAntiguedad('Hace 14 horas'), 14 * 3600 * 1000);
  assert.equal(C.parsearAntiguedad('Hace 1 hora'), 3600 * 1000);
  assert.equal(C.parsearAntiguedad('Hace 6 días'), 6 * DIA);
  assert.equal(C.parsearAntiguedad('Hace un momento'), 0);
  assert.equal(C.parsearAntiguedad('Hace 2 semanas'), 14 * DIA);
  assert.equal(C.parsearAntiguedad('algo raro'), null);
});

test('formatearImporte redondea y separa miles', () => {
  assert.equal(C.formatearImporte(160.8), '$ 161');
  assert.equal(C.formatearImporte(160.99), '$ 161');
  assert.equal(C.formatearImporte(500), '$ 500');
  assert.equal(C.formatearImporte(2000), '$ 2.000');
  assert.equal(C.formatearImporte(1234567.4), '$ 1.234.567');
  assert.equal(C.formatearImporte(0), '$ 0');
  assert.equal(C.formatearImporte(undefined), '$ 0');
});

test('estado vacío tiene la versión actual', () => {
  const e = C.crearEstadoVacio('P');
  assert.equal(e.version, C.VERSION);
  assert.deepEqual(e.mensajes, []);
  assert.equal(e.ultimaActualizacion, null);
});

test('agregarNuevos usa el id de Ceneka, ordena de más reciente a más antiguo y no muta', () => {
  const ahora = 1_000_000_000;
  const e0 = C.crearEstadoVacio('P');
  const e1 = C.agregarNuevos(e0, [borrador(10, 'A'), borrador(30, 'C'), borrador(20, 'B')], ahora);
  assert.deepEqual(e1.mensajes.map((m) => m.id), [30, 20, 10]);
  assert.equal(e1.ultimaActualizacion, ahora);
  assert.equal(e1.mensajes.every((m) => m.leido === false), true);
  assert.equal(e0.mensajes.length, 0);

  const e2 = C.agregarNuevos(e1, [borrador(40, 'D'), borrador(5, 'E')], ahora + 1);
  assert.deepEqual(e2.mensajes.map((m) => m.id), [40, 30, 20, 10, 5]);
});

test('agregarNuevos ignora ids ya conocidos y repetidos dentro del lote, y conserva lo leído', () => {
  const e1 = C.agregarNuevos(C.crearEstadoVacio('P'), [borrador(2, 'A'), borrador(1, 'B')], 1000);
  e1.mensajes[0].leido = true;
  const e2 = C.agregarNuevos(e1, [borrador(2, 'A'), borrador(3, 'C'), borrador(3, 'C')], 2000);
  assert.deepEqual(e2.mensajes.map((m) => m.id), [3, 2, 1]);
  assert.equal(e2.mensajes.find((m) => m.id === 2).leido, true);
});

test('dos donaciones idénticas con ids distintos se conservan las dos', () => {
  const e = C.agregarNuevos(C.crearEstadoVacio('P'), [borrador(2, 'A', 'igual'), borrador(1, 'A', 'igual')], 1000);
  assert.equal(e.mensajes.length, 2);
});

test('agregarNuevos calcula importe, fecha aproximada y no guarda el texto de un privado', () => {
  const ahora = 1_000_000_000;
  const e = C.agregarNuevos(C.crearEstadoVacio('P'), [
    borrador(1, 'A', 'hola', { importeNum: 160.8, antiguedad: 'Hace 5 minutos' }),
    borrador(2, 'B', 'secreto', { privado: true, importeNum: 2000 }),
  ], ahora);
  const a = e.mensajes.find((m) => m.id === 1);
  const b = e.mensajes.find((m) => m.id === 2);
  assert.equal(a.importe, '$ 161');
  assert.equal(a.aproxMs, ahora - 5 * 60 * 1000);
  assert.equal(b.importe, '$ 2.000');
  assert.equal(b.contenido, '');
  assert.equal(b.privado, true);
});

test('idsConocidos devuelve el conjunto de ids guardados', () => {
  const e = C.agregarNuevos(C.crearEstadoVacio('P'), [borrador(7, 'A'), borrador(9, 'B')], 1);
  assert.deepEqual([...C.idsConocidos(e)].sort(), [7, 9]);
});

test('dentroDeVentana respeta 24 horas y tolera etiquetas desconocidas', () => {
  assert.equal(C.dentroDeVentana({ antiguedad: 'Hace 23 horas' }, 24), true);
  assert.equal(C.dentroDeVentana({ antiguedad: 'Hace 1 día' }, 24), true);
  assert.equal(C.dentroDeVentana({ antiguedad: 'Hace 2 días' }, 24), false);
  assert.equal(C.dentroDeVentana({ antiguedad: '???' }, 24), true);
});

function estadoDePrueba() {
  return C.agregarNuevos(C.crearEstadoVacio('P'), [
    borrador(3, 'Ana', 'Mirá https://example.com/a', { importeNum: 500 }),
    borrador(2, 'Beto', 'Texto con ñandú y acentos: canción', { importeNum: 100 }),
    borrador(1, 'ana', 'sin enlaces', { importeNum: 50 }),
  ], 1_000_000_000);
}

test('filtrar por texto ignora mayúsculas y acentos, en remitente y contenido', () => {
  const m = estadoDePrueba().mensajes;
  assert.equal(C.filtrar(m, { texto: 'ANA' }).length, 2);
  assert.equal(C.filtrar(m, { texto: 'cancion' }).length, 1);
  assert.equal(C.filtrar(m, { texto: 'beto nandu' }).length, 1);
  assert.equal(C.filtrar(m, { texto: 'nada' }).length, 0);
});

test('filtrar por estado y enlaces', () => {
  const m = estadoDePrueba().mensajes;
  m[0].leido = true;
  assert.equal(C.filtrar(m, { estado: 'nuevos' }).length, 2);
  assert.equal(C.filtrar(m, { estado: 'leidos' }).length, 1);
  assert.equal(C.filtrar(m, { estado: 'todos' }).length, 3);
  assert.equal(C.filtrar(m, { soloEnlaces: true }).length, 1);
  assert.equal(C.filtrar(m, { texto: 'beto', estado: 'nuevos' }).length, 1);
  assert.equal(C.filtrar(m, { minimo: 99999 }).length, 3, 'el importe mínimo ya no filtra');
});

test('ordenar por llegada: id ascendente (viejos) o descendente (nuevos), sin mutar la entrada', () => {
  const l = [{ id: 3 }, { id: 9 }, { id: 5 }];
  assert.deepEqual(C.ordenar(l, 'viejos').map((x) => x.id), [3, 5, 9]);
  assert.deepEqual(C.ordenar(l, 'nuevos').map((x) => x.id), [9, 5, 3]);
  assert.deepEqual(l.map((x) => x.id), [3, 9, 5]);
});

test('formatearDolares y textoImporte según la moneda', () => {
  assert.equal(C.formatearDolares(0.1), 'US$ 0,10');
  assert.equal(C.formatearDolares(12.5), 'US$ 12,50');
  assert.equal(C.formatearDolares(1250), 'US$ 1.250,00');
  assert.equal(C.formatearDolares(null), 'US$ —');
  assert.equal(C.formatearDolares(undefined), 'US$ —');
  const m = { importeNum: 160.8, monto: 0.1 };
  assert.equal(C.textoImporte(m, 'ars'), '$ 161');
  assert.equal(C.textoImporte(m, 'usd'), 'US$ 0,10');
  assert.equal(C.textoImporte({ importeNum: 5, monto: null }, 'usd'), 'US$ —');
});

test('nivelMonto: tramos fijos en dólares (1, 5, 10, 25, 50), el límite inferior pertenece al nivel', () => {
  const casos = [[0, 0], [0.99, 0], [1, 1], [4.99, 1], [5, 2], [9.99, 2], [10, 3], [24.99, 3], [25, 4], [49.99, 4], [50, 5], [5000, 5]];
  for (const [monto, nivel] of casos) assert.equal(C.nivelMonto(monto), nivel, 'monto ' + monto);
  assert.equal(C.nivelMonto(null), 0);
  assert.equal(C.nivelMonto(undefined), 0);
  assert.equal(C.nivelMonto(NaN), 0);
});

test('purgarAntiguos descarta lo que supera los 7 días y no toca el resto', () => {
  const ahora = 10_000_000_000;
  let e = C.agregarNuevos(C.crearEstadoVacio('P'), [
    borrador(1, 'Viejo1', 'v1', { antiguedad: 'Hace 8 días' }),
    borrador(2, 'Viejo2', 'v2', { antiguedad: 'Hace 9 días' }),
  ], ahora);
  e = C.agregarNuevos(e, [borrador(3, 'Medio', 'm', { antiguedad: 'Hace 3 días' }), borrador(4, 'Reciente', 'r')], ahora);
  const r = C.purgarAntiguos(e, ahora, 7);
  assert.equal(r.borrados, 2);
  assert.deepEqual(r.estado.mensajes.map((m) => m.remitente), ['Reciente', 'Medio']);
  assert.equal(e.mensajes.length, 4, 'no muta el original');
});

test('purgarAntiguos sin nada viejo devuelve el mismo estado, y puede vaciar la lista', () => {
  const ahora = 10_000_000_000;
  const e = C.agregarNuevos(C.crearEstadoVacio('P'), [borrador(1, 'A')], ahora);
  const r = C.purgarAntiguos(e, ahora, 7);
  assert.equal(r.borrados, 0);
  assert.equal(r.estado, e);
  const viejo = C.agregarNuevos(C.crearEstadoVacio('P'), [borrador(1, 'A', 'x', { antiguedad: 'Hace 10 días' })], ahora);
  assert.equal(C.purgarAntiguos(viejo, ahora, 7).estado.mensajes.length, 0);
});

test('formatearRelativo', () => {
  assert.equal(C.formatearRelativo(10 * 1000), 'hace instantes');
  assert.equal(C.formatearRelativo(5 * 60 * 1000), 'hace 5 min');
  assert.equal(C.formatearRelativo(3 * 3600 * 1000), 'hace 3 h');
  assert.equal(C.formatearRelativo(24 * 3600 * 1000), 'hace 1 día');
  assert.equal(C.formatearRelativo(72 * 3600 * 1000), 'hace 3 días');
  assert.equal(C.formatearRelativo(-5), 'hace instantes');
});

test('validarImportacion acepta un estado válido (ida y vuelta) y conserva lo leído', () => {
  const original = estadoDePrueba();
  original.mensajes[1].leido = true;
  const r = C.validarImportacion(JSON.parse(JSON.stringify(original)));
  assert.equal(r.ok, true);
  assert.deepEqual(r.estado.mensajes.map((m) => m.id), [3, 2, 1]);
  assert.equal(r.estado.mensajes[1].leido, true);
  assert.equal(r.estado.mensajes[0].importe, '$ 500');
});

test('validarImportacion ordena, descarta ids repetidos y vuelve a ocultar privados', () => {
  const m = (id, extra = {}) => ({ id, remitente: 'R' + id, contenido: 'c' + id, importeNum: 1, privado: false, ...extra });
  const r = C.validarImportacion({
    version: C.VERSION, perfil: 'P',
    mensajes: [m(1), m(3), m(3), m(2, { privado: true, contenido: 'secreto' }), m(4, { privado: undefined, contenido: 'sin campo' })],
  });
  assert.equal(r.ok, true);
  assert.deepEqual(r.estado.mensajes.map((x) => x.id), [4, 3, 2, 1]);
  assert.equal(r.estado.mensajes.find((x) => x.id === 2).contenido, '');
  assert.equal(r.estado.mensajes.find((x) => x.id === 4).contenido, '', 'sin el campo privado se asume privado');
});

test('validarImportacion rechaza datos inválidos o de otra versión', () => {
  assert.equal(C.validarImportacion(null).ok, false);
  assert.equal(C.validarImportacion({ version: 1, perfil: 'ok', mensajes: [] }).ok, false);
  assert.equal(C.validarImportacion({ version: C.VERSION, perfil: 'a/b', mensajes: [] }).ok, false);
  assert.equal(C.validarImportacion({ version: C.VERSION, perfil: 'ok', mensajes: 'x' }).ok, false);
  assert.equal(C.validarImportacion({ version: C.VERSION, perfil: 'ok', mensajes: [{ id: 'x' }] }).ok, false);
  assert.equal(C.validarImportacion({ version: C.VERSION, perfil: 'ok', mensajes: [{ remitente: 'a', contenido: 'b' }] }).ok, false);
  const enorme = { version: C.VERSION, perfil: 'ok', mensajes: [{ id: 1, remitente: 'a', contenido: 'x'.repeat(6000) }] };
  assert.equal(C.validarImportacion(enorme).ok, false);
});
