'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const { parsearMensajes, dividirEnlaces } = require('../public/parser.js');

const html = fs.readFileSync(path.join(__dirname, 'fixture-p1.html'), 'utf8');
const ParserDOM = new JSDOM('').window.DOMParser;

test('parsea los 4 mensajes con sus campos', () => {
  const m = parsearMensajes(html, ParserDOM);
  assert.equal(m.length, 4);
  assert.deepEqual(m[0], {
    importe: '$ 172',
    antiguedad: 'Hace 21 minutos',
    remitente: 'Usuario_A',
    contenido: 'Mensaje de prueba https://example.com/uno https://example.com/dos',
  });
});

test('normaliza espacios no separables en el importe', () => {
  const m = parsearMensajes(html, ParserDOM);
  assert.equal(m[1].importe, '$ 1 000');
});

test('decodifica entidades HTML (&amp;) en el contenido', () => {
  const m = parsearMensajes(html, ParserDOM);
  assert.match(m[1].contenido, /id=abc&t=3988/);
});

test('colapsa saltos de línea y espacios repetidos', () => {
  const m = parsearMensajes(html, ParserDOM);
  assert.equal(m[2].contenido, 'Mensaje sin enlaces pero con saltos de línea y espacios repetidos');
});

test('el texto con etiquetas escapadas queda como texto, no como HTML', () => {
  const m = parsearMensajes(html, ParserDOM);
  assert.equal(m[3].contenido, '<script>alert(1)</script> texto que no debe ejecutarse');
});

test('HTML vacío devuelve lista vacía', () => {
  assert.deepEqual(parsearMensajes('', ParserDOM), []);
  assert.deepEqual(parsearMensajes('<p>sin mensajes</p>', ParserDOM), []);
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
