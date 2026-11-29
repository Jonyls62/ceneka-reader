'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { leerDonaciones, validarBorradores, dividirEnlaces, esPublico } = require('../public/parser.js');

// Datos inventados con la misma estructura que devuelve Ceneka (sin "format").
const datos = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixture-p1.json'), 'utf8'));

test('convierte la respuesta de Ceneka a nuestros campos', () => {
  const lista = leerDonaciones(datos);
  assert.equal(lista.length, 5);
  assert.deepEqual(lista[0], {
    id: 9001,
    importeNum: 160.8,
    monto: 0.1,
    antiguedad: 'Hace 5 minutos',
    remitente: 'Usuario_A',
    contenido: 'Mensaje de prueba https://example.com/uno',
    privado: false,
  });
});

test('los escapes de JSON (\\u00f1, \\/, emoji) llegan como texto normal', () => {
  const l = leerDonaciones(datos);
  assert.equal(l[1].contenido, 'Texto con tildes y ñ: ¿cómo andás? 🕷️ mirá https://example.org/v?id=abc&t=3988');
  assert.equal(l[1].importeNum, 2000);
});

test('conserva los saltos de línea del mensaje', () => {
  assert.equal(leerDonaciones(datos)[2].contenido, 'línea uno\nlínea dos\n\nlínea cuatro');
});

test('el texto con etiquetas queda como texto', () => {
  const l = leerDonaciones(datos);
  assert.equal(l[4].remitente, '<b>Usuario_E</b>');
  assert.equal(l[4].contenido, '<script>alert(1)</script> texto');
});

test('privacidad: el texto de un mensaje privado nunca pasa', () => {
  const d = leerDonaciones(datos)[3];
  assert.equal(d.privado, true);
  assert.equal(d.contenido, '');
  assert.equal(d.importeNum, 500, 'el importe y el remitente sí se conservan');
});

test('privacidad: solo es público lo marcado explícitamente con 0', () => {
  assert.equal(esPublico(0), true);
  assert.equal(esPublico('0'), true);
  assert.equal(esPublico(false), true);
  for (const raro of [1, '1', true, undefined, null, '', 'no', 'false', 2, NaN]) {
    assert.equal(esPublico(raro), false, 'valor ' + String(raro));
  }
  const sinCampo = leerDonaciones([{ id: 5, nombre: 'X', mensaje: 'secreto', valor: '1' }]);
  assert.equal(sinCampo[0].contenido, '');
  assert.equal(sinCampo[0].privado, true);
});

test('descarta los campos que no se usan (por ejemplo un correo)', () => {
  const d = leerDonaciones(datos)[3];
  assert.deepEqual(Object.keys(d).sort(), ['antiguedad', 'contenido', 'id', 'importeNum', 'monto', 'privado', 'remitente']);
  assert.equal(JSON.stringify(d).includes('nadie@example.com'), false);
});

test('ignora los elementos inválidos y devuelve null si no es una lista', () => {
  const lista = leerDonaciones([
    null, 7, 'x', {}, { id: 0 }, { id: -3 }, { id: 'abc' }, { id: 1.5 }, { id: Infinity },
    { id: '12', nombre: 'ok', mensaje: 'hola', valor: '3', privado: 0 },
  ]);
  assert.equal(lista.length, 1);
  assert.equal(lista[0].id, 12);
  assert.equal(leerDonaciones({ id: 1 }), null);
  assert.equal(leerDonaciones('texto'), null);
  assert.equal(leerDonaciones(null), null);
  assert.deepEqual(leerDonaciones([]), []);
});

test('números inválidos no rompen: valor ausente o negativo da 0, monto inválido da null', () => {
  const [a, b, c] = leerDonaciones([
    { id: 1, valor: 'x', monto: 'y', privado: 0 },
    { id: 2, valor: '-5', monto: '', privado: 0 },
    { id: 3, privado: 0 },
  ]);
  assert.equal(a.importeNum, 0);
  assert.equal(a.monto, null);
  assert.equal(b.importeNum, 0);
  assert.equal(b.monto, null);
  assert.equal(c.importeNum, 0);
  assert.equal(c.remitente, '');
});

test('limita el largo de los textos', () => {
  const [d] = leerDonaciones([
    { id: 1, nombre: 'n'.repeat(500), mensaje: 'm'.repeat(9000), fecha: 'f'.repeat(300), valor: '1', privado: 0 },
  ]);
  assert.equal(d.remitente.length, 200);
  assert.equal(d.contenido.length, 5000);
  assert.equal(d.antiguedad.length, 60);
});

test('validarBorradores acepta lo que devuelve el intermediario y vuelve a aplicar la privacidad', () => {
  const lista = validarBorradores([
    { id: 1, importeNum: 10, monto: null, antiguedad: 'Hace 1 hora', remitente: 'A', contenido: 'hola', privado: false },
    { id: 2, importeNum: 10, monto: null, antiguedad: 'Hace 1 hora', remitente: 'B', contenido: 'secreto', privado: true },
    { id: 3, importeNum: 10, remitente: 'C', contenido: 'sin campo privado' },
    { id: 'x' },
  ]);
  assert.equal(lista.length, 3);
  assert.equal(lista[0].contenido, 'hola');
  assert.equal(lista[1].contenido, '');
  assert.equal(lista[2].contenido, '', 'sin el campo privado se asume privado');
  assert.equal(validarBorradores({}), null);
});

test('dividirEnlaces separa texto y enlaces', () => {
  const partes = dividirEnlaces('mirá https://example.com/a y http://example.org/b');
  assert.deepEqual(partes, [
    { tipo: 'texto', valor: 'mirá ' },
    { tipo: 'enlace', valor: 'https://example.com/a' },
    { tipo: 'texto', valor: ' y ' },
    { tipo: 'enlace', valor: 'http://example.org/b' },
  ]);
});

test('dividirEnlaces deja la puntuación final fuera del enlace', () => {
  const partes = dividirEnlaces('ver https://example.com/a.');
  assert.deepEqual(partes.at(-2), { tipo: 'enlace', valor: 'https://example.com/a' });
  assert.deepEqual(partes.at(-1), { tipo: 'texto', valor: '.' });
});

test('dividirEnlaces ignora esquemas peligrosos', () => {
  const partes = dividirEnlaces('javascript:alert(1) y data:text/html,hola');
  assert.ok(partes.every((p) => p.tipo === 'texto'));
});

test('dividirEnlaces con texto sin enlaces devuelve una sola parte', () => {
  assert.deepEqual(dividirEnlaces('hola'), [{ tipo: 'texto', valor: 'hola' }]);
  assert.deepEqual(dividirEnlaces(''), []);
});
