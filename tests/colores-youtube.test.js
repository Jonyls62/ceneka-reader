'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { TABLA, NIVEL_MAX, coloresDePago } = require('../public/colores-youtube.js');

const HEX = /^#[0-9a-f]{6}$/i;
const CAMPOS = ['cabecera', 'textoCabecera', 'cuerpo', 'textoCuerpo'];
const luz = (h) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contraste = (a, b) => { const [x, y] = [luz(a), luz(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

test('la tabla tiene los 7 niveles, con colores válidos y texto legible', () => {
  assert.equal(NIVEL_MAX, 7);
  assert.deepEqual(Object.keys(TABLA).map(Number), [1, 2, 3, 4, 5, 6, 7]);
  for (const [nivel, c] of Object.entries(TABLA)) {
    for (const k of CAMPOS) assert.match(c[k], HEX, 'nivel ' + nivel + ' ' + k);
    assert.ok(contraste(c.cabecera, c.textoCabecera) >= 2.5, 'nivel ' + nivel + ': texto ilegible sobre la cabecera');
    assert.ok(contraste(c.cuerpo, c.textoCuerpo) >= 2.5, 'nivel ' + nivel + ': texto ilegible sobre el cuerpo');
  }
});

test('los niveles confirmados con colores reales de YouTube (2, 4 y 5) son exactos', () => {
  const esperado = {
    2: ['#00b8d4', '#000000', '#00e5ff', '#000000'],
    4: ['#ffb300', '#000000', '#ffca28', '#000000'],
    5: ['#e65100', '#ffffff', '#f57c00', '#ffffff'],
  };
  for (const [nivel, valores] of Object.entries(esperado)) {
    const r = coloresDePago({ tier: Number(nivel) });
    assert.deepEqual(CAMPOS.map((k) => r[k]), valores, 'nivel ' + nivel);
    assert.equal(r.provisional, false);
  }
});

test('los niveles sin confirmar se marcan como provisionales', () => {
  for (const nivel of [1, 3, 6, 7]) assert.equal(coloresDePago({ tier: nivel }).provisional, true, 'nivel ' + nivel);
});

test('los colores reales del pago (InnerTube) mandan sobre la tabla', () => {
  const colores = { cabecera: '#111111', textoCabecera: '#eeeeee', cuerpo: '#222222', textoCuerpo: '#dddddd' };
  const r = coloresDePago({ tier: 4, colores });
  assert.deepEqual({ ...r }, { ...colores, provisional: false });
});

test('colores inválidos o incompletos en el pago se ignoran y se usa el nivel', () => {
  for (const malo of [{ cabecera: '#111111' }, { cabecera: 'red', textoCabecera: '#eeeeee', cuerpo: '#222222', textoCuerpo: '#dddddd' }, 'x', 5]) {
    const r = coloresDePago({ tier: 2, colores: malo });
    assert.equal(r.cabecera, TABLA[2].cabecera);
  }
});

test('un nivel mayor a 7 usa el 7; menor a 1, fraccionario o ausente cae al color del tipo', () => {
  assert.equal(coloresDePago({ tier: 9 }).cabecera, TABLA[7].cabecera);
  assert.equal(coloresDePago({ tier: 999 }).cabecera, TABLA[7].cabecera);
  const neutro = coloresDePago({ tipo: 'superchat' }).cabecera;
  for (const t of [0, -1, 2.5, '4', null, undefined, NaN]) assert.equal(coloresDePago({ tier: t, tipo: 'superchat' }).cabecera, neutro, String(t));
  assert.equal(coloresDePago({ tipo: 'superchat' }).provisional, true);
});

test('las membresías tienen su propio color; cualquier cosa rara da el gris neutro', () => {
  const m = coloresDePago({ tipo: 'membresia' });
  assert.notEqual(m.cabecera, coloresDePago({ tipo: 'superchat' }).cabecera);
  assert.match(m.cabecera, HEX);
  for (const x of [undefined, null, 5, 'texto', []]) {
    const r = coloresDePago(x);
    for (const k of CAMPOS) assert.match(r[k], HEX);
  }
});

test('devuelve una copia: modificar el resultado no altera la tabla', () => {
  const r = coloresDePago({ tier: 4 });
  r.cabecera = '#000000';
  assert.equal(coloresDePago({ tier: 4 }).cabecera, '#ffb300');
  assert.equal(TABLA[4].cabecera, '#ffb300');
  assert.equal('confirmado' in r, false, 'la copia solo expone `provisional`');
});
